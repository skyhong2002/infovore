package tw.skyhong.infovore.health

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.edit
import kotlinx.coroutines.CancellationException
import tw.skyhong.infovore.health.ui.ErrorText
import tw.skyhong.infovore.health.ui.StaleSync
import java.security.KeyStore
import java.time.Instant
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class SecureSettings(context: Context) : HealthSyncStore {
    private val preferences = context.getSharedPreferences("infovore_health", Context.MODE_PRIVATE)
    private val cipher = KeystoreCipher(KEY_ALIAS)

    var endpoint: String
        get() = preferences.getString(KEY_ENDPOINT, DEFAULT_ENDPOINT) ?: DEFAULT_ENDPOINT
        internal set(value) = synchronized(connectionLock) {
            preferences.edit {
                putString(KEY_ENDPOINT, value.trim().trimEnd('/'))
                if (DestinationChange.isNewDestination(endpoint, value)) putLong(KEY_TOKEN_REVISION, tokenRevision + 1)
            }
        }

    var token: String
        get() = cipher.decrypt(preferences.getString(KEY_TOKEN, null))
        internal set(value) = synchronized(connectionLock) {
            preferences.edit { updateToken(value.trim()) }
        }

    private val tokenRevision: Long get() = preferences.getLong(KEY_TOKEN_REVISION, 0L)

    internal class SyncCredential(val endpoint: String, val token: String, val historyDays: Int, val revision: Long)

    internal fun syncCredential(): SyncCredential = synchronized(connectionLock) {
        SyncCredential(endpoint, token, historyDays, tokenRevision)
    }

    private fun SharedPreferences.Editor.updateToken(value: String) {
        if (value == token) return
        putString(KEY_TOKEN, cipher.encrypt(value))
        putLong(KEY_TOKEN_REVISION, tokenRevision + 1)
        remove(KEY_AUTH_RETRY_STATUS)
        if (lastSyncFailed) putBoolean(KEY_TOKEN_CHANGED_AFTER_FAILURE, true)
    }

    /** A run with a replaced credential cannot update the currently saved sync state. */
    internal fun whenCredentialIsCurrent(credential: SyncCredential, record: () -> Unit): Boolean =
        synchronized(connectionLock) {
            if (credential.revision != tokenRevision) return@synchronized false
            record()
            true
        }

    internal class CredentialReplaced : CancellationException()

    internal fun requireCurrentCredential(credential: SyncCredential) {
        if (!whenCredentialIsCurrent(credential) {}) throw CredentialReplaced()
    }

    internal fun syncStore(credential: SyncCredential): HealthSyncStore = object : HealthSyncStore {
        override val historyDays: Int get() = credential.historyDays
        override val historyScan: HistoryScan? get() = this@SecureSettings.historyScan

        override var changesToken: String?
            get() = this@SecureSettings.changesToken
            set(value) = update { changesToken = value }

        override var lastSleepStatus: String
            get() = this@SecureSettings.lastSleepStatus
            set(value) = update { lastSleepStatus = value }

        override var reconcileGapsText: String
            get() = this@SecureSettings.reconcileGapsText
            set(value) = update { reconcileGapsText = value }

        override fun saveHistoryScan(scan: HistoryScan) = update { saveHistoryScan(scan) }

        override fun finishHistoryScan(changesToken: String) = update { finishHistoryScan(changesToken) }

        override fun resetChangesToken() = update { resetChangesToken() }

        private fun update(write: SecureSettings.() -> Unit) {
            if (!whenCredentialIsCurrent(credential) { this@SecureSettings.write() }) throw CredentialReplaced()
        }
    }

    /** The user saved a replacement. A full sync outcome that settles authentication clears this. */
    val tokenChangedAfterFailure: Boolean
        get() = preferences.getBoolean(KEY_TOKEN_CHANGED_AFTER_FAILURE, false)

    val deviceId: String
        get() {
            val current = preferences.getString(KEY_DEVICE_ID, null)
            if (current != null) return current
            val created = UUID.randomUUID().toString()
            preferences.edit { putString(KEY_DEVICE_ID, created) }
            return created
        }

    override var changesToken: String?
        get() = preferences.getString(KEY_CHANGES_TOKEN, null)
        set(value) { preferences.edit { putString(KEY_CHANGES_TOKEN, value) } }

    /** Days of history read during the initial scan and each sleep refresh. */
    override val historyDays: Int
        get() = preferences.getInt(KEY_HISTORY_DAYS, DEFAULT_HISTORY_DAYS).coerceIn(1, MAX_HISTORY_DAYS)

    private val savedFullSyncStatus: String
        get() = preferences.getString(KEY_LAST_STATUS, "尚未同步") ?: "尚未同步"

    /** The latest full-sync result, including a retry that could not verify a replacement token. */
    var lastStatus: String
        get() = preferences.getString(KEY_AUTH_RETRY_STATUS, null) ?: savedFullSyncStatus
        set(value) {
            preferences.edit {
                putString(KEY_LAST_STATUS, value)
                remove(KEY_AUTH_RETRY_STATUS)
            }
        }

    /** Whether the most recent finished full sync (manual or background) failed. */
    var lastSyncFailed: Boolean
        get() = preferences.getBoolean(KEY_LAST_SYNC_FAILED, false)
        set(value) { preferences.edit { putBoolean(KEY_LAST_SYNC_FAILED, value) } }

    internal val hasUnresolvedCredentialRejection: Boolean
        get() = lastSyncFailed && ErrorText.tokenRejected(savedFullSyncStatus)

    internal fun recordFullSyncFailure(message: String, error: Exception, credentialsAccepted: Boolean) {
        val status = (error as? InfovoreApi.HttpStatusException)?.status
        if (!credentialsAccepted && status != 401 && status != 403 && hasUnresolvedCredentialRejection) {
            // Keep the rejection for credential verification. Once a replacement was saved,
            // show why its latest retry failed, along with the time of that attempt.
            if (tokenChangedAfterFailure) {
                val finishedAt = Instant.ofEpochMilli(SyncEnvironment.nowMs())
                preferences.edit { putString(KEY_AUTH_RETRY_STATUS, "$finishedAt：$message") }
            }
            return
        }
        recordFullSync(message, failed = true)
    }

    /** Records the outcome of a full sync, preserving the last successful time on failure. */
    fun recordFullSync(message: String, failed: Boolean = false) {
        val finishedAt = SyncEnvironment.nowMs()
        // Read the legacy status before replacing it, then persist the recovered facts in the same edit.
        val success = if (failed) lastSuccessfulSyncMs else finishedAt
        val completedSetup = !failed || initialImportDone
        preferences.edit {
            putString(KEY_LAST_STATUS, "${Instant.ofEpochMilli(finishedAt)}：$message")
            putBoolean(KEY_LAST_SYNC_FAILED, failed)
            remove(KEY_AUTH_RETRY_STATUS)
            remove(KEY_TOKEN_CHANGED_AFTER_FAILURE)
            if (success != null) putLong(KEY_LAST_SUCCESS, success)
            if (completedSetup) putBoolean(KEY_FIRST_SYNC_DONE, true)
        }
    }

    /**
     * True once a full sync (initial history plus the follow-up incremental pass) finished
     * successfully. A saved cursor alone is not enough: it is stored after the history scan,
     * before the incremental pass that can still fail. Installs from before this flag existed
     * can prove completion with a saved successful result.
     */
    var initialImportDone: Boolean
        get() = if (preferences.contains(KEY_FIRST_SYNC_DONE)) preferences.getBoolean(KEY_FIRST_SYNC_DONE, false)
            else lastSuccessfulSyncMs != null
        set(value) { preferences.edit { putBoolean(KEY_FIRST_SYNC_DONE, value) } }

    /** The endpoint owns a saved history scan, a change token, or a finished full sync. */
    val hasSyncProgress: Boolean get() = changesToken != null || initialImportDone || historyScan != null

    /**
     * Saves the connection in one edit. Destination changes must run under the sync coordinator's
     * exclusive lock and also clear the previous destination's sync state. [status] is shown
     * until the next full sync (null shows "尚未同步").
     */
    internal fun saveConnection(
        newEndpoint: String,
        newToken: String,
        newHistoryDays: Int,
        resetDestination: Boolean,
        status: String? = null,
    ) = synchronized(connectionLock) {
        preferences.edit {
            putString(KEY_ENDPOINT, newEndpoint.trim().trimEnd('/'))
            updateToken(newToken.trim())
            putInt(KEY_HISTORY_DAYS, newHistoryDays.coerceIn(1, MAX_HISTORY_DAYS))
            if (resetDestination || DestinationChange.isNewDestination(endpoint, newEndpoint)) {
                putLong(KEY_TOKEN_REVISION, tokenRevision + 1)
            }
            if (!resetDestination) return@edit
            remove(KEY_CHANGES_TOKEN)
            removeHistoryScan()
            remove(KEY_LAST_SUCCESS)
            remove(KEY_LAST_SLEEP_STATUS)
            remove(KEY_AUTH_RETRY_STATUS)
            remove(KEY_TOKEN_CHANGED_AFTER_FAILURE)
            // Unverified windows belong to the old destination; the new one gets a full rescan.
            remove(KEY_RECONCILE_GAPS)
            remove(KEY_BACKGROUND_FAILURES)
            remove(KEY_SYNC_FAILURE_NOTIFIED)
            putBoolean(KEY_FIRST_SYNC_DONE, false)
            putBoolean(KEY_LAST_SYNC_FAILED, false)
            if (status == null) remove(KEY_LAST_STATUS) else putString(KEY_LAST_STATUS, status)
        }
    }

    /** An interrupted history scan to resume, or null. See [HistoryScan]. */
    override val historyScan: HistoryScan?
        get() {
            val token = preferences.getString(KEY_SCAN_TOKEN, null) ?: return null
            return HistoryScan(
                changesToken = token,
                startMs = preferences.getLong(KEY_SCAN_START, 0L),
                endMs = preferences.getLong(KEY_SCAN_END, 0L),
                destination = preferences.getString(KEY_SCAN_DESTINATION, null) ?: return null,
                completed = preferences.getStringSet(KEY_SCAN_COMPLETED, null).orEmpty().toSet(),
            )
        }

    override fun saveHistoryScan(scan: HistoryScan) {
        preferences.edit {
            putString(KEY_SCAN_TOKEN, scan.changesToken)
            putLong(KEY_SCAN_START, scan.startMs)
            putLong(KEY_SCAN_END, scan.endMs)
            putString(KEY_SCAN_DESTINATION, scan.destination)
            putStringSet(KEY_SCAN_COMPLETED, scan.completed.toSet())
        }
    }

    /** Ends a scan: its token becomes the sync cursor and the saved progress goes, in one write. */
    override fun finishHistoryScan(changesToken: String) {
        preferences.edit {
            putString(KEY_CHANGES_TOKEN, changesToken)
            removeHistoryScan()
        }
    }

    /** Forgets the cursor and any interrupted scan, e.g. after Health Connect expired the token. */
    override fun resetChangesToken() {
        preferences.edit {
            remove(KEY_CHANGES_TOKEN)
            removeHistoryScan()
        }
    }

    private fun SharedPreferences.Editor.removeHistoryScan() {
        remove(KEY_SCAN_TOKEN)
        remove(KEY_SCAN_START)
        remove(KEY_SCAN_END)
        remove(KEY_SCAN_DESTINATION)
        remove(KEY_SCAN_COMPLETED)
    }

    /** History is uploaded and a cursor exists, but the first full sync has not finished yet. */
    val initialImportPartial: Boolean get() = !initialImportDone && changesToken != null

    override var lastSleepStatus: String
        get() = preferences.getString(KEY_LAST_SLEEP_STATUS, "睡眠尚未檢查") ?: "睡眠尚未檢查"
        set(value) { preferences.edit { putString(KEY_LAST_SLEEP_STATUS, value) } }

    /**
     * Windows whose deletions could not be re-verified ([ReconcileGaps] format): data types, times
     * and reasons only, never health values or record ids. Plain preferences (backup is disabled).
     */
    override var reconcileGapsText: String
        get() = preferences.getString(KEY_RECONCILE_GAPS, "").orEmpty()
        set(value) { preferences.edit { if (value.isEmpty()) remove(KEY_RECONCILE_GAPS) else putString(KEY_RECONCILE_GAPS, value) } }

    /** Consecutive background syncs that finally failed (see [SyncFailureAlerts]). */
    var backgroundFailures: Int
        get() = preferences.getInt(KEY_BACKGROUND_FAILURES, 0)
        set(value) { preferences.edit { putInt(KEY_BACKGROUND_FAILURES, value) } }

    /**
     * When the last full sync (manual or background) finished successfully. Versions before 0.4.4
     * kept the time in the result text.
     */
    var lastSuccessfulSyncMs: Long?
        get() = preferences.getLong(KEY_LAST_SUCCESS, 0L).takeIf { it > 0 }
            ?: StaleSync.lastSuccess(null, lastStatus, lastSyncFailed)?.toEpochMilli()
        set(value) { preferences.edit { if (value == null) remove(KEY_LAST_SUCCESS) else putLong(KEY_LAST_SUCCESS, value) } }

    /**
     * The background-sync failure warning was posted while the system would show it (see
     * [SyncFailureNotifier.catchUp]); cleared by a successful sync, by turning notifications off,
     * and when the system hides notifications. New in 0.4.5.
     */
    var syncFailureNotified: Boolean
        get() = preferences.getBoolean(KEY_SYNC_FAILURE_NOTIFIED, false)
        set(value) { preferences.edit { putBoolean(KEY_SYNC_FAILURE_NOTIFIED, value) } }

    /** The user turned on "同步失敗時通知我"; off by default. */
    var notifyOnSyncFailure: Boolean
        get() = preferences.getBoolean(KEY_NOTIFY_ON_FAILURE, false)
        set(value) { preferences.edit { putBoolean(KEY_NOTIFY_ON_FAILURE, value) } }

    companion object {
        const val DEFAULT_ENDPOINT = "https://infovore.skyhong.tw"
        const val DEFAULT_HISTORY_DAYS = 7
        const val MAX_HISTORY_DAYS = 3650
        private const val KEY_HISTORY_DAYS = "history_days"
        private const val KEY_ENDPOINT = "endpoint"
        private const val KEY_TOKEN = "token"
        private const val KEY_TOKEN_REVISION = "token_revision"
        private val connectionLock = Any()
        private const val KEY_TOKEN_CHANGED_AFTER_FAILURE = "token_changed_after_sync_failure"
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_CHANGES_TOKEN = "changes_token"
        private const val KEY_LAST_STATUS = "last_status"
        private const val KEY_LAST_SLEEP_STATUS = "last_sleep_status"
        private const val KEY_AUTH_RETRY_STATUS = "auth_retry_status"
        private const val KEY_LAST_SYNC_FAILED = "last_sync_failed"
        private const val KEY_FIRST_SYNC_DONE = "first_full_sync_done"
        private const val KEY_ALIAS = "infovore-health-ingest-token"
        private const val KEY_SCAN_TOKEN = "history_scan_token"
        private const val KEY_SCAN_START = "history_scan_start"
        private const val KEY_SCAN_END = "history_scan_end"
        private const val KEY_SCAN_DESTINATION = "history_scan_destination"
        private const val KEY_SCAN_COMPLETED = "history_scan_completed"
        private const val KEY_RECONCILE_GAPS = "reconcile_gaps"
        private const val KEY_BACKGROUND_FAILURES = "background_sync_failures"
        private const val KEY_NOTIFY_ON_FAILURE = "notify_on_sync_failure"
        private const val KEY_LAST_SUCCESS = "last_successful_sync_ms"
        private const val KEY_SYNC_FAILURE_NOTIFIED = "sync_failure_notified"
    }
}

/** AES-GCM encryption with a non-exportable Android Keystore key under [alias]. */
class KeystoreCipher(private val alias: String) {
    private fun secretKey(): SecretKey {
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keyStore.getKey(alias, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder(
                    alias,
                    KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
                ).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build()
            )
            generateKey()
        }
    }

    fun encrypt(value: String): String {
        if (value.isEmpty()) return ""
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secretKey())
        val iv = Base64.encodeToString(cipher.iv, Base64.NO_WRAP)
        val encrypted = Base64.encodeToString(cipher.doFinal(value.toByteArray()), Base64.NO_WRAP)
        return "$iv:$encrypted"
    }

    fun decrypt(value: String?): String {
        if (value.isNullOrEmpty()) return ""
        return runCatching {
            val (iv, encrypted) = value.split(':', limit = 2)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(
                Cipher.DECRYPT_MODE,
                secretKey(),
                GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)),
            )
            String(cipher.doFinal(Base64.decode(encrypted, Base64.NO_WRAP)))
        }.getOrDefault("")
    }
}

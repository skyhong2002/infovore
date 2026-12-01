package tw.skyhong.infovore.health

import kotlinx.coroutines.CancellationException
import tw.skyhong.infovore.health.ui.ErrorText
import tw.skyhong.infovore.health.ui.HealthStatus
import java.time.Instant

/**
 * The Health Connect sync logic, Android-free so it can be tested with fake readers and
 * uploaders. [HealthConnectSync] wires it to Health Connect, [InfovoreApi] and [SecureSettings];
 * the read parameters, sync order and policy are the ones described in android/README.md.
 *
 * [destination] is the normalised endpoint every upload of this run goes to; [credentialsReady]
 * is false when the endpoint or token is missing.
 */
class HealthSyncEngine(
    private val reader: HealthReader,
    private val uploader: HealthUploader,
    private val store: HealthSyncStore,
    private val ownPackage: String,
    private val destination: String,
    private val credentialsReady: Boolean,
    private val clock: () -> Long = System::currentTimeMillis,
    private val reconcileTargetIds: Int = ReconcilePlanner.TARGET_IDS,
    private val verifyAuthRecovery: (onProgress: (String) -> Unit) -> Unit = {},
) {
    data class SyncSummary(
        val inserted: Int = 0,
        val updated: Int = 0,
        val deleted: Int = 0,
        /** Types whose server-side deletions could not be re-verified, with the reason. */
        val unverified: List<String> = emptyList(),
    ) {
        operator fun plus(other: SyncSummary) = SyncSummary(
            inserted = inserted + other.inserted,
            updated = updated + other.updated,
            deleted = deleted + other.deleted,
            unverified = unverified + other.unverified,
        )
    }

    /** The persisted windows still waiting to be re-verified (including dismissed ones). */
    val gaps: List<ReconcileGap> get() = ReconcileGaps.decode(store.reconcileGapsText)

    /** What [confirmDelete] did; nothing is deleted unless [Deleted]. */
    sealed interface ConfirmOutcome {
        /** The confirmed rows were deleted; [summary] is the following re-verification of the rest of the gap. */
        data class Deleted(val deleted: Int, val summary: SyncSummary) : ConfirmOutcome

        /** The saved refusal no longer matches what the user confirmed (or is gone): nothing was sent. */
        data object Outdated : ConfirmOutcome

        /** Re-reading found different records than the refused request listed: nothing was sent. */
        data object SourceChanged : ConfirmOutcome

        /**
         * The server would now delete other rows than confirmed: [wouldDelete] instead of the
         * confirmed number, or ([sameCount]) as many but not the same set. Nothing was deleted.
         */
        data class CountChanged(val wouldDelete: Int, val checked: Int, val sameCount: Boolean = false) : ConfirmOutcome

        /** The server did not accept or report the confirmation (e.g. an older server): nothing was deleted. */
        data class NotAccepted(val reason: String) : ConfirmOutcome
    }

    // Independent of the all-types change token: works after upgrades and
    // when a large historical step import has never finished.
    // [reconcile]: the read is part of a history rescan, so also re-verify deletions (see ReconcilePlanner).
    suspend fun runSleep(onProgress: (String) -> Unit = {}, reconcile: Boolean = false): SyncSummary {
        store.lastSleepStatus = "正在讀取睡眠…"
        onProgress(store.lastSleepStatus)
        try {
            require(credentialsReady) { "請先儲存 endpoint 與 token" }
            val granted = reader.grantedPermissions()
            require(HealthCatalog.SLEEP.readPermission in granted) {
                "尚未授權讀取睡眠，請按「授權 Health Connect」"
            }
            val days = historyDays(granted)
            val end = clock()
            val result = uploadHistoryType(
                HealthCatalog.SLEEP, end - days * DAY_MS, end, { progress ->
                    store.lastSleepStatus = progress
                    onProgress(progress)
                }, newestFirst = true, reconcile = reconcile,
            )
            val count = result.inserted + result.updated
            store.lastSleepStatus = if (count == 0) {
                "${now()}：${HealthStatus.SLEEP_EMPTY}（查詢 $days 天）"
            } else {
                "${now()}：睡眠同步完成 · ${ReconcileText.counts(result.inserted, result.updated, 0)}"
            }
            onProgress(store.lastSleepStatus)
            return result
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            store.lastSleepStatus = "${now()}：睡眠未完成：${ErrorText.describe(error)}"
            onProgress(store.lastSleepStatus)
            throw error
        }
    }

    suspend fun run(onProgress: (String) -> Unit = {}): SyncSummary {
        onProgress("檢查連線設定與 Health Connect 權限…")
        require(credentialsReady) { "請先儲存 Infovore endpoint 與 HEALTH_CONNECT_TOKEN" }
        val granted = reader.grantedPermissions()
        val missing = HealthCatalog.readPermissions - granted
        require(missing.isEmpty()) { "請先授權 Health Connect（尚缺 ${missing.size} 項權限）" }

        var token = store.changesToken
        var scan: HistoryScan? = null
        var resumed = false
        if (token == null) {
            scan = HistoryScan.resumable(store.historyScan, destination)
            if (scan != null) {
                resumed = true
            } else {
                // Capture the token before the historical scan so changes made while
                // the scan runs are included in the following incremental pass.
                onProgress("建立增量同步游標…")
                val captured = reader.changesToken()
                val end = clock()
                scan = HistoryScan(
                    changesToken = captured,
                    startMs = end - historyDays(granted) * DAY_MS,
                    endMs = end,
                    destination = destination,
                )
                store.saveHistoryScan(scan)
            }
            token = scan.changesToken
        }
        // Refresh sleep on every run, even with an existing change token. Within a scan its
        // deletions are re-verified once; a resumed scan does not send that reconcile again.
        val sleepReconcile = scan != null && HealthCatalog.SLEEP.key !in scan.completed
        var summary = runSleep(onProgress, reconcile = sleepReconcile)
        if (scan != null) {
            var progress: HistoryScan = scan
            if (sleepReconcile) {
                progress = progress.withCompleted(HealthCatalog.SLEEP.key)
                store.saveHistoryScan(progress)
            }
            val order = HealthCatalog.historyOrder
            val remaining = progress.remaining(order.map { it.key })
            onProgress(
                if (resumed) {
                    "繼續上次中斷的初始掃描（剩 ${remaining.size} / ${order.size} 類）…"
                } else {
                    "初始掃描最近 ${(progress.endMs - progress.startMs) / DAY_MS} 天…"
                },
            )
            val canReconcile = HistoryScan.canReconcile(
                resumed,
                historyPermission = HealthCatalog.HISTORY_PERMISSION in granted,
                startMs = progress.startMs,
                nowMs = clock(),
            )
            // Sleep has already been uploaded before the larger histories.
            for (type in order) {
                if (type.key !in remaining) continue
                summary += uploadHistoryType(type, progress.startMs, progress.endMs, onProgress, reconcile = canReconcile)
                if (!canReconcile) {
                    summary += unverified(type, progress.startMs, progress.endMs, ReconcileText.PERMISSION_WINDOW)
                }
                progress = progress.withCompleted(type.key)
                store.saveHistoryScan(progress)
            }
            store.finishHistoryScan(progress.changesToken)
        }

        var currentToken = requireNotNull(token)
        do {
            onProgress("檢查初始掃描期間的新變更…")
            val response = reader.changes(currentToken)
            if (response.tokenExpired) {
                store.resetChangesToken()
                onProgress("增量游標已過期，重新掃描歷史資料…")
                return run(onProgress)
            }
            val records = response.upserts.filter { it.originPackage != ownPackage }
            val deletedIds = response.deletedIds
            for (chunk in records.chunked(50)) {
                upload(chunk, emptyList(), onProgress).also {
                    summary += SyncSummary(inserted = it.inserted, updated = it.updated)
                }
                onProgress("上傳增量資料：${records.size} 筆；刪除 ${deletedIds.size} 筆…")
            }
            for (chunk in deletedIds.chunked(250)) {
                upload(emptyList(), chunk, onProgress).also { summary += SyncSummary(deleted = it.deleted) }
            }
            // A retry with no accepted uploads may still need to prove authentication.
            if (!response.hasMore) verifyAuthRecovery(onProgress)
            currentToken = response.nextToken
            store.changesToken = currentToken
        } while (response.hasMore)

        onProgress("同步完成：新增 ${summary.inserted}、更新 ${summary.updated}、刪除 ${summary.deleted}${ReconcileText.note(summary.unverified)}")
        return summary
    }

    /**
     * Re-reads each persisted [ReconcileGap] window and sends only its reconcile windows (no
     * record uploads). A gap is cleared only when every window of it was confirmed; a refusal
     * (e.g. HTTP 409 from the server's deletion limits) keeps it with the new reason. Windows the
     * read permission may not fully cover are not sent at all.
     */
    suspend fun reverify(onProgress: (String) -> Unit = {}): SyncSummary {
        onProgress("檢查連線設定與 Health Connect 權限…")
        require(credentialsReady) { "請先儲存 Infovore endpoint 與 HEALTH_CONNECT_TOKEN" }
        // Dismissed reminders stay as they are: the user chose to keep the server's rows.
        val pending = gaps.filterNot { it.dismissed }
        if (pending.isEmpty()) return SyncSummary()
        val granted = reader.grantedPermissions()
        var summary = SyncSummary()
        for (gap in pending) summary += reverifyGap(gap, granted, onProgress)
        onProgress(
            if (summary.unverified.isEmpty()) "重新核實完成：刪除 ${summary.deleted} 筆來源已刪除的資料"
            else "重新核實未完成${ReconcileText.note(summary.unverified)}",
        )
        return summary
    }

    private suspend fun reverifyGap(gap: ReconcileGap, granted: Set<String>, onProgress: (String) -> Unit): SyncSummary {
        val type = HealthCatalog.type(gap.dataType)
        if (type == null) {
            // Not a type this version syncs (only from a damaged setting): nothing can verify it.
            store.reconcileGapsText = ReconcileGaps.encode(gaps.filterNot { it.dataType == gap.dataType })
            return SyncSummary()
        }
        if (type.readPermission !in granted) return unverified(type, gap.startMs, gap.endMs, ReconcileText.NO_READ_PERMISSION)
        if (!readable(gap.startMs, granted)) return unverified(type, gap.startMs, gap.endMs, ReconcileText.PERMISSION_WINDOW)
        return uploadHistoryType(type, gap.startMs, gap.endMs, onProgress, reconcile = true, uploadRecords = false)
    }

    private fun readable(startMs: Long, granted: Set<String>) = HistoryScan.canReconcile(
        resumed = true,
        historyPermission = HealthCatalog.HISTORY_PERMISSION in granted,
        startMs = startMs,
        nowMs = clock(),
    )

    /**
     * Deletes, after the user explicitly confirmed it, exactly [expected] server rows of the
     * window the server refused for [dataType] (see [GapRefusal]). Nothing is sent unless the
     * saved refusal still says [expected], carries the server's confirm token, and a fresh,
     * complete read of that window lists exactly the same set of record ids as the refused
     * request did (compared by [ReconcileWindow.idsDigest]); the server then deletes only if the
     * rows it would delete are still exactly the set its token names (same count, within
     * [ReconcileWindow.MAX_CONFIRMED_DELETES]). Any mismatch updates the gap so the user has to
     * confirm the new numbers. After a confirmed deletion the rest of the gap is re-verified under
     * the normal limits.
     */
    suspend fun confirmDelete(dataType: String, expected: Int, onProgress: (String) -> Unit = {}): ConfirmOutcome {
        onProgress("檢查連線設定與 Health Connect 權限…")
        require(credentialsReady) { "請先儲存 Infovore endpoint 與 HEALTH_CONNECT_TOKEN" }
        val gap = gaps.firstOrNull { it.dataType == dataType }
        val refusal = gap?.refusal
        val type = HealthCatalog.type(dataType)
        if (gap == null || refusal == null || type == null || !gap.confirmable || refusal.wouldDelete != expected) {
            return ConfirmOutcome.Outdated
        }
        val granted = reader.grantedPermissions()
        require(type.readPermission in granted) { "尚未授權讀取${type.label}，未刪除任何資料" }
        require(readable(refusal.startMs, granted)) { "${ReconcileText.PERMISSION_WINDOW}，未刪除任何資料" }

        // Re-read the refused window completely; a failed read propagates and sends nothing.
        onProgress("重新讀取${type.label}資料以確認…")
        val planner = ReconcilePlanner(
            dataType, refusal.startMs, refusal.endMs, ascending = true,
            targetIds = ReconcilePlanner.MAX_IDS, maxIds = ReconcilePlanner.MAX_IDS,
        )
        val windows = mutableListOf<ReconcileWindow>()
        var pageToken: String? = null
        do {
            val page = reader.readPage(dataType, refusal.startMs, refusal.endMs, pageToken, ascending = true)
            windows += planner.add(page.items.map { ReconcilePlanner.Item(it.id, it.startMs, it.endMs) })
            pageToken = page.nextPageToken?.takeIf(String::isNotEmpty)
        } while (pageToken != null)
        planner.finish()?.let(windows::add)
        val window = windows.singleOrNull()
        if (planner.failure != null || window == null || window.recordIds.size != refusal.sentIds ||
            ReconcileWindow.idsDigest(window.recordIds) != refusal.idsDigest
        ) {
            replaceGap(dataType) { it.copy(reason = ReconcileText.CHANGED_BEFORE_CONFIRM, refusal = null, checkedAtMs = clock()) }
            return ConfirmOutcome.SourceChanged
        }

        onProgress("刪除已確認的 $expected 筆${type.label}資料…")
        val result = try {
            upload(
                emptyList(), emptyList(), onProgress,
                window.copy(confirmDeleteExpected = expected, confirmDeleteToken = refusal.confirmToken),
            )
        } catch (refused: InfovoreApi.HttpStatusException) {
            val counts = refused.refusal
            return when {
                // Nothing left to delete (e.g. an earlier attempt committed but its answer was
                // lost): settle the rest of the gap under the normal limits.
                refused.status == 409 && counts != null && counts.wouldDelete == 0 -> {
                    replaceGap(dataType) { it.copy(reason = ReconcileText.NOTHING_LEFT_TO_DELETE, refusal = null, checkedAtMs = clock()) }
                    val rest = reverifyGap(gaps.first { it.dataType == dataType }, granted, onProgress)
                    onProgress(
                        "伺服器上已沒有要刪除的${type.label}資料" +
                            if (rest.unverified.isEmpty()) "，其餘範圍核實完成" else ReconcileText.note(rest.unverified),
                    )
                    ConfirmOutcome.Deleted(0, rest)
                }
                refused.status == 409 && counts != null -> {
                    val sameCount = counts.wouldDelete == expected
                    replaceGap(dataType) {
                        it.copy(
                            reason = ReconcileText.confirmMismatch(counts.wouldDelete, sameCount),
                            refusal = refusal.copy(
                                wouldDelete = counts.wouldDelete,
                                checked = counts.checked,
                                sentIds = window.recordIds.size,
                                byOrigin = counts.byOrigin,
                                confirmToken = counts.confirmToken,
                                idsDigest = ReconcileWindow.idsDigest(window.recordIds),
                            ),
                            checkedAtMs = clock(),
                        )
                    }
                    ConfirmOutcome.CountChanged(counts.wouldDelete, counts.checked, sameCount)
                }
                refused.status == 400 || refused.status == 409 -> {
                    replaceGap(dataType) { it.copy(reason = ReconcileText.CONFIRM_UNSUPPORTED, refusal = null, checkedAtMs = clock()) }
                    ConfirmOutcome.NotAccepted(ReconcileText.CONFIRM_UNSUPPORTED)
                }
                else -> throw refused
            }
        }
        if (!result.reconciled) {
            replaceGap(dataType) { it.copy(reason = ReconcileText.NOT_REPORTED, refusal = null, checkedAtMs = clock()) }
            return ConfirmOutcome.NotAccepted(ReconcileText.NOT_REPORTED)
        }
        // The confirmed window is settled; the rest of the gap is verified under the normal limits.
        replaceGap(dataType) { it.copy(reason = ReconcileText.confirmedDeleted(result.deleted), refusal = null, checkedAtMs = clock()) }
        val updated = gaps.first { it.dataType == dataType }
        val rest = reverifyGap(updated, granted, onProgress)
        onProgress(
            // 0: a retried request the server had already applied (it reports no count the second time).
            (if (result.deleted > 0) "已刪除 ${result.deleted} 筆已確認的${type.label}資料" else "伺服器已套用確認的${type.label}刪除") +
                if (rest.unverified.isEmpty()) "，其餘範圍核實完成" else ReconcileText.note(rest.unverified),
        )
        return ConfirmOutcome.Deleted(result.deleted, rest)
    }

    private fun replaceGap(dataType: String, change: (ReconcileGap) -> ReconcileGap) {
        store.reconcileGapsText = ReconcileGaps.encode(ReconcileGaps.update(gaps, dataType, change))
    }

    // The configured window is capped by what Health Connect lets us read:
    // 30 days unless the history permission was granted.
    private fun historyDays(granted: Set<String>): Long {
        val allowed = if (HealthCatalog.HISTORY_PERMISSION in granted) 3650L else 30L
        return store.historyDays.toLong().coerceAtMost(allowed)
    }

    /**
     * Reads every [type] record in [startMs, endMs) page by page and (with [uploadRecords])
     * uploads it. With [reconcile], the pages also feed a [ReconcilePlanner], and each window it
     * completes is sent so the server can drop rows the phone no longer has. A refused window, a
     * read that breaks the planner's assumptions, or a failed read or upload stops reconciling
     * this type; the type is then reported in [SyncSummary.unverified] and saved as a
     * [ReconcileGap]. A completed pass clears the type's gap. A failed read of any page also
     * saves the gap (nothing more is sent for the type).
     */
    private suspend fun uploadHistoryType(
        type: HealthCatalog.Type,
        startMs: Long,
        endMs: Long,
        onProgress: (String) -> Unit,
        newestFirst: Boolean = false,
        reconcile: Boolean = false,
        uploadRecords: Boolean = true,
    ): SyncSummary {
        var summary = SyncSummary()
        var processed = 0
        var pageToken: String? = null
        val planner = if (reconcile) {
            ReconcilePlanner(type.key, startMs, endMs, ascending = !newestFirst, targetIds = reconcileTargetIds)
        } else {
            null
        }
        var unverified: String? = null
        var refusal: GapRefusal? = null
        fun sendWindows(windows: List<ReconcileWindow>) {
            for (window in windows) {
                if (unverified != null) return
                val result = try {
                    upload(emptyList(), emptyList(), onProgress, window)
                } catch (refused: InfovoreApi.HttpStatusException) {
                    if (refused.status != 400 && refused.status != 409) throw refused
                    unverified = ReconcileText.serverRejected(refused.status)
                    // Kept so the user can review (and, within the server's ceiling, confirm) it.
                    refusal = refused.refusal?.let {
                        GapRefusal(
                            window.startMs, window.endMs, it.wouldDelete, it.checked, window.recordIds.size, it.byOrigin,
                            confirmToken = it.confirmToken,
                            idsDigest = ReconcileWindow.idsDigest(window.recordIds),
                        )
                    }
                    return
                }
                if (!result.reconciled) {
                    unverified = ReconcileText.NOT_REPORTED
                    return
                }
                summary += SyncSummary(deleted = result.deleted)
            }
        }
        onProgress("讀取${type.label}資料…")
        do {
            val response = try {
                reader.readPage(type.key, startMs, endMs, pageToken, ascending = !newestFirst)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                // An incomplete read can never be reconciled: no window of the rest is sent, and the
                // type stays unverified until a later complete pass.
                if (planner != null) recordGap(type, startMs, endMs, unverified ?: ReconcileText.READ_FAILED, refusal)
                throw error
            }
            if (uploadRecords) {
                for (chunk in response.items.chunked(50)) {
                    upload(chunk, emptyList(), onProgress).also {
                        summary += SyncSummary(inserted = it.inserted, updated = it.updated)
                    }
                }
            }
            if (planner != null) {
                sendWindows(planner.add(response.items.map { ReconcilePlanner.Item(it.id, it.startMs, it.endMs) }))
            }
            processed += response.items.size
            onProgress("${type.label}：已處理 $processed 筆")
            pageToken = response.nextPageToken?.takeIf(String::isNotEmpty)
        } while (pageToken != null)
        // Upload failures (network, HTTP 5xx including the server's retryable 503) propagate
        // without side effects: the sync fails, the scan keeps its progress, and the type is read
        // and reconciled again on the next run.
        if (planner != null) {
            if (unverified == null) planner.finish()?.let { sendWindows(listOf(it)) }
            val reason = unverified ?: planner.failure
            if (reason != null) {
                summary += unverified(type, startMs, endMs, reason, refusal)
            } else {
                store.reconcileGapsText = ReconcileGaps.encode(ReconcileGaps.verified(gaps, type.key, startMs, endMs))
            }
        }
        return summary
    }

    /** Saves the gap and returns the summary line for it. */
    private fun unverified(type: HealthCatalog.Type, startMs: Long, endMs: Long, reason: String, refusal: GapRefusal? = null): SyncSummary {
        recordGap(type, startMs, endMs, reason, refusal)
        return SyncSummary(unverified = listOf("${type.label}（$reason）"))
    }

    private fun recordGap(type: HealthCatalog.Type, startMs: Long, endMs: Long, reason: String, refusal: GapRefusal? = null) {
        store.reconcileGapsText = ReconcileGaps.encode(
            ReconcileGaps.record(gaps, ReconcileGap(type.key, startMs, endMs, reason, clock(), refusal)),
        )
    }

    private fun upload(
        records: List<HealthItem>,
        deletedRecordIds: List<String>,
        onProgress: (String) -> Unit,
        reconcile: ReconcileWindow? = null,
    ) = uploader.upload(records, deletedRecordIds, reconcile) { attempt, message ->
        onProgress("連線中斷，正在進行第 $attempt 次上傳：$message")
    }

    private fun now(): Instant = Instant.ofEpochMilli(clock())

    private companion object {
        const val DAY_MS = 24L * 60 * 60 * 1000
    }
}

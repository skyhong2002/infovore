package tw.skyhong.infovore.health.robo

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.KeyEvent
import android.view.View
import android.widget.Button
import android.widget.EditText
import androidx.appcompat.app.AlertDialog
import androidx.core.content.edit
import androidx.core.view.ViewCompat
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.BodyFatRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.ChangesTokenRequest
import androidx.health.connect.client.testing.FakeHealthConnectClient
import androidx.health.connect.client.testing.FakePermissionController
import androidx.health.connect.client.units.Energy
import androidx.health.connect.client.units.Length
import androidx.health.connect.client.units.Mass
import androidx.health.connect.client.units.Percentage
import androidx.work.ListenableWorker.Result
import androidx.work.testing.TestListenableWorkerBuilder
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowDialog
import tw.skyhong.infovore.health.CanonicalJson
import tw.skyhong.infovore.health.EndpointPolicy
import tw.skyhong.infovore.health.FakeIngestServer
import tw.skyhong.infovore.health.HealthCatalog
import tw.skyhong.infovore.health.HealthConnectAccess
import tw.skyhong.infovore.health.HealthConnectSync
import tw.skyhong.infovore.health.HistoryScan
import tw.skyhong.infovore.health.InfovoreApi
import tw.skyhong.infovore.health.MainActivity
import tw.skyhong.infovore.health.MiniJson
import tw.skyhong.infovore.health.R
import tw.skyhong.infovore.health.ReconcileGaps
import tw.skyhong.infovore.health.SyncEnvironment
import tw.skyhong.infovore.health.SyncRunner
import tw.skyhong.infovore.health.SyncWorker
import tw.skyhong.infovore.health.repoFile
import tw.skyhong.infovore.health.robo.Robo.descendants
import tw.skyhong.infovore.health.robo.Robo.hasVisibleText
import java.io.File
import java.time.Clock
import java.util.concurrent.TimeUnit
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.concurrent.atomic.AtomicInteger

/**
 * The two main flows of the health section, end to end inside the app: the real MainActivity,
 * SyncRunner, HealthSyncEngine, HealthConnectReader (over FakeHealthConnectClient with synthetic
 * records) and InfovoreApi, talking HTTP to a local [FakeIngestServer].
 *
 * The successful first sync is also the Android half of the cross-language chain test: the exact
 * requests it sends are compared with tests/fixtures/android-sync-golden.json, and the server's
 * tests/android-chain.test.ts replays that same file into the real ingest service and checks the
 * public pages. Regenerate the file after an intended wire change with
 * `INFOVORE_UPDATE_GOLDEN=1 ./gradlew testDebugUnitTest --tests '*SyncFlowUiTest*'` and commit it
 * together with a passing server test.
 */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp-xxhdpi")
class SyncFlowUiTest {
    /** Ticks a millisecond per call so the fake's change log stays ordered; deterministic. */
    private class TickingClock(private var ms: Long) : Clock() {
        override fun instant(): Instant = Instant.ofEpochMilli(ms++)
        override fun getZone(): ZoneId = ZoneOffset.UTC
        override fun withZone(zone: ZoneId?): Clock = this
    }

    private val server = FakeIngestServer()
    private val syncIds = AtomicInteger()

    @Before
    fun setUp() {
        EndpointPolicy.testHttpHost = "127.0.0.1"
        SyncEnvironment.testClock = { NOW.toEpochMilli() }
        SyncEnvironment.testSyncIds = { "android-golden-sync-%04d".format(syncIds.incrementAndGet()) }
        val settings = Robo.settings()
        settings.endpoint = server.endpoint
        settings.token = TOKEN
        Robo.app.getSharedPreferences("infovore_health", Context.MODE_PRIVATE).edit { putString("device_id", DEVICE_ID) }
    }

    @After
    fun tearDown() {
        server.close()
        EndpointPolicy.testHttpHost = null
        SyncEnvironment.testClock = null
        SyncEnvironment.testSyncIds = null
    }

    private fun healthConnect(records: List<Record>): FakePermissionController {
        val permissions = FakePermissionController(grantAll = false).apply {
            grantPermissions(HealthConnectSync.readPermissions + HealthCatalog.HISTORY_PERMISSION + HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND)
        }
        val fake = FakeHealthConnectClient(packageName = ORIGIN, clock = TickingClock(NOW.toEpochMilli() - 3_600_000L), permissionController = permissions)
        runBlocking { fake.insertRecords(records) }
        HealthConnectAccess.testClient = fake
        return permissions
    }

    private fun launch(): MainActivity {
        val controller = Robolectric.buildActivity(MainActivity::class.java).setup()
        Robo.waitFor { true }
        return controller.get()
    }

    private val MainActivity.root: View get() = window.decorView

    /** The health section's own "立即同步" (the setup card's next-step button has the same label and comes first). */
    private fun syncButton(activity: MainActivity): Button =
        descendants(activity.root).filterIsInstance<Button>().last { Robo.asRead(it.text.toString()) == activity.getString(R.string.action_sync_all) && it.isShown }

    private fun waitForSyncToFinish() {
        Robo.waitFor(timeoutMs = 30_000) { SyncRunner.state.value.running == null && !SyncRunner.coordinator.state.value.busy }
        Robo.idle()
    }

    @Suppress("UNCHECKED_CAST")
    private fun json(text: String) = MiniJson.parse(text) as Map<String, Any?>

    private fun intOf(value: Any?): Int = (value as Double).toInt()

    // ---- Successful first sync, recorded as the golden chain file ----

    /**
     * Answers like the real ingest service does for a fresh database: every uploaded record is
     * new (201, inserted = records), and each reconcile window is confirmed with nothing to delete.
     * tests/android-chain.test.ts checks these answers against the real server.
     */
    private fun freshServerAnswer(request: FakeIngestServer.Request): FakeIngestServer.Response {
        val body = json(request.body)
        val records = (body["records"] as List<*>).size
        val reconcile = body["reconcile"] as Map<*, *>?
        val reconciled = reconcile?.let {
            ""","reconciled":{"dataType":"${it["dataType"]}","start":"${it["start"]}","end":"${it["end"]}","checked":${(it["recordIds"] as List<*>).size},"deleted":0}"""
        } ?: ""
        return FakeIngestServer.Response(
            if (records > 0) 201 else 200,
            """{"ok":true,"inserted":$records,"updated":0,"deleted":0$reconciled}""",
        )
    }

    @Test
    fun aFirstSyncFromTheButtonUploadsEverythingAndCompletesSetup() {
        healthConnect(goldenRecords())
        server.responder = ::freshServerAnswer
        val activity = launch()
        val root = activity.root
        // Connection saved and Health Connect granted; only the first sync is left.
        assertTrue(hasVisibleText(root, "已完成 2 / 3 步"))
        val button = syncButton(activity)
        assertTrue(button.isEnabled)

        button.performClick()
        waitForSyncToFinish()

        val settings = Robo.settings()
        assertTrue(settings.lastStatus, settings.lastStatus.endsWith("同步完成 · 新增 9"))
        assertFalse(settings.lastSyncFailed)
        assertTrue(settings.initialImportDone)
        assertEquals("every rescanned type was verified", emptyList<Any>(), ReconcileGaps.decode(settings.reconcileGapsText))
        // On screen: the sync result, the completed setup, and no error or reminder.
        assertTrue(hasVisibleText(root, "同步完成"))
        // Setup is done: the checklist card is gone; the section headers carry the status.
        assertFalse(hasVisibleText(root, activity.getString(R.string.setup_title)))
        assertFalse(hasVisibleText(root, "歷史尚未完整核實"))
        assertFalse(hasVisibleText(root, activity.getString(R.string.action_retry)))

        // Every request is a Health Connect batch with the saved token.
        assertTrue(server.requests.all { it.method == "POST" && it.path == "/api/ingest/health-connect" })
        assertTrue(server.requests.all { it.authorization == "Bearer $TOKEN" && it.contentType == "application/json" })
        assertGolden(server.requests.map { request ->
            val answer = freshServerAnswer(request)
            val answered = json(answer.body)
            mapOf(
                "method" to request.method,
                "path" to request.path,
                "authorization" to request.authorization,
                "contentType" to request.contentType,
                "body" to json(request.body),
                "response" to mapOf(
                    "status" to answer.status,
                    "inserted" to answered["inserted"],
                    "updated" to answered["updated"],
                    "deleted" to answered["deleted"],
                    "reconciled" to (answered["reconciled"] != null),
                ),
            )
        })
    }

    private fun assertGolden(requests: List<Map<String, Any?>>) {
        val produced = CanonicalJson.write(
            mapOf(
                "description" to GOLDEN_DESCRIPTION,
                "phoneClock" to NOW.toString(),
                "requests" to requests,
            ),
        )
        val file = repoFile(GOLDEN)
        val update = System.getProperty("infovore.updateGolden") == "1" || System.getenv("INFOVORE_UPDATE_GOLDEN") == "1"
        if (update) {
            file.writeText(produced)
            println("Rewrote $GOLDEN (${requests.size} requests)")
            return
        }
        check(file.isFile) { "$GOLDEN is missing; create it with INFOVORE_UPDATE_GOLDEN=1 (see the class comment)" }
        assertEquals(
            "The recorded first sync differs from $GOLDEN. If the change is intended, regenerate it with " +
                "INFOVORE_UPDATE_GOLDEN=1 and make tests/android-chain.test.ts pass with it.",
            file.readText(),
            produced,
        )
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "zh-rTW-w360dp-h800dp-xhdpi")
    fun revokedPermissionAndFailedSyncKeepTheLastSuccessVisibleAndRecover() {
        RuntimeEnvironment.setFontScale(1.3f)
        val backoffMs = mutableListOf<Long>()
        SyncEnvironment.testApiTiming = InfovoreApi.Timing(sleep = { backoffMs.add(it) })
        val permissions = healthConnect(goldenRecords())
        val settings = Robo.settings()
        settings.initialImportDone = true
        val previousSuccess = NOW.minusSeconds(3_600)
        settings.lastSuccessfulSyncMs = previousSuccess.toEpochMilli()
        settings.lastStatus = "${previousSuccess}：同步完成 · 新增 9"
        val controller = Robolectric.buildActivity(MainActivity::class.java).setup()
        val activity = controller.get()
        val root = activity.root
        Robo.idle()
        val health = Robo.sectionHeader(root, activity.getString(R.string.section_health))
        if (!hasVisibleText(root, activity.getString(R.string.result_sleep))) health.performClick()

        controller.pause()
        permissions.revokePermission(HealthCatalog.readPermissions.first { it.endsWith("READ_STEPS") })
        controller.resume()
        Robo.idle()
        val revokedIsExplained = health.contentDescription.toString().contains("權限已撤銷") &&
            hasVisibleText(root, "步數")
        val setupStaysComplete = !hasVisibleText(root, activity.getString(R.string.setup_title))
        assertFalse(syncButton(activity).isEnabled)
        assertTrue(Robo.button(root, activity.getString(R.string.action_sync_sleep)).isEnabled)
        assertEquals(0, server.requests.size)
        captureRecovery(root, "revoked")

        val repair = descendants(root).filterIsInstance<Button>().last {
            it.isShown && Robo.asRead(it.text.toString()).let { label -> label.contains("Health Connect") && label.contains("授權") }
        }
        assertTrue(repair.requestFocusFromTouch())
        assertTrue(repair.height >= Robo.dp(activity, 48))
        repair.performClick()
        val settingsOpened = shadowOf(activity).nextStartedActivity?.action ==
            android.health.connect.HealthConnectManager.ACTION_MANAGE_HEALTH_PERMISSIONS

        controller.pause()
        permissions.grantPermissions(HealthCatalog.readPermissions)
        controller.resume()
        Robo.idle()
        val sync = syncButton(activity)
        assertTrue(sync.isEnabled)
        val focusReturnsToSync = sync.hasFocus()

        server.responder = { FakeIngestServer.Response(502, """{"error":"synthetic outage"}""") }
        val failureStart = System.nanoTime()
        sync.performClick()
        waitForSyncToFinish()
        val failureMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - failureStart)
        val failedRequests = server.requests.size
        assertEquals(4, failedRequests)
        assertEquals(listOf(1_000L, 2_000L, 4_000L), backoffMs)
        assertEquals(previousSuccess.toEpochMilli(), settings.lastSuccessfulSyncMs)
        assertTrue(hasVisibleText(root, "HTTP 502"))
        val errorIsReadable = !hasVisibleText(root, "synthetic outage")
        val successReadable = descendants(root).any {
            it.isShown && it.contentDescription?.let { description ->
                description.startsWith("上次成功同步") && Robo.asRead(description.toString()).contains("1 小時前")
            } == true && androidx.core.view.ViewCompat.isScreenReaderFocusable(it)
        }
        captureRecovery(root, "failure")

        server.responder = ::freshServerAnswer
        val action = descendants(root).filterIsInstance<Button>().firstOrNull {
            it.isShown && it.isEnabled && Robo.asRead(it.text.toString()) == "重試完整同步"
        }
        val recoveryStart = System.nanoTime()
        (action ?: Robo.button(root, activity.getString(R.string.action_retry))).performClick()
        waitForSyncToFinish()
        val recoveryMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - recoveryStart)
        val recoveryRequests = server.requests.size - failedRequests
        assertEquals(16, recoveryRequests)
        assertTrue(settings.lastSuccessfulSyncMs!! > previousSuccess.toEpochMilli())
        assertFalse(hasVisibleText(root, "HTTP 502"))
        assertTrue(hasVisibleText(root, "同步完成"))
        captureRecovery(root, "recovered")
        println("health recovery: HTTP requests 0 / ${failedRequests} / ${recoveryRequests}; " +
            "failure ${failureMs} ms; retry ${recoveryMs} ms; backoff ${backoffMs} ms (Robolectric, waits stubbed)")
        assertEquals(
            "revocation explained / setup stays complete / settings opened / sync regains focus / last success accessible / named retry / no raw HTTP body",
            listOf(true, true, true, true, true, true, true),
            listOf(revokedIsExplained, setupStaysComplete, settingsOpened, focusReturnsToSync, successReadable, action != null, errorIsReadable),
        )
    }

    @Test
    fun denyingThePermissionRequestOffersSettingsAndLeavesSyncBlocked() {
        healthConnect(emptyList()).replaceGrantedPermissions(emptySet())
        val activity = launch()
        val root = activity.root
        Robo.button(root, "授權 Health Connect").performClick()
        val shadow = shadowOf(activity)
        val request = requireNotNull(shadow.nextStartedActivityForResult)
        shadow.receiveResult(request.intent, Activity.RESULT_CANCELED, Intent())
        Robo.idle()
        assertTrue(hasVisibleText(root, "沒有新增權限"))
        assertTrue(hasVisibleText(root, "請選「應用程式權限」→「Infovore」"))
        assertTrue(Robo.button(root, "開啟 Health Connect 設定").isEnabled)
        assertFalse(syncButton(activity).isEnabled)
        assertEquals(0, server.requests.size)
    }

    @Test
    fun switchingDestinationWhileTheInitialHistoryScanIsIncompleteRequiresConfirmation() {
        healthConnect(goldenRecords())
        val settings = Robo.settings()
        val scan = HistoryScan(
            changesToken = "partial-history",
            startMs = NOW.minusSeconds(86_400).toEpochMilli(),
            endMs = NOW.toEpochMilli(),
            destination = server.endpoint,
            completed = setOf("sleep_session"),
        )
        settings.saveHistoryScan(scan)
        assertNull(settings.changesToken)
        assertFalse(settings.initialImportDone)

        val activity = launch()
        val root = activity.root
        Robo.sectionHeader(root, activity.getString(R.string.section_connection)).performClick()
        FakeIngestServer(::freshServerAnswer).use { replacement ->
            activity.findViewById<EditText>(R.id.endpoint_input).setText(replacement.endpoint)
            val save = Robo.button(root, activity.getString(R.string.action_save_connection))
            save.performClick()
            val dialog = ShadowDialog.getLatestDialog() as AlertDialog
            assertTrue(hasVisibleText(dialog.window!!.decorView, "清除目前的同步進度"))
            dialog.getButton(AlertDialog.BUTTON_NEGATIVE).performClick()
            Robo.idle()
            assertEquals(server.endpoint, settings.endpoint)
            assertEquals(scan, settings.historyScan)

            save.performClick()
            (ShadowDialog.getLatestDialog() as AlertDialog).getButton(AlertDialog.BUTTON_POSITIVE).performClick()
            Robo.idle()
            assertEquals(replacement.endpoint, settings.endpoint)
            assertNull(settings.historyScan)
            assertTrue(replacement.requests.isEmpty())
        }
    }

    @Test
    fun changingDestinationPublishesTheWholeConnectionBeforeBackgroundSyncCanRun() {
        healthConnect(goldenRecords())
        val settings = Robo.settings()
        settings.initialImportDone = true
        settings.changesToken = "previous-destination-cursor"
        settings.lastSleepStatus = "$NOW：睡眠同步完成 · 新增 1"
        val activity = launch()
        val root = activity.root
        Robo.sectionHeader(root, activity.getString(R.string.section_connection)).performClick()
        FakeIngestServer(::freshServerAnswer).use { newServer ->
            val newToken = "synthetic-new-destination-token-0123456789"
            activity.findViewById<EditText>(R.id.endpoint_input).setText(newServer.endpoint)
            activity.findViewById<EditText>(R.id.token_input).setText(newToken)
            activity.findViewById<EditText>(R.id.history_days_input).setText("14")
            val save = Robo.button(root, activity.getString(R.string.action_save_connection))
            fun confirmSwitch() {
                save.performClick()
                (ShadowDialog.getLatestDialog() as AlertDialog).getButton(AlertDialog.BUTTON_POSITIVE).performClick()
                Robo.idle()
            }
            val preferences = Robo.app.getSharedPreferences("infovore_health", Context.MODE_PRIVATE)
            var publishedConnection: Triple<String, String, Int>? = null
            var interruptedWorker: Result? = null
            val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
                if (key == "endpoint") {
                    publishedConnection = Triple(settings.endpoint, settings.token, settings.historyDays)
                    interruptedWorker = runBlocking { TestListenableWorkerBuilder<SyncWorker>(Robo.app).build().doWork() }
                }
            }
            preferences.registerOnSharedPreferenceChangeListener(listener)
            try {
                confirmSwitch()
            } finally {
                preferences.unregisterOnSharedPreferenceChangeListener(listener)
            }

            assertEquals(Triple(newServer.endpoint, newToken, 14), publishedConnection)
            assertEquals(Result.retry(), interruptedWorker)
            assertTrue(newServer.requests.isEmpty())
            assertNull(settings.changesToken)
            assertEquals("睡眠尚未檢查", settings.lastSleepStatus)
            assertFalse(settings.initialImportDone)
            assertTrue(settings.lastStatus.contains("同步目的地已變更"))

            assertEquals(Result.success(), runBlocking { TestListenableWorkerBuilder<SyncWorker>(Robo.app).build().doWork() })
            assertTrue(newServer.requests.isNotEmpty())
            assertTrue(newServer.requests.all { it.authorization == "Bearer $newToken" })
            assertTrue(server.requests.isEmpty())
        }
    }

    @Test
    fun upgradeFromLegacySuccessPreservesSetupThroughFailureAndRecovery() {
        healthConnect(goldenRecords())
        val cursor = runBlocking {
            requireNotNull(HealthConnectAccess.testClient).getChangesToken(ChangesTokenRequest(HealthConnectSync.recordTypes))
        }
        // Releases before the success-time and first-full-sync keys used the status line and cursor.
        val previousSuccess = NOW.minusSeconds(3_600)
        val preferences = Robo.app.getSharedPreferences("infovore_health", Context.MODE_PRIVATE)
        preferences.edit {
            putString("last_status", "$previousSuccess：背景同步完成，新增 9、更新 0、刪除 0")
            putString("changes_token", cursor)
        }
        assertFalse(preferences.contains("last_successful_sync_ms"))
        assertFalse(preferences.contains("first_full_sync_done"))

        val controller = Robolectric.buildActivity(MainActivity::class.java).setup()
        val activity = controller.get()
        val root = activity.root
        Robo.idle()
        assertFalse(hasVisibleText(root, activity.getString(R.string.setup_title)))
        val health = Robo.sectionHeader(root, activity.getString(R.string.section_health))
        health.performClick()
        Robo.idle()
        assertTrue(hasVisibleText(root, "1 小時前"))

        SyncEnvironment.testApiTiming = InfovoreApi.Timing(sleep = {})
        server.responder = { FakeIngestServer.Response(502, """{"error":"synthetic legacy outage"}""") }
        syncButton(activity).performClick()
        waitForSyncToFinish()

        assertEquals(4, server.requests.size)
        assertTrue(Robo.settings().lastSyncFailed)
        assertEquals(previousSuccess.toEpochMilli(), preferences.getLong("last_successful_sync_ms", -1))
        assertTrue(preferences.getBoolean("first_full_sync_done", false))
        assertEquals(cursor, Robo.settings().changesToken)

        controller.pause().stop().destroy()
        val reopened = launch()
        assertTrue(hasVisibleText(reopened.root, "HTTP 502"))
        assertTrue(hasVisibleText(reopened.root, "1 小時前"))
        assertFalse(hasVisibleText(reopened.root, reopened.getString(R.string.setup_title)))
        server.responder = ::freshServerAnswer

        Robo.button(reopened.root, reopened.getString(R.string.action_retry_full)).performClick()
        waitForSyncToFinish()

        assertTrue(server.requests.size > 4)
        assertFalse(Robo.settings().lastSyncFailed)
        assertEquals(NOW.toEpochMilli(), Robo.settings().lastSuccessfulSyncMs)
        assertTrue(Robo.settings().initialImportDone)
        assertTrue(hasVisibleText(reopened.root, "剛剛"))
        assertFalse(hasVisibleText(reopened.root, "HTTP 502"))
    }

    @Test
    fun anInterruptedLegacyCursorDoesNotProveCompletion() {
        val settings = Robo.settings()
        settings.changesToken = "synthetic-interrupted-cursor"
        settings.lastStatus = "${NOW.minusSeconds(600)}：同步中"
        assertFalse(settings.initialImportDone)
        settings.recordFullSync("同步失敗：合成錯誤", failed = true)
        assertNull(settings.lastSuccessfulSyncMs)
        assertFalse(settings.initialImportDone)
    }

    @Test
    fun restoringReadPermissionsMovesFocusEvenWithBackgroundAccessMissing() {
        val permissions = healthConnect(goldenRecords())
        HealthConnectAccess.testFeaturesAvailable = true
        try {
            val background = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND
            permissions.revokePermission(background)
            permissions.revokePermission(HealthCatalog.SLEEP.readPermission)
            Robo.settings().initialImportDone = true
            val controller = Robolectric.buildActivity(MainActivity::class.java).setup()
            val activity = controller.get()
            val root = activity.root
            Robo.idle()

            val repair = Robo.button(root, "在 Health Connect 設定中授權")
            assertTrue(repair.requestFocusFromTouch())
            repair.performClick()
            assertEquals(android.health.connect.HealthConnectManager.ACTION_MANAGE_HEALTH_PERMISSIONS, shadowOf(activity).nextStartedActivity?.action)
            controller.pause()
            permissions.grantPermission(HealthCatalog.SLEEP.readPermission)
            controller.resume()
            Robo.idle()

            val sync = syncButton(activity)
            assertTrue(Robo.button(root, "允許背景讀取").isShown)
            assertTrue(sync.isEnabled)
            assertTrue(sync.hasFocus())
            assertEquals(0, server.requests.size)
        } finally {
            HealthConnectAccess.testFeaturesAvailable = null
        }
    }

    private fun seedAuthFailure() {
        Robo.settings().apply {
            initialImportDone = true
            lastSuccessfulSyncMs = NOW.minusSeconds(7_200).toEpochMilli()
            lastStatus = "${NOW.minusSeconds(600)}：同步失敗：伺服器拒絕了 token（HTTP 401），請確認填入的 token 與伺服器設定相同。"
            lastSyncFailed = true
        }
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "zh-rTW-w360dp-h800dp-xxhdpi")
    fun restoringReadPermissionsWithA401FocusesConnectionRepair() {
        RuntimeEnvironment.setFontScale(1.3f)
        seedAuthFailure()
        val permissions = healthConnect(goldenRecords())
        val sleep = HealthCatalog.SLEEP.readPermission
        permissions.revokePermission(sleep)
        permissions.revokePermission(HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND)
        HealthConnectAccess.testFeaturesAvailable = true
        try {
            val controller = Robolectric.buildActivity(MainActivity::class.java).setup().windowFocusChanged(true)
            val activity = controller.get()
            val root = activity.root
            Robo.idle()

            val permissionRepair = Robo.button(root, "在 Health Connect 設定中授權")
            assertEquals(activity.getColor(R.color.brand_primary), ViewCompat.getBackgroundTintList(permissionRepair)?.defaultColor)
            assertTrue(permissionRepair.requestFocusFromTouch())
            press(activity, KeyEvent.KEYCODE_ENTER)
            assertEquals(android.health.connect.HealthConnectManager.ACTION_MANAGE_HEALTH_PERMISSIONS, shadowOf(activity).nextStartedActivity?.action)
            controller.pause()
            permissions.grantPermission(sleep)
            controller.resume()
            Robo.idle()

            val openConnection = Robo.button(root, activity.getString(R.string.action_open_connection))
            assertEquals(activity.getColor(R.color.brand_primary), ViewCompat.getBackgroundTintList(openConnection)?.defaultColor)
            assertTrue(Robo.button(root, "允許背景讀取").isShown)
            captureRecovery(root, "permission-return-with-401")
            assertEquals(openConnection, root.findFocus())
            assertEquals(0, server.requests.size)
        } finally {
            HealthConnectAccess.testFeaturesAvailable = null
        }
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "zh-rTW-w411dp-h891dp-night-xxhdpi")
    fun savedAuthFailureOffersKeyboardRecoveryAfterOpeningTheApp() {
        RuntimeEnvironment.setFontScale(2f)
        healthConnect(goldenRecords())
        seedAuthFailure()
        assertNull(SyncRunner.state.value.error)
        val activity = launch()
        val root = activity.root
        val retry = Robo.button(root, "重試完整同步")
        val openConnection = Robo.button(root, activity.getString(R.string.action_open_connection))
        assertTrue(retry.isEnabled)
        assertEquals(activity.getColor(R.color.brand_primary), ViewCompat.getBackgroundTintList(openConnection)?.defaultColor)
        assertEquals(activity.getColor(R.color.primary_container), ViewCompat.getBackgroundTintList(retry)?.defaultColor)
        assertTrue(openConnection.requestFocusFromTouch())
        assertEquals(retry, openConnection.focusSearch(View.FOCUS_FORWARD))
        assertTrue(hasVisibleText(root, "HTTP 401"))
        assertTrue(retry.height >= Robo.dp(activity, 48))
        captureRecovery(root, "saved-auth-failure")
        val replacement = "synthetic-replacement-token-0123456789"
        server.responder = { request ->
            if (request.authorization == "Bearer $replacement") freshServerAnswer(request)
            else FakeIngestServer.Response(401, """{"error":"invalid token"}""")
        }
        retry.performClick()
        waitForSyncToFinish()
        assertEquals("Bearer $TOKEN", server.requests.single().authorization)
        assertTrue(Robo.settings().lastSyncFailed)

        assertTrue(openConnection.requestFocusFromTouch())
        press(activity, KeyEvent.KEYCODE_ENTER)
        Robo.idle()
        val connection = Robo.sectionHeader(root, activity.getString(R.string.section_connection))
        assertTrue(connection.isFocused)
        assertEquals(activity.getString(R.string.state_expanded), connection.stateDescription)

        val tokenInput = activity.findViewById<EditText>(R.id.token_input)
        tabTo(activity, tokenInput)
        tokenInput.setText(replacement)
        tabTo(activity, Robo.button(root, activity.getString(R.string.action_save_connection)))
        press(activity, KeyEvent.KEYCODE_ENTER)
        Robo.idle()
        assertEquals(replacement, Robo.settings().token)
        assertTrue(Robo.settings().lastSyncFailed)
        assertEquals(1, server.requests.size)
        assertFalse(openConnection.isShown)
        assertEquals(activity.getColor(R.color.brand_primary), ViewCompat.getBackgroundTintList(retry)?.defaultColor)

        captureRecovery(root, "credentials-saved-ready-to-retry")
        assertEquals(retry, root.findFocus())
        press(activity, KeyEvent.KEYCODE_ENTER)
        waitForSyncToFinish()
        assertFalse(Robo.settings().lastSyncFailed)
        assertFalse(hasVisibleText(root, "HTTP 401"))
        assertTrue(server.requests.size > 1)
        assertTrue(server.requests.drop(1).all { it.authorization == "Bearer $replacement" })
    }

    private fun press(activity: MainActivity, key: Int) {
        activity.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, key))
        activity.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, key))
        Robo.idle()
    }

    private fun tabTo(activity: MainActivity, target: View) {
        repeat(8) {
            val focused = requireNotNull(activity.root.findFocus())
            if (focused == target) return
            // Robolectric has no hardware input pipeline. Follow Android's forward focus search.
            assertTrue(focused.focusSearch(View.FOCUS_FORWARD)?.requestFocus() == true)
            Robo.idle()
        }
        assertEquals(target, activity.root.findFocus())
    }

    private fun captureRecovery(root: View, name: String) {
        val directory = System.getProperty("infovore.screenshots")?.takeIf { it.isNotBlank() } ?: return
        val scroll = root.findViewById<android.widget.ScrollView>(R.id.scroll)
        scroll.scrollTo(0, 0)
        Robo.idle()
        val bitmap = Bitmap.createBitmap(root.width, root.height, Bitmap.Config.ARGB_8888)
        root.draw(Canvas(bitmap))
        File(directory).mkdirs()
        File(directory, "recovery-$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        bitmap.recycle()
    }

    // ---- A refused reconcile window, confirmed on screen ----

    @Test
    fun aRefusedDeletionIsShownWithItsSourcesAndDeletedOnlyAfterTwoConfirmations() {
        healthConnect((1..3).map { i -> steps("refusal-steps-$i", "2026-09-0${i + 5}T01:00:00Z", "2026-09-0${i + 5}T02:00:00Z", 1000L * i) })
        var confirmed = false
        server.responder = { request ->
            val body = json(request.body)
            @Suppress("UNCHECKED_CAST")
            val reconcile = body["reconcile"] as Map<String, Any?>?
            val confirm = reconcile?.get("confirmDelete") as Map<*, *>?
            when {
                reconcile?.get("dataType") != "steps" || confirmed -> freshServerAnswer(request)
                confirm == null -> FakeIngestServer.Response(
                    409,
                    """{"error":"Reconcile would delete 30 of 33 stored records","reconcile":{"status":"rejected","wouldDelete":30,"checked":33,""" +
                        """"byOrigin":[{"origin":"$ORIGIN","count":25},{"origin":"other","count":5}],"confirmToken":"$CONFIRM_TOKEN"}}""",
                )
                confirm["token"] == CONFIRM_TOKEN && intOf(confirm["expected"]) == 30 -> {
                    confirmed = true
                    FakeIngestServer.Response(
                        200,
                        """{"ok":true,"inserted":0,"updated":0,"deleted":30,"reconciled":{"dataType":"steps","start":"${reconcile["start"]}",""" +
                            """"end":"${reconcile["end"]}","checked":33,"deleted":30,"confirmed":true}}""",
                    )
                }
                else -> FakeIngestServer.Response(400, """{"error":"unexpected confirmation"}""")
            }
        }
        val activity = launch()
        val root = activity.root
        syncButton(activity).performClick()
        waitForSyncToFinish()

        // The sync itself succeeded; the refused window became a reminder with the server's counts and sources.
        assertTrue(Robo.settings().initialImportDone)
        assertTrue(hasVisibleText(root, "歷史尚未完整核實：步數"))
        assertTrue(hasVisibleText(root, "伺服器偵測到要刪除 30 筆（窗內共 33 筆）"))
        assertTrue(hasVisibleText(root, "來自：25 筆 $ORIGIN、5 筆其他 App"))
        val gap = ReconcileGaps.decode(Robo.settings().reconcileGapsText).single()
        assertEquals(CONFIRM_TOKEN, gap.refusal?.confirmToken)
        val sentBefore = server.requests.size

        // First dialog: what will be deleted, including the sources.
        Robo.button(root, "我確認來源端已刪除，刪除這 30 筆").performClick()
        Robo.idle()
        val first = ShadowDialog.getLatestDialog() as AlertDialog
        assertTrue(first.isShowing)
        val firstText = Robo.descendants(first.window!!.decorView).filterIsInstance<android.widget.TextView>().joinToString("\n") { it.text.toString() }
        assertTrue(firstText, firstText.contains("刪除伺服器上的 30 筆步數資料？"))
        assertTrue(firstText, firstText.contains("來自：25 筆 $ORIGIN、5 筆其他 App"))
        first.getButton(AlertDialog.BUTTON_POSITIVE).performClick()
        Robo.idle()
        // Second dialog: cannot be undone. Nothing has been sent yet.
        val second = ShadowDialog.getLatestDialog() as AlertDialog
        assertTrue(second !== first && second.isShowing)
        assertEquals("刪除 30 筆", second.getButton(AlertDialog.BUTTON_POSITIVE).text.toString())
        assertEquals(sentBefore, server.requests.size)
        second.getButton(AlertDialog.BUTTON_POSITIVE).performClick()
        waitForSyncToFinish()

        // Exactly one confirmation went out, with the server's token and the confirmed count,
        // listing the three records the phone still has; then the rest of the gap was re-verified.
        val confirmations = server.requests.drop(sentBefore).map { json(it.body) }
            .filter { (it["reconcile"] as Map<*, *>?)?.get("confirmDelete") != null }
        val confirmation = confirmations.single()["reconcile"] as Map<*, *>
        assertEquals(mapOf("expected" to 30.0, "token" to CONFIRM_TOKEN), confirmation["confirmDelete"])
        assertEquals(3, (confirmation["recordIds"] as List<*>).size)
        assertTrue(server.requests.size > sentBefore + 1)
        // The reminder is gone and the result is shown.
        assertEquals(emptyList<Any>(), ReconcileGaps.decode(Robo.settings().reconcileGapsText))
        assertFalse(hasVisibleText(root, "歷史尚未完整核實"))
        assertFalse(hasVisibleText(root, "我確認來源端已刪除"))
        assertTrue(hasVisibleText(root, "已刪除 30 筆已確認的步數資料，其餘範圍核實完成"))
        assertNull(SyncRunner.state.value.error)
    }

    // ---- Synthetic Health Connect records ----

    private fun at(text: String): Instant = Instant.parse(text)

    private fun meta(key: String) = Metadata.manualEntry(key, 1, null)

    private fun steps(key: String, start: String, end: String, count: Long) =
        StepsRecord(startTime = at(start), startZoneOffset = UTC, endTime = at(end), endZoneOffset = UTC, count = count, metadata = meta(key))

    /** One or two records of every synced type, inside the 7-day window before [NOW] (ascending per type). */
    private fun goldenRecords(): List<Record> = listOf(
        SleepSessionRecord(
            startTime = at("2026-09-08T15:30:00Z"), startZoneOffset = UTC, endTime = at("2026-09-08T22:30:00Z"), endZoneOffset = UTC,
            metadata = meta("golden-sleep-1"), title = null, notes = "golden private sleep note",
            stages = listOf(
                SleepSessionRecord.Stage(at("2026-09-08T15:30:00Z"), at("2026-09-08T18:00:00Z"), SleepSessionRecord.STAGE_TYPE_LIGHT),
                SleepSessionRecord.Stage(at("2026-09-08T18:00:00Z"), at("2026-09-08T20:00:00Z"), SleepSessionRecord.STAGE_TYPE_DEEP),
                SleepSessionRecord.Stage(at("2026-09-08T20:00:00Z"), at("2026-09-08T22:30:00Z"), SleepSessionRecord.STAGE_TYPE_REM),
            ),
        ),
        ExerciseSessionRecord(
            startTime = at("2026-09-09T00:10:00Z"), startZoneOffset = UTC, endTime = at("2026-09-09T00:40:00Z"), endZoneOffset = UTC,
            metadata = meta("golden-walk-1"), exerciseType = ExerciseSessionRecord.EXERCISE_TYPE_WALKING,
            title = null, notes = "golden private workout note",
        ),
        steps("golden-steps-1", "2026-09-09T00:00:00Z", "2026-09-09T01:00:00Z", 4000),
        steps("golden-steps-2", "2026-09-09T09:00:00Z", "2026-09-09T10:00:00Z", 2543),
        DistanceRecord(
            startTime = at("2026-09-09T00:00:00Z"), startZoneOffset = UTC, endTime = at("2026-09-09T01:00:00Z"), endZoneOffset = UTC,
            distance = Length.meters(3200.0), metadata = meta("golden-distance-1"),
        ),
        TotalCaloriesBurnedRecord(
            startTime = at("2026-09-09T00:00:00Z"), startZoneOffset = UTC, endTime = at("2026-09-09T01:00:00Z"), endZoneOffset = UTC,
            energy = Energy.kilocalories(250.0), metadata = meta("golden-calories-1"),
        ),
        HeartRateRecord(
            startTime = at("2026-09-09T00:15:00Z"), startZoneOffset = UTC, endTime = at("2026-09-09T00:20:00Z"), endZoneOffset = UTC,
            samples = listOf(
                HeartRateRecord.Sample(at("2026-09-09T00:16:00Z"), 64),
                HeartRateRecord.Sample(at("2026-09-09T00:18:00Z"), 80),
            ),
            metadata = meta("golden-heart-1"),
        ),
        WeightRecord(time = at("2026-09-09T23:00:00Z"), zoneOffset = UTC, weight = Mass.kilograms(68.4), metadata = meta("golden-weight-1")),
        BodyFatRecord(time = at("2026-09-09T23:00:00Z"), zoneOffset = UTC, percentage = Percentage(21.5), metadata = meta("golden-body-fat-1")),
    )

    private companion object {
        val UTC: ZoneOffset = ZoneOffset.UTC

        /** The phone's clock during the recorded sync (noon in Taipei). */
        val NOW: Instant = Instant.parse("2026-09-10T04:00:00Z")

        /** The server tests' INGEST_TOKEN (Health Connect falls back to it), so the golden replays as recorded. */
        const val TOKEN = "test-token-with-at-least-32-characters"
        const val DEVICE_ID = "android-golden-device-01"
        const val ORIGIN = "com.example.goldenwatch"
        val CONFIRM_TOKEN = "c0ffee".repeat(10) + "abcd"
        const val GOLDEN = "tests/fixtures/android-sync-golden.json"
        const val GOLDEN_DESCRIPTION =
            "Recorded by android/app/src/test/java/tw/skyhong/infovore/health/robo/SyncFlowUiTest.kt: every request the " +
                "Android app sends during one successful first sync (button press on MainActivity, real HealthSyncEngine and " +
                "InfovoreApi, synthetic Health Connect records, fixed clock and batch ids), with the answer the test's fake " +
                "server gave. tests/android-chain.test.ts replays the requests in order into the real ingest service, checks " +
                "that the real answers match, and checks the public pages. Regenerate with INFOVORE_UPDATE_GOLDEN=1 (see the " +
                "test); never edit by hand. Synthetic data only."
    }
}

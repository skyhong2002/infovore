package tw.skyhong.infovore.health.robo

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.widget.EditText
import androidx.appcompat.app.AlertDialog
import androidx.work.ListenableWorker.Result
import androidx.work.testing.TestListenableWorkerBuilder
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.shadows.ShadowDialog
import tw.skyhong.infovore.health.EndpointPolicy
import tw.skyhong.infovore.health.FakeIngestServer
import tw.skyhong.infovore.health.InfovoreApi
import tw.skyhong.infovore.health.MainActivity
import tw.skyhong.infovore.health.R
import tw.skyhong.infovore.health.SyncEnvironment
import tw.skyhong.infovore.health.location.LocationFix
import tw.skyhong.infovore.health.location.LocationJson
import tw.skyhong.infovore.health.location.LocationQueue
import tw.skyhong.infovore.health.location.LocationSettings
import tw.skyhong.infovore.health.location.LocationUploadWorker
import tw.skyhong.infovore.health.location.LocationUploader
import tw.skyhong.infovore.health.location.TimelineImporter
import tw.skyhong.infovore.health.ui.LocationPanel
import tw.skyhong.infovore.health.ui.LocationState
import java.io.File

/**
 * Queued fixes and Timeline imports reaching a local [FakeIngestServer] through the real
 * [InfovoreApi]: what is sent, and that the queue only shrinks once the server stored a batch.
 */
@RunWith(RobolectricTestRunner::class)
class LocationUploadTest {
    private val server = FakeIngestServer()

    @Before
    fun setUp() {
        val settings = Robo.settings()
        EndpointPolicy.testHttpHost = "127.0.0.1"
        SyncEnvironment.testApiTiming = InfovoreApi.Timing(connectTimeoutMs = 2_000, readTimeoutMs = 2_000, retryDelaysMs = listOf(1L), sleep = {})
        settings.endpoint = server.endpoint
        settings.token = Robo.HEALTH_TOKEN
    }

    @After
    fun tearDown() = server.close()

    private fun fixes(count: Int, from: Long = 1_767_225_600_000) =
        (0 until count).map { LocationFix(from + it * 60_000L, 25.0 + it * 1e-4, 121.5, accuracy = 10.0) }

    private fun queue(endpoint: String = server.endpoint) = LocationQueue(Robo.app, endpoint)

    private fun runWorker() = runBlocking { TestListenableWorkerBuilder<LocationUploadWorker>(Robo.app).build().doWork() }

    private fun openLocationScreen() = Robolectric.buildActivity(
        MainActivity::class.java, Intent(Robo.app, MainActivity::class.java).putExtra(MainActivity.EXTRA_OPEN_LOCATION, true),
    ).setup()

    private fun changeConnectionOnFirstResponse(replacement: FakeIngestServer) {
        server.responder = {
            if (server.requests.size == 1) {
                Robo.settings().saveConnection(replacement.endpoint, REPLACEMENT_TOKEN, 7, resetDestination = true)
            }
            FakeIngestServer.Response(200, """{"ok":true}""")
        }
    }

    @Test
    fun queuedFixesUploadInBatchesAndLeaveTheQueueOnlyOnceStored() {
        val queue = queue()
        fixes(1_500).forEach(queue::add)
        server.responder = { FakeIngestServer.Response(200, """{"ok":true}""") }

        assertEquals(1_500, LocationUploader.uploadQueued(Robo.app))
        assertEquals(0, queue.size())
        assertEquals(listOf(1_000, 500), server.requests.map { JSONObject(it.body).getJSONArray("points").length() })
        val request = server.requests.first()
        assertEquals("/api/ingest/location/batches", request.path)
        assertEquals("Bearer ${Robo.HEALTH_TOKEN}", request.authorization)
        val body = JSONObject(request.body)
        assertEquals("live", body.getString("source"))
        assertEquals(Robo.settings().deviceId, body.getString("deviceId"))
        assertEquals("2026-01-01T00:00:00Z", body.getJSONArray("points").getJSONObject(0).getString("time"))
    }

    @Test
    fun aFailedUploadKeepsTheFixesAndTheWorkerRetriesOrStops() {
        val queue = queue()
        fixes(3).forEach(queue::add)

        server.responder = { FakeIngestServer.Response(503, """{"error":"busy"}""") }
        val transient = runWorker()
        assertEquals(Result.retry(), transient)
        assertEquals(3, queue.size())
        assertTrue(LocationSettings(Robo.app).lastUploadFailed)

        server.responder = { FakeIngestServer.Response(401, """{"error":"Unauthorized"}""") }
        val refused = runWorker()
        assertEquals(Result.failure(), refused)
        assertEquals(3, queue.size())

        server.responder = { FakeIngestServer.Response(200, """{"ok":true}""") }
        assertEquals(Result.success(), runWorker())
        assertEquals(0, queue.size())
        assertFalse(LocationSettings(Robo.app).lastUploadFailed)
    }

    @Test
    fun aDestinationChangeKeepsUnsentFixesOnTheOldQueueAcrossWorkerRuns() {
        val queue = queue()
        val points = fixes(LocationJson.MAX_POINTS_PER_BATCH + 1)
        points.forEach(queue::add)

        FakeIngestServer().use { replacement ->
            changeConnectionOnFirstResponse(replacement)
            assertEquals(Result.failure(), runWorker())
            val accepted = server.requests.single()
            assertEquals("Bearer ${Robo.HEALTH_TOKEN}", accepted.authorization)
            assertEquals(LocationJson.MAX_POINTS_PER_BATCH, JSONObject(accepted.body).getJSONArray("points").length())
            assertTrue(replacement.requests.isEmpty())
            assertEquals(listOf(points.last()), queue.peek(2).fixes)

            assertEquals(Result.success(), runWorker())
            assertTrue(replacement.requests.isEmpty())
            val newPoint = fixes(1, points.last().timeMs + 60_000).single()
            queue(replacement.endpoint).add(newPoint)
            assertEquals(Result.success(), runWorker())
            val request = replacement.requests.single()
            assertEquals("Bearer $REPLACEMENT_TOKEN", request.authorization)
            assertEquals(listOf(newPoint.timeMs), pointTimes(request))
            assertEquals(listOf(points.last()), queue.peek(2).fixes)

            Robo.settings().saveConnection(server.endpoint, Robo.HEALTH_TOKEN, 7, resetDestination = true)
            assertEquals(Result.success(), runWorker())
            assertEquals(listOf(points.last().timeMs), pointTimes(server.requests.last()))
            assertEquals(0, queue.size())
        }
    }

    @Test
    fun rotatingTheTokenDuringLocationBackoffKeepsTheQueueForTheSameEndpoint() {
        val queue = queue()
        val point = fixes(1).single()
        queue.add(point)
        val timing = requireNotNull(SyncEnvironment.testApiTiming)
        val sleeps = mutableListOf<Long>()
        SyncEnvironment.testApiTiming = timing.copy(sleep = {
            sleeps += it
            Robo.settings().saveConnection("${server.endpoint}/", REPLACEMENT_TOKEN, 7, resetDestination = false)
        })
        server.responder = {
            FakeIngestServer.Response(503, """{"error":"busy"}""", headers = mapOf("Retry-After" to "1"))
        }

        assertEquals(Result.failure(), runWorker())
        assertEquals(listOf(1_000L), sleeps)
        assertEquals("Bearer ${Robo.HEALTH_TOKEN}", server.requests.single().authorization)
        assertEquals(listOf(point), queue.peek(2).fixes)

        server.responder = { FakeIngestServer.Response(200, """{"ok":true}""") }
        assertEquals(Result.success(), runWorker())
        assertEquals("Bearer $REPLACEMENT_TOKEN", server.requests.last().authorization)
        assertEquals(listOf(point.timeMs), pointTimes(server.requests.last()))
        assertEquals(0, queue.size())
    }

    @Test
    fun locationOnlyDestinationChangeAsksAndRetainsTheUnlabelledLegacyFile() {
        val settings = Robo.settings()
        assertFalse(settings.hasSyncProgress)
        val queue = queue()
        val points = fixes(2)
        queue.add(points[0])
        val legacyRow = LocationJson.encodeLine(points[1]) + "\n"
        val legacy = File(Robo.app.noBackupFilesDir, LocationQueue.LEGACY_FILE_NAME).apply { writeText(legacyRow) }

        val screen = openLocationScreen()
        val activity = screen.get()
        val root = activity.window.decorView
        Robo.waitFor { Robo.hasVisibleText(root, "舊版記錄的定位點缺少伺服器資訊") }
        Robo.sectionHeader(root, activity.getString(R.string.section_connection)).performClick()
        FakeIngestServer().use { replacement ->
            val endpoint = activity.findViewById<EditText>(R.id.endpoint_input)
            endpoint.setText(replacement.endpoint)
            val save = Robo.button(root, activity.getString(R.string.action_save_connection))
            save.performClick()
            val dialog = ShadowDialog.getLatestDialog() as AlertDialog
            assertTrue(Robo.hasVisibleText(dialog.window!!.decorView, "尚未上傳的定位點會保留在手機"))
            assertFalse(Robo.hasVisibleText(dialog.window!!.decorView, "歷史資料"))
            dialog.getButton(AlertDialog.BUTTON_NEGATIVE).performClick()
            Robo.idle()
            assertEquals(server.endpoint, settings.endpoint)

            save.performClick()
            (ShadowDialog.getLatestDialog() as AlertDialog).getButton(AlertDialog.BUTTON_POSITIVE).performClick()
            Robo.idle()
            assertEquals(replacement.endpoint, settings.endpoint)
            Robo.waitFor { Robo.hasVisibleText(root, "其他伺服器的待上傳定位點仍在手機") }
            assertEquals(Result.success(), runWorker())
            assertTrue(replacement.requests.isEmpty())
        }

        assertEquals(listOf(points[0]), queue.peek(2).fixes)
        settings.saveConnection(server.endpoint, Robo.HEALTH_TOKEN, 7, resetDestination = true)
        assertEquals(Result.success(), runWorker())
        assertEquals(listOf(points[0].timeMs), pointTimes(server.requests.single()))
        assertEquals(legacyRow, legacy.readText())
        assertEquals(0, queue.size())
        screen.pause().stop().destroy()
    }

    @Test
    fun acknowledgingAnInFlightBatchAfterTrimKeepsUnsentRowsIncludingAnIdenticalFix() {
        val queue = queue()
        val points = fixes(LocationQueue.MAX_LINES)
        val batchSize = LocationJson.MAX_POINTS_PER_BATCH
        queue.add(points.first())
        val file = requireNotNull(Robo.app.noBackupFilesDir.listFiles()).single { it.name.startsWith("location-queue-") }
        // Seed a full queue. The first unsent row has the same payload as a sent row.
        file.bufferedWriter().use { writer ->
            points.forEachIndexed { index, fix ->
                writer.appendLine("fixture-$index,${LocationJson.encodeLine(if (index == batchSize) points.first() else fix)}")
            }
        }
        SyncEnvironment.testApiTiming = requireNotNull(SyncEnvironment.testApiTiming).copy(readTimeoutMs = 10_000)
        val appended = fixes(499, points.last().timeMs + 60_000)
        server.responder = {
            if (server.requests.size == 1) {
                appended.forEach(queue::add) // With the first add, this triggers the real 500-append trim.
                FakeIngestServer.Response(200, """{"ok":true}""")
            } else {
                FakeIngestServer.Response(401, """{"error":"Unauthorized"}""")
            }
        }

        assertEquals(Result.failure(), runWorker())
        assertEquals(2, server.requests.size)
        assertEquals(points.take(batchSize).map { it.timeMs }, pointTimes(server.requests.first()))
        val firstUnsent = listOf(points.first(), points[batchSize + 1])
        assertEquals(firstUnsent.map { it.timeMs }, pointTimes(server.requests.last()).take(2))
        assertEquals(firstUnsent, queue.peek(2).fixes)
        assertEquals(LocationQueue.MAX_LINES + appended.size - batchSize, queue.size())
    }

    private fun pointTimes(request: FakeIngestServer.Request): List<Long> {
        val points = JSONObject(request.body).getJSONArray("points")
        return (0 until points.length()).map {
            java.time.Instant.parse(points.getJSONObject(it).getString("time")).toEpochMilli()
        }
    }

    @Test
    fun aTimelineFileImportsInBatchesWhileItIsRead() {
        server.responder = { FakeIngestServer.Response(200, """{"ok":true}""") }
        val segments = (0 until 700).joinToString(",") { i ->
            val start = java.time.Instant.ofEpochSecond(1_767_225_600L + i * 3_600L)
            """{"startTime":"$start","endTime":"${start.plusSeconds(1_800)}","visit":{"topCandidate":{"placeId":"p$i","placeLocation":{"latLng":"25.0°, 121.5°"}}}}"""
        }
        val file = File(Robo.app.cacheDir, "Timeline.json").apply { writeText("""{"semanticSegments":[$segments]}""") }

        assertTrue(TimelineImporter.start(Robo.app, Uri.fromFile(file)))
        Robo.waitFor(10_000) { !TimelineImporter.state.value.running }

        val state = TimelineImporter.state.value
        assertFalse(state.message, state.failed)
        assertEquals(700, state.sent)
        assertEquals(listOf(500, 200), server.requests.map { JSONObject(it.body).getJSONArray("visits").length() })
        assertTrue(server.requests.all { JSONObject(it.body).getString("source") == "timeline" })
        assertTrue(LocationSettings(Robo.app).lastImportStatus!!.contains("700 次停留"))
    }

    @Test
    fun aConnectionChangeStopsTimelineAfterCountingTheAcceptedBatch() {
        val points = fixes(LocationJson.MAX_POINTS_PER_BATCH + 1).joinToString(",") {
            """{"timestampMs":"${it.timeMs}","latitudeE7":2500000,"longitudeE7":-1205000000}"""
        }
        val export = """{"locations":[$points]}"""
        val file = File(Robo.app.cacheDir, "synthetic-timeline.json").apply { writeText(export) }

        FakeIngestServer().use { replacement ->
            changeConnectionOnFirstResponse(replacement)
            val screen = openLocationScreen()
            val activity = screen.get()
            val root = activity.window.decorView
            Robo.button(root, "選擇時間軸檔案").performClick()
            val picker = checkNotNull(shadowOf(activity).nextStartedActivityForResult)
            assertTrue(activity.activityResultRegistry.dispatchResult(
                picker.requestCode, Activity.RESULT_OK, Intent().setData(Uri.fromFile(file)),
            ))
            Robo.waitFor(10_000) { Robo.hasVisibleText(root, "連線設定已變更，已停止匯入") }

            val state = TimelineImporter.state.value
            assertFalse(state.running)
            assertTrue(state.failed)
            assertEquals(LocationJson.MAX_POINTS_PER_BATCH, state.sent)
            assertTrue(Robo.hasVisibleText(root, "已上傳 1,000 筆"))
            assertTrue(LocationSettings(Robo.app).lastImportStatus!!.endsWith(checkNotNull(state.message)))
            val accepted = server.requests.single()
            assertEquals("Bearer ${Robo.HEALTH_TOKEN}", accepted.authorization)
            assertEquals(LocationJson.MAX_POINTS_PER_BATCH, JSONObject(accepted.body).getJSONArray("points").length())
            assertTrue(replacement.requests.isEmpty())
            assertEquals(export, file.readText())
            screen.pause().stop().destroy()
        }
    }

    @Test
    fun aFileThatIsNotATimelineSaysSo() {
        val file = File(Robo.app.cacheDir, "other.json").apply { writeText("""{"photos":[]}""") }
        assertTrue(TimelineImporter.start(Robo.app, Uri.fromFile(file)))
        Robo.waitFor(10_000) { !TimelineImporter.state.value.running }
        val state = TimelineImporter.state.value
        assertTrue(state.failed)
        assertTrue(state.message!!, state.message!!.contains("不是 Google 地圖時間軸"))
        assertTrue(server.requests.isEmpty())
    }

    @Test
    fun thePanelOnlyShowsRecordingWhenItCanRecord() {
        val off = LocationPanel.map(enabled = false, fineGranted = true, backgroundGranted = false, problem = null, queued = 0, connectionReady = true, importing = false)
        assertEquals(LocationState.OFF, off.state)
        assertFalse(off.uploadEnabled)
        val revoked = LocationPanel.map(enabled = true, fineGranted = false, backgroundGranted = false, problem = null, queued = 5, connectionReady = true, importing = false)
        assertEquals(LocationState.NO_PERMISSION, revoked.state)
        assertFalse(revoked.checked)
        val paused = LocationPanel.map(enabled = true, fineGranted = true, backgroundGranted = false, problem = "x", queued = 5, connectionReady = true, importing = true)
        assertEquals(LocationState.PAUSED, paused.state)
        assertTrue(paused.offerBackground && paused.uploadEnabled && !paused.importEnabled)
        val recording = LocationPanel.map(enabled = true, fineGranted = true, backgroundGranted = true, problem = null, queued = 0, connectionReady = false, importing = false)
        assertEquals(LocationState.RECORDING, recording.state)
        assertFalse(recording.offerBackground || recording.importEnabled)
    }

    private companion object {
        const val REPLACEMENT_TOKEN = "robolectric-replacement-token-0123456789"
    }
}

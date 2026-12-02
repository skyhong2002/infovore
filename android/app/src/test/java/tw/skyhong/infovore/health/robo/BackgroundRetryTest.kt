package tw.skyhong.infovore.health.robo

import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.response.ChangesResponse
import androidx.health.connect.client.testing.FakeHealthConnectClient
import androidx.health.connect.client.testing.FakePermissionController
import androidx.work.ListenableWorker.Result
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.testing.TestListenableWorkerBuilder
import androidx.work.workDataOf
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import tw.skyhong.infovore.health.BackgroundRetry
import tw.skyhong.infovore.health.DestinationChange
import tw.skyhong.infovore.health.EndpointPolicy
import tw.skyhong.infovore.health.FakeIngestServer
import tw.skyhong.infovore.health.HealthConnectAccess
import tw.skyhong.infovore.health.HealthConnectReader
import tw.skyhong.infovore.health.HealthConnectSync
import tw.skyhong.infovore.health.HistoryScan
import tw.skyhong.infovore.health.InfovoreApi
import tw.skyhong.infovore.health.SyncEnvironment
import tw.skyhong.infovore.health.SyncFailureAlerts
import tw.skyhong.infovore.health.SyncKind
import tw.skyhong.infovore.health.SyncRunner
import tw.skyhong.infovore.health.SyncScheduler
import tw.skyhong.infovore.health.SyncWorker
import tw.skyhong.infovore.health.ui.ErrorText
import tw.skyhong.infovore.health.ui.TimeText
import java.time.Instant
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.concurrent.CopyOnWriteArrayList

/**
 * The real background worker (SyncWorker) under WorkManager's test driver,
 * with the real HealthConnectSync and InfovoreApi talking HTTP to a local
 * [FakeIngestServer]: which failures stop at once, which retry within WorkManager's backoff, and
 * how the server's Retry-After sets the next attempt. Client waits are recorded, not slept.
 * Synthetic data only; nothing but 127.0.0.1 is contacted.
 */
@RunWith(RobolectricTestRunner::class)
class BackgroundRetryTest {
    private val server = FakeIngestServer()
    private val sleeps: MutableList<Long> = CopyOnWriteArrayList()
    private val permissions = FakePermissionController(grantAll = false).apply {
        grantPermissions(HealthConnectSync.readPermissions)
    }

    @Before
    fun setUp() {
        EndpointPolicy.testHttpHost = "127.0.0.1"
        SyncEnvironment.testApiTiming = InfovoreApi.Timing(
            connectTimeoutMs = 2_000,
            readTimeoutMs = 2_000,
            retryDelaysMs = listOf(1L, 2L, 4L),
            sleep = { sleeps += it },
        )
        val settings = Robo.settings()
        settings.endpoint = server.endpoint
        settings.token = Robo.HEALTH_TOKEN
        settings.initialImportDone = true
        // One synthetic steps record for runs that need to scan history.
        val now = Instant.now()
        val fake = FakeHealthConnectClient(
            permissionController = permissions,
        )
        runBlocking {
            fake.insertRecords(
                listOf(
                    StepsRecord(
                        startTime = now.minusSeconds(7_200), startZoneOffset = ZoneOffset.UTC,
                        endTime = now.minusSeconds(3_600), endZoneOffset = ZoneOffset.UTC,
                        count = 1_234, metadata = Metadata.manualEntry("retry-test-steps-1", 1, null),
                    ),
                ),
            )
        }
        HealthConnectAccess.testClient = fake
    }

    @After
    fun tearDown() {
        server.close()
        EndpointPolicy.testHttpHost = null
        SyncEnvironment.testApiTiming = null
    }

    private fun syncWorker(attempt: Int = 0, followUpOf: Int? = null): SyncWorker =
        TestListenableWorkerBuilder<SyncWorker>(Robo.app)
            .setRunAttemptCount(attempt)
            .apply { if (followUpOf != null) setInputData(workDataOf(SyncWorker.KEY_ATTEMPT to followUpOf, SyncWorker.KEY_FOLLOW_UP to true)) }
            .build()

    private fun followUps(): List<WorkInfo> =
        WorkManager.getInstance(Robo.app).getWorkInfosForUniqueWork(SyncScheduler.RETRY_WORK_NAME).get()

    private fun answer(status: Int, body: String, retryAfter: String? = null) {
        server.responder = { FakeIngestServer.Response(status, body, headers = retryAfter?.let { mapOf("Retry-After" to it) } ?: emptyMap()) }
    }

    private val busy = """{"error":"Storage is temporarily unavailable; keep the batch and retry later","retryable":true}"""

    // ---- Errors only the user can fix: no retry ----

    @Test
    fun a401EndsTheRunAtOnceAndSaysWhatToFix() = runBlocking {
        answer(401, """{"error":"Unauthorized"}""")
        assertEquals(Result.failure(), syncWorker().doWork())
        assertEquals("the client does not retry it either", 1, server.requests.size)
        assertTrue(sleeps.isEmpty())
        val status = Robo.settings().lastStatus
        assertTrue(status, status.contains("背景同步失敗，需要處理：伺服器拒絕了 token（HTTP 401）"))
        assertTrue(status, status.contains("不會重試這個錯誤"))
        assertTrue(Robo.settings().lastSyncFailed)
        // Counted at once: this period will not try again.
        assertEquals(1, Robo.settings().backgroundFailures)
        assertTrue(followUps().isEmpty())
    }

    @Test
    fun restoringRequiredReadPermissionKeepsTheUnresolvedCredentialRepair() = runBlocking {
        val settings = Robo.settings()
        val lastSuccess = Instant.parse("2026-01-01T00:00:00Z").toEpochMilli()
        settings.lastSuccessfulSyncMs = lastSuccess
        answer(401, """{"error":"Unauthorized"}""")
        assertEquals(Result.failure(), syncWorker().doWork())
        assertEquals(1, server.requests.size)
        val rejectedStatus = settings.lastStatus
        assertTrue(ErrorText.tokenRejected(rejectedStatus))
        val scan = requireNotNull(settings.historyScan)

        val required = HealthConnectSync.readPermissions.first { it.endsWith("READ_STEPS") }
        permissions.revokePermission(required)
        assertEquals(Result.failure(), syncWorker().doWork())
        assertEquals(1, server.requests.size)
        assertEquals(scan, settings.historyScan)
        assertEquals(lastSuccess, settings.lastSuccessfulSyncMs)

        permissions.grantPermission(required)
        assertTrue(settings.lastSyncFailed)
        assertEquals(rejectedStatus, settings.lastStatus)
        assertTrue(ErrorText.fixableByConnection(settings.lastStatus))
        assertFalse(settings.tokenChangedAfterFailure)

        val acceptedReplacement = "synthetic-accepted-replacement-token-0123456789"
        settings.token = acceptedReplacement
        server.responder = { request ->
            if (request.authorization == "Bearer $acceptedReplacement") {
                FakeIngestServer.Response(200, """{"ok":true,"reconciled":{}}""")
            } else {
                FakeIngestServer.Response(401, """{"error":"Unauthorized"}""")
            }
        }
        assertEquals(Result.success(), syncWorker().doWork())
        val recoveryRequests = server.requests.drop(1)
        assertTrue(recoveryRequests.isNotEmpty())
        assertTrue(recoveryRequests.all { it.method == "POST" && it.authorization == "Bearer $acceptedReplacement" })
        assertFalse(settings.lastSyncFailed)
    }

    @Test
    fun anEmptyIncrementalRetryValidatesTheSavedTokenBeforeRecordingRecovery() = runBlocking {
        val settings = Robo.settings()
        val cursor = HealthConnectReader(Robo.app).changesToken()
        settings.changesToken = cursor
        // A persisted rejection from an older app, with an established incremental cursor.
        val lastSuccess = Instant.parse("2026-01-01T00:00:00Z").toEpochMilli()
        settings.lastSuccessfulSyncMs = lastSuccess
        settings.lastStatus = "2026-01-01T01:00:00Z：同步失敗：伺服器拒絕了 token（HTTP 401）"
        settings.lastSyncFailed = true
        val wrongReplacement = "synthetic-wrong-replacement-token-0123456789"
        val acceptedReplacement = "synthetic-accepted-replacement-token-0123456789"
        server.responder = { request ->
            when {
                request.method != "GET" || request.path != "/api/ingest/health-connect/status" || request.body.isNotEmpty() ->
                    FakeIngestServer.Response(400, """{"error":"Expected read-only status request"}""")
                request.authorization != "Bearer $acceptedReplacement" ->
                    FakeIngestServer.Response(401, """{"error":"Unauthorized"}""")
                else -> FakeIngestServer.Response(200, """{"status":"ready"}""")
            }
        }

        settings.token = wrongReplacement
        assertTrue(settings.tokenChangedAfterFailure)
        assertEquals(Result.failure(), syncWorker().doWork())
        assertEquals("Bearer $wrongReplacement", server.requests.single().authorization)
        assertTrue(ErrorText.tokenRejected(settings.lastStatus))
        assertTrue(settings.lastSyncFailed)
        assertFalse(settings.tokenChangedAfterFailure)
        assertEquals(lastSuccess, settings.lastSuccessfulSyncMs)
        assertEquals(cursor, settings.changesToken)

        settings.token = acceptedReplacement
        assertEquals(Result.success(), syncWorker().doWork())
        assertEquals(listOf("Bearer $wrongReplacement", "Bearer $acceptedReplacement"), server.requests.map { it.authorization })
        assertFalse(settings.lastSyncFailed)
        assertFalse(settings.tokenChangedAfterFailure)
        assertFalse(ErrorText.tokenRejected(settings.lastStatus))
        assertTrue(requireNotNull(settings.lastSuccessfulSyncMs) > lastSuccess)
        assertTrue(settings.initialImportDone)
        assertEquals(cursor, settings.changesToken)

        assertEquals(Result.success(), syncWorker().doWork())
        assertEquals("a normal empty sync needs no request", 2, server.requests.size)
    }

    @Test
    fun aBackgroundVerificationOutageIsSavedUntilAnExplicitRetryVerifiesTheToken() = runBlocking {
        val cursor = seedEmptyAuthRecovery()
        answer(502, """{"error":"Synthetic outage"}""")

        assertEquals(Result.retry(), syncWorker().doWork())
        assertEquals(4, server.requests.size)
        assertVerificationRequests()
        assertPendingAuthFailure("HTTP 502", cursor)
        assertTrue(Robo.settings().lastStatus.contains("稍後自動重試"))

        finishEmptyAuthRecovery(cursor, failedRequests = 4)
    }

    @Test
    fun anInFlightVerificationCannotSettleANewerToken() = runBlocking {
        val cursor = seedEmptyAuthRecovery()
        val nextCursor = "synthetic-next-health-connect-cursor"
        val client = requireNotNull(HealthConnectAccess.testClient)
        HealthConnectAccess.testClient = object : HealthConnectClient by client {
            override suspend fun getChanges(changesToken: String) =
                ChangesResponse(emptyList(), nextCursor, hasMore = false, changesTokenExpired = false)
        }
        val settings = Robo.settings()
        val rejection = settings.lastStatus
        val newerToken = "another-synthetic-token-for-this-test-only"
        val replies = listOf(
            FakeIngestServer.Response(502, "{\"error\":\"Synthetic outage\"}"),
            FakeIngestServer.Response(200, "{\"status\":\"ready\"}"),
        )
        SyncEnvironment.testApiTiming = requireNotNull(SyncEnvironment.testApiTiming).copy(retryDelaysMs = emptyList())

        for (reply in replies) {
            settings.token = REPLACEMENT_TOKEN
            server.responder = {
                settings.saveConnection(server.endpoint, newerToken, settings.historyDays, resetDestination = false)
                reply
            }
            assertEquals(Result.retry(), syncWorker().doWork())
            assertEquals(rejection, settings.lastStatus)
            assertTrue(settings.hasUnresolvedCredentialRejection)
            assertTrue(settings.tokenChangedAfterFailure)
            assertEquals(PREVIOUS_SUCCESS.toEpochMilli(), settings.lastSuccessfulSyncMs)
            assertEquals(cursor, settings.changesToken)
        }
        assertVerificationRequests()

        answer(200, "{\"status\":\"ready\"}")
        assertEquals(Result.success(), syncWorker().doWork())
        assertEquals("Bearer $newerToken", server.requests.last().authorization)
        assertFalse(settings.hasUnresolvedCredentialRejection)
        assertFalse(settings.tokenChangedAfterFailure)
        assertEquals(nextCursor, settings.changesToken)
    }

    @Test
    fun replacingTheTokenDuringHistoryUploadKeepsTheLastSavedProgress() = runBlocking {
        val settings = Robo.settings()
        val cursor = HealthConnectReader(Robo.app).changesToken()
        val scan = HistoryScan(
            changesToken = cursor,
            startMs = PREVIOUS_SUCCESS.toEpochMilli(),
            endMs = FAILED_RETRY.toEpochMilli(),
            destination = server.endpoint,
        )
        settings.saveHistoryScan(scan)
        val sleepStatus = "$PREVIOUS_SUCCESS：睡眠同步完成 · 新增 1"
        settings.lastSleepStatus = sleepStatus
        val fullStatus = settings.lastStatus
        server.responder = {
            settings.saveConnection(server.endpoint, REPLACEMENT_TOKEN, 14, resetDestination = false)
            FakeIngestServer.Response(200, """{"ok":true,"reconciled":{}}""")
        }

        assertEquals(Result.retry(), syncWorker().doWork())
        assertEquals("Bearer ${Robo.HEALTH_TOKEN}", server.requests.single().authorization)
        assertEquals(scan, settings.historyScan)
        assertEquals(null, settings.changesToken)
        assertEquals(sleepStatus, settings.lastSleepStatus)
        assertEquals(fullStatus, settings.lastStatus)
        assertEquals("", settings.reconcileGapsText)

        answer(200, """{"ok":true,"reconciled":{}}""")
        assertEquals(Result.success(), syncWorker().doWork())
        assertTrue(server.requests.drop(1).all { it.authorization == "Bearer $REPLACEMENT_TOKEN" })
        assertEquals(null, settings.historyScan)
        assertTrue(settings.changesToken != null)
    }

    @Test
    fun aManualVerificationTimeoutIsSavedUntilAnExplicitRetryVerifiesTheToken() = runBlocking {
        val cursor = seedEmptyAuthRecovery()
        SyncEnvironment.testApiTiming = requireNotNull(SyncEnvironment.testApiTiming).copy(
            readTimeoutMs = 200,
            retryDelaysMs = emptyList(),
        )
        server.responder = { FakeIngestServer.Response(200, """{"status":"ready"}""", delayMs = 2_000) }

        runManualSync()
        assertEquals(SyncKind.FULL, SyncRunner.state.value.failed)
        assertEquals(1, server.requests.size)
        assertVerificationRequests()
        assertPendingAuthFailure("連線逾時", cursor)

        finishEmptyAuthRecovery(cursor, failedRequests = 1)
    }

    private suspend fun seedEmptyAuthRecovery(): String {
        val cursor = HealthConnectReader(Robo.app).changesToken()
        Robo.settings().apply {
            changesToken = cursor
            lastSuccessfulSyncMs = PREVIOUS_SUCCESS.toEpochMilli()
            lastStatus = "${PREVIOUS_SUCCESS.plusSeconds(3_600)}：同步失敗：伺服器拒絕了 token（HTTP 401）"
            lastSyncFailed = true
            notifyOnSyncFailure = true
            token = REPLACEMENT_TOKEN
        }
        SyncEnvironment.testClock = { FAILED_RETRY.toEpochMilli() }
        assertTrue(server.requests.isEmpty())
        return cursor
    }

    private suspend fun assertPendingAuthFailure(reason: String, cursor: String) {
        val settings = Robo.settings()
        val (time, message) = TimeText.splitStatus(settings.lastStatus)
        assertTrue(settings.lastStatus, message.contains(reason))
        assertEquals(FAILED_RETRY, time)
        assertTrue(settings.lastSyncFailed)
        assertTrue(settings.hasUnresolvedCredentialRejection)
        assertTrue(settings.tokenChangedAfterFailure)
        assertEquals(PREVIOUS_SUCCESS.toEpochMilli(), settings.lastSuccessfulSyncMs)
        assertTrue(settings.initialImportDone)
        assertEquals(cursor, settings.changesToken)
        assertTrue(settings.notifyOnSyncFailure)
        assertEquals(HealthConnectSync.readPermissions, permissions.getGrantedPermissions())
    }

    private fun assertVerificationRequests() {
        assertTrue(server.requests.all {
            it.method == "GET" && it.path == "/api/ingest/health-connect/status" &&
                it.authorization == "Bearer $REPLACEMENT_TOKEN" && it.body.isEmpty()
        })
    }

    private fun finishEmptyAuthRecovery(cursor: String, failedRequests: Int) {
        val recoveredAt = FAILED_RETRY.plusSeconds(3_600)
        SyncEnvironment.testClock = { recoveredAt.toEpochMilli() }
        // Restore the normal fixture timing before the manual retry.
        SyncEnvironment.testApiTiming = requireNotNull(SyncEnvironment.testApiTiming).copy(readTimeoutMs = 2_000)
        answer(200, """{"status":"ready"}""")
        runManualSync()

        assertEquals(failedRequests + 1, server.requests.size)
        assertVerificationRequests()
        val settings = Robo.settings()
        assertFalse(settings.lastSyncFailed)
        assertFalse(settings.hasUnresolvedCredentialRejection)
        assertFalse(settings.tokenChangedAfterFailure)
        assertEquals(recoveredAt.toEpochMilli(), settings.lastSuccessfulSyncMs)
        assertEquals(cursor, settings.changesToken)

        runManualSync()
        assertEquals("a normal empty sync needs no request", failedRequests + 1, server.requests.size)
    }

    private fun runManualSync() {
        assertTrue(SyncRunner.start(Robo.app, SyncKind.FULL))
        Robo.waitFor { !SyncRunner.state.value.busy }
    }

    @Test
    fun badRequestsForbiddenAndUnconfiguredServersAreNotRetried() = runBlocking {
        for ((status, body) in listOf(
            400 to """{"error":"Invalid batch"}""",
            403 to """{"error":"Forbidden"}""",
            503 to """{"error":"Health Connect ingestion is not configured","retryable":false}""",
        )) {
            server.requests.clear()
            // A Retry-After on any of them changes nothing.
            answer(status, body, retryAfter = "5")
            assertEquals("HTTP $status", Result.failure(), syncWorker().doWork())
            // No batch is sent twice. (A 400 on a reconcile window marks that window unverified and
            // the sync goes on to the next batch: HealthSyncEngine's own handling.)
            assertTrue("HTTP $status", server.requests.isNotEmpty())
            assertEquals("HTTP $status", server.requests.size, server.requests.map { it.body }.toSet().size)
            assertTrue("HTTP $status: ${Robo.settings().lastStatus}", Robo.settings().lastStatus.contains("需要處理"))
        }
        assertTrue(sleeps.isEmpty())
        assertTrue(followUps().isEmpty())
    }

    @Test
    fun aRefusedEndpointOrMissingPermissionsNeedTheUserAndSendNothing() = runBlocking {
        // Plain HTTP to a host the endpoint policy does not allow.
        Robo.settings().endpoint = "http://infovore.example"
        assertEquals(Result.failure(), syncWorker().doWork())
        assertTrue(Robo.settings().lastStatus, Robo.settings().lastStatus.contains("需要處理：自訂 endpoint 必須使用 HTTPS"))

        Robo.settings().endpoint = server.endpoint
        HealthConnectAccess.testClient = FakeHealthConnectClient(permissionController = FakePermissionController(grantAll = false))
        assertEquals(Result.failure(), syncWorker().doWork())
        assertTrue(Robo.settings().lastStatus, Robo.settings().lastStatus.contains("需要處理：請先授權 Health Connect"))
        assertTrue(server.requests.isEmpty())
        assertEquals(2, Robo.settings().backgroundFailures)
    }

    // ---- Transient errors: WorkManager's backoff, or the server's Retry-After ----

    @Test
    fun aRetryable503WithoutAHintRetriesWithBackoffAndCountsOnlyTheLastAttempt() = runBlocking {
        answer(503, busy)
        assertEquals(Result.retry(), syncWorker(attempt = 0).doWork())
        assertEquals("the client tried four times", 4, server.requests.size)
        assertEquals(listOf(1L, 2L, 4L), sleeps)
        assertTrue(Robo.settings().lastStatus, Robo.settings().lastStatus.contains("稍後自動重試"))
        assertEquals(0, Robo.settings().backgroundFailures)

        assertEquals(Result.failure(), syncWorker(attempt = SyncFailureAlerts.MAX_RETRIES).doWork())
        assertEquals(1, Robo.settings().backgroundFailures)
        assertTrue(followUps().isEmpty())
    }

    @Test
    fun replacingTheTokenDuringHealthUploadBackoffStopsTheOldPost() = runBlocking {
        val settings = Robo.settings()
        val status = settings.lastStatus
        SyncEnvironment.testApiTiming = requireNotNull(SyncEnvironment.testApiTiming).copy(sleep = {
            sleeps += it
            settings.token = REPLACEMENT_TOKEN
        })
        answer(503, busy, retryAfter = "2")

        assertEquals(Result.retry(), syncWorker().doWork())
        assertEquals(listOf(2_000L), sleeps)
        val interrupted = server.requests.single()
        assertEquals("POST", interrupted.method)
        assertEquals("Bearer ${Robo.HEALTH_TOKEN}", interrupted.authorization)
        assertEquals(status, settings.lastStatus)

        answer(200, """{"ok":true,"reconciled":{}}""")
        assertEquals(Result.success(), syncWorker().doWork())
        assertTrue(server.requests.size > 1)
        assertTrue(server.requests.drop(1).all { it.authorization == "Bearer $REPLACEMENT_TOKEN" })
    }

    @Test
    fun replacingTheTokenDuringVerificationBackoffStopsTheOldGet() = runBlocking {
        seedEmptyAuthRecovery()
        val settings = Robo.settings()
        val latest = "synthetic-newest-verification-token-0123456789"
        SyncEnvironment.testApiTiming = requireNotNull(SyncEnvironment.testApiTiming).copy(sleep = {
            sleeps += it
            settings.token = latest
        })
        answer(502, busy)

        assertEquals(Result.retry(), syncWorker().doWork())
        assertEquals(listOf(1L), sleeps)
        assertEquals(1, server.requests.size)
        assertVerificationRequests()
        assertTrue(settings.hasUnresolvedCredentialRejection)

        answer(200, """{"status":"ready"}""")
        assertEquals(Result.success(), syncWorker().doWork())
        assertEquals("Bearer $latest", server.requests.last().authorization)
        assertFalse(settings.hasUnresolvedCredentialRejection)
    }

    @Test
    fun aShortRetryAfterIsWaitedOutInsideTheRun() = runBlocking {
        var first = true
        server.responder = {
            if (first) {
                first = false
                FakeIngestServer.Response(429, """{"error":"slow down"}""", headers = mapOf("Retry-After" to "10"))
            } else {
                FakeIngestServer.Response(201, """{"ok":true,"inserted":1,"updated":0,"deleted":0}""")
            }
        }
        assertEquals(Result.success(), syncWorker().doWork())
        assertEquals("waited the server's 10 s, not the 1 ms backoff", 10_000L, sleeps.first())
        assertFalse(Robo.settings().lastSyncFailed)
    }

    @Test
    fun aRetryAfterWithinWorkManagersBackoffIsLeftToIt() = runBlocking {
        // 20 s per attempt inside the client (under its 30 s cap); WorkManager's next backoff is 30 s.
        answer(503, busy, retryAfter = "20")
        assertEquals(Result.retry(), syncWorker().doWork())
        assertEquals(listOf(20_000L, 20_000L, 20_000L), sleeps)
        assertTrue(followUps().isEmpty())
    }

    @Test
    fun aLongRetryAfterSchedulesTheNextAttemptForWhenTheServerAsked() = runBlocking {
        answer(503, busy, retryAfter = "900")
        assertEquals(Result.failure(), syncWorker().doWork())
        assertEquals("no attempt inside the run after the hint", 1, server.requests.size)
        assertTrue(sleeps.isEmpty())
        val next = followUps().single()
        assertEquals(WorkInfo.State.ENQUEUED, next.state)
        assertEquals(900_000L, next.initialDelayMillis)
        assertEquals(androidx.work.NetworkType.CONNECTED, next.constraints.requiredNetworkType)
        val status = Robo.settings().lastStatus
        assertTrue(status, status.contains("背景同步延後：伺服器暫時無法處理（HTTP 503），要求約 15 分鐘後再試。"))
        assertTrue(status, status.contains("約 15 分鐘後自動重試"))
        // Not given up: nothing counted yet.
        assertEquals(0, Robo.settings().backgroundFailures)
    }

    @Test
    fun anHttpDateRetryAfterIsHonouredAndCappedAtOnePeriod() = runBlocking {
        val inTwoHours = DateTimeFormatter.RFC_1123_DATE_TIME.format(ZonedDateTime.now(ZoneOffset.UTC).plusHours(2))
        answer(503, busy, retryAfter = inTwoHours)
        assertEquals(Result.failure(), syncWorker().doWork())
        val delay = followUps().single().initialDelayMillis
        assertTrue("$delay", delay in 7_190_000L..7_200_000L)

        answer(503, busy, retryAfter = "86400")
        assertEquals(Result.failure(), syncWorker().doWork())
        assertEquals("a newer follow-up replaces the waiting one", BackgroundRetry.MAX_WAIT_MS, followUps().single { it.state == WorkInfo.State.ENQUEUED }.initialDelayMillis)
    }

    @Test
    fun theFollowUpRetriesWithinBackoffButNeverChainsAnotherWait() = runBlocking {
        // The follow-up is this period's second attempt; a short hint goes to WorkManager's backoff.
        answer(503, busy, retryAfter = "20")
        assertEquals(Result.retry(), syncWorker(followUpOf = 1).doWork())
        assertEquals(0, Robo.settings().backgroundFailures)

        // A long hint again: it gives up until the next period, counted, and schedules nothing.
        answer(503, busy, retryAfter = "900")
        assertEquals(Result.failure(), syncWorker(followUpOf = 1).doWork())
        assertTrue(followUps().isEmpty())
        assertEquals(1, Robo.settings().backgroundFailures)

        // Its attempts count on from the periodic run's: the last one gives up.
        answer(503, busy)
        assertEquals(Result.failure(), syncWorker(attempt = SyncFailureAlerts.MAX_RETRIES - 1, followUpOf = 1).doWork())
        assertEquals(2, Robo.settings().backgroundFailures)
    }

    @Test
    fun aSuccessfulPeriodicSyncCancelsAWaitingFollowUp() = runBlocking {
        answer(503, busy, retryAfter = "900")
        syncWorker().doWork()
        assertEquals(WorkInfo.State.ENQUEUED, followUps().single().state)
        answer(201, """{"ok":true,"inserted":1,"updated":0,"deleted":0}""")
        assertEquals(Result.success(), syncWorker().doWork())
        assertEquals(WorkInfo.State.CANCELLED, followUps().single().state)
    }

    private companion object {
        val PREVIOUS_SUCCESS = Instant.parse("2026-01-01T00:00:00Z")
        val FAILED_RETRY = Instant.parse("2026-01-01T03:00:00Z")
        const val REPLACEMENT_TOKEN = "synthetic-accepted-replacement-token-0123456789"
    }
}

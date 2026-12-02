package tw.skyhong.infovore.health

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import tw.skyhong.infovore.health.DestinationChange.Action

class DestinationChangeTest {
    private val saved = "https://infovore.skyhong.tw"

    @Test
    fun sameDestinationWrittenDifferentlyKeepsTheCursor() {
        for (same in listOf(
            "https://infovore.skyhong.tw/",
            "  https://infovore.skyhong.tw//  ",
            "HTTPS://Infovore.SkyHong.tw",
            "https://infovore.skyhong.tw:443",
        )) {
            assertFalse(same, DestinationChange.isNewDestination(saved, same))
            assertEquals(same, Action.KEEP, DestinationChange.decide(saved, same, hasSyncProgress = true))
        }
    }

    @Test
    fun aDifferentHostPortSchemeOrPathIsANewDestination() {
        for (other in listOf(
            "https://other.example.com",
            "https://infovore.skyhong.tw:8443",
            "http://infovore.skyhong.tw",
            "https://infovore.skyhong.tw/ingest",
        )) {
            assertTrue(other, DestinationChange.isNewDestination(saved, other))
        }
        assertFalse(DestinationChange.isNewDestination("https://h.example/Path", "https://h.example/Path/"))
        assertTrue(DestinationChange.isNewDestination("https://h.example/Path", "https://h.example/path"))
    }

    @Test
    fun aNewDestinationAfterASyncAsksFirst() {
        assertEquals(Action.CONFIRM_RESET, DestinationChange.decide(saved, "https://new.example", hasSyncProgress = true))
        assertEquals(Action.RESET, DestinationChange.decide(saved, "https://new.example", hasSyncProgress = false))
    }

    @Test
    fun theFieldNoteAppearsOnlyWhenTheResetNeedsConfirmation() {
        assertNotNull(DestinationChange.fieldNote(saved, "https://new.example", hasSyncProgress = true))
        assertNull(DestinationChange.fieldNote(saved, "https://new.example", hasSyncProgress = false))
        assertNull(DestinationChange.fieldNote(saved, "$saved/", hasSyncProgress = true))
    }

    @Test
    fun reimportDaysFollowTheHistoryPermissionCap() {
        assertEquals(7, DestinationChange.reimportDays(7, historyPermissionGranted = false))
        assertEquals(30, DestinationChange.reimportDays(365, historyPermissionGranted = false))
        assertEquals(365, DestinationChange.reimportDays(365, historyPermissionGranted = true))
        assertTrue(DestinationChange.resetStatus(30).contains("最近 30 天"))
    }

    @Test
    fun unparseableValuesFallBackToTrimmedText() {
        assertEquals("not a url", DestinationChange.normalize(" not a url/ "))
    }

    @Test
    fun withoutAHealthSyncANewDestinationResetsQuietly() {
        val new = "https://new.example"
        assertEquals(Action.RESET, DestinationChange.decide(saved, new, DestinationChange.Ties(hasSyncProgress = false)))
        assertEquals(Action.CONFIRM_RESET, DestinationChange.decide(saved, new, DestinationChange.Ties(hasSyncProgress = true)))
        assertEquals(Action.KEEP, DestinationChange.decide(saved, "$saved/", DestinationChange.Ties(true)))
        assertNull(DestinationChange.fieldNote(saved, new, DestinationChange.Ties(false)))
        assertNotNull(DestinationChange.fieldNote(saved, new, DestinationChange.Ties(true)))
    }

    @Test
    fun recordingWithoutQueuedFixesStillRequiresConfirmationForANewEndpoint() {
        val ties = DestinationChange.Ties(hasSyncProgress = false, isRecordingLocation = true)
        assertEquals(Action.KEEP, DestinationChange.decide(saved, "$saved/", ties))
        assertEquals(Action.CONFIRM_RESET, DestinationChange.decide(saved, "https://other.example", ties))
        val message = DestinationChange.confirmMessage("other.example", ties, reimportDays = null)
        assertTrue(message.contains("接下來記錄的定位點會上傳到新伺服器"))
        assertFalse(message.contains("歷史資料"))
    }

    @Test
    fun theConfirmationNamesTheReimport() {
        val message = DestinationChange.confirmMessage("new.example", DestinationChange.Ties(true), reimportDays = 30)
        assertTrue(message.contains("new.example"))
        assertTrue(message.contains("最近 30 天"))
        assertFalse(message.contains("DAYFLOW_PHONE_TOKEN"))
    }
}

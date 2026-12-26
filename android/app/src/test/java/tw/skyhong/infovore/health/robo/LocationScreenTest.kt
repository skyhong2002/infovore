package tw.skyhong.infovore.health.robo

import android.Manifest
import android.content.Intent
import androidx.appcompat.widget.SwitchCompat
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import tw.skyhong.infovore.health.MainActivity
import tw.skyhong.infovore.health.location.LocationBootReceiver
import tw.skyhong.infovore.health.location.LocationFix
import tw.skyhong.infovore.health.location.LocationSettings
import tw.skyhong.infovore.health.location.LocationTracking
import tw.skyhong.infovore.health.location.LocationTrackingService

/** The "位置紀錄" section on the real settings screen, and the recorder's start-up paths. */
@RunWith(RobolectricTestRunner::class)
class LocationScreenTest {
    private fun launch(intent: Intent? = null): MainActivity {
        val controller = if (intent == null) Robolectric.buildActivity(MainActivity::class.java)
            else Robolectric.buildActivity(MainActivity::class.java, intent)
        return controller.setup().get().also { Robo.idle() }
    }

    private fun trackSwitch(activity: MainActivity): SwitchCompat =
        Robo.descendants(activity.window.decorView).filterIsInstance<SwitchCompat>().first { Robo.asRead(it.text.toString()) == "持續記錄位置" }

    @Test
    fun turningRecordingOnWithPermissionStartsTheForegroundService() {
        shadowOf(Robo.app).grantPermissions(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        val activity = launch(Intent(Robo.app, MainActivity::class.java).putExtra(MainActivity.EXTRA_OPEN_LOCATION, true))
        val root = activity.window.decorView
        Robo.textView(root, "未開啟。")

        trackSwitch(activity).performClick()
        Robo.idle()

        assertTrue(LocationSettings(Robo.app).trackingEnabled)
        assertEquals(LocationTrackingService::class.java.name, shadowOf(Robo.app).nextStartedService.component?.className)
        Robo.textView(root, "記錄中 · 重開機後需手動恢復")
        // Without "一律允許" the screen offers it, for restarts after a reboot.
        Robo.button(root, "允許背景位置")

        trackSwitch(activity).performClick()
        Robo.idle()
        assertFalse(LocationSettings(Robo.app).trackingEnabled)
    }

    @Test
    fun withoutPermissionTheSwitchAsksInsteadOfRecording() {
        val activity = launch()
        trackSwitch(activity).performClick()
        Robo.idle()
        val request = shadowOf(activity).lastRequestedPermission
        assertTrue(request.requestedPermissions.contains(Manifest.permission.ACCESS_FINE_LOCATION))
        assertFalse(LocationSettings(Robo.app).trackingEnabled)
        assertNull(shadowOf(Robo.app).nextStartedService)
    }

    @Test
    fun revokedPermissionLinksToAppSettingsAndDoesNotStartTheService() {
        LocationSettings(Robo.app).trackingEnabled = true
        val activity = launch(Intent(Robo.app, MainActivity::class.java).putExtra(MainActivity.EXTRA_OPEN_LOCATION, true))
        val root = activity.window.decorView
        Robo.textView(root, "已暫停 · 需要位置權限")
        assertTrue(trackSwitch(activity).isChecked)
        assertEquals("已暫停 · 需要位置權限", androidx.core.view.ViewCompat.getStateDescription(trackSwitch(activity)))
        assertFalse(Robo.hasVisibleText(root, "允許背景位置"))
        Robo.button(root, "開啟應用程式權限設定").performClick()
        val intent = shadowOf(activity).nextStartedActivity
        assertEquals(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, intent.action)
        assertEquals("package:${activity.packageName}", intent.dataString)
        assertNull(shadowOf(Robo.app).nextStartedService)
    }

    @Test
    fun recordingCanBeSwitchedOffAfterThePermissionWasRevoked() {
        LocationSettings(Robo.app).trackingEnabled = true
        val activity = launch(Intent(Robo.app, MainActivity::class.java).putExtra(MainActivity.EXTRA_OPEN_LOCATION, true))
        val root = activity.window.decorView
        trackSwitch(activity).performClick()
        Robo.idle()
        // Off at once, without asking for the permission first.
        assertFalse(LocationSettings(Robo.app).trackingEnabled)
        assertNull(shadowOf(activity).lastRequestedPermission)
        assertFalse(trackSwitch(activity).isChecked)
        assertFalse(Robo.hasVisibleText(root, "已暫停"))
        assertFalse(Robo.hasVisibleText(root, "開啟應用程式權限設定"))
        assertTrue(Robo.hasVisibleText(root, "未開啟"))
        // Granting it later does not bring recording back.
        shadowOf(Robo.app).grantPermissions(Manifest.permission.ACCESS_FINE_LOCATION)
        LocationTracking.resumeIfEnabled(Robo.app)
        assertNull(shadowOf(Robo.app).nextStartedService)
    }

    @Test
    fun aPausedRecorderOffersResumeBeforeOptionalBackgroundAccess() {
        shadowOf(Robo.app).grantPermissions(Manifest.permission.ACCESS_FINE_LOCATION)
        LocationSettings(Robo.app).apply {
            trackingEnabled = true
            serviceProblem = "定位已暫停"
            lastFix = LocationFix(System.currentTimeMillis() - 25 * 60_000L, 25.033, 121.5654)
        }
        val activity = launch(Intent(Robo.app, MainActivity::class.java).putExtra(MainActivity.EXTRA_OPEN_LOCATION, true))
        val root = activity.window.decorView
        assertTrue(trackSwitch(activity).isChecked)
        assertTrue(Robo.hasVisibleText(root, "暫停前最後定位 25 分鐘前"))
        assertFalse(Robo.hasVisibleText(root, "允許背景位置"))
        assertEquals(LocationTrackingService::class.java.name, shadowOf(Robo.app).nextStartedService.component?.className)
        Robo.button(root, "繼續記錄位置").performClick()
        assertEquals(LocationTrackingService::class.java.name, shadowOf(Robo.app).nextStartedService.component?.className)
    }

    @Test
    fun withThePhonesLocationOffTheRemedyIsTheSystemSetting() {
        shadowOf(Robo.app).grantPermissions(Manifest.permission.ACCESS_FINE_LOCATION)
        LocationSettings(Robo.app).trackingEnabled = true
        val manager = Robo.app.getSystemService(android.location.LocationManager::class.java)
        shadowOf(manager).setLocationEnabled(false)
        val activity = launch(Intent(Robo.app, MainActivity::class.java).putExtra(MainActivity.EXTRA_OPEN_LOCATION, true))
        val root = activity.window.decorView
        assertTrue(Robo.hasVisibleText(root, "手機定位已關閉"))
        assertFalse(Robo.hasVisibleText(root, "繼續記錄位置"))
        Robo.button(root, "開啟手機定位設定").performClick()
        assertEquals(android.provider.Settings.ACTION_LOCATION_SOURCE_SETTINGS, shadowOf(activity).nextStartedActivity.action)
    }

    @Test
    fun aRebootResumesRecordingOnlyWithBackgroundLocation() {
        LocationSettings(Robo.app).trackingEnabled = true
        shadowOf(Robo.app).grantPermissions(Manifest.permission.ACCESS_FINE_LOCATION)
        LocationBootReceiver().onReceive(Robo.app, Intent(Intent.ACTION_BOOT_COMPLETED))
        assertNull(shadowOf(Robo.app).nextStartedService)
        assertTrue(LocationSettings(Robo.app).serviceProblem!!.contains("重新啟動"))

        shadowOf(Robo.app).grantPermissions(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
        LocationBootReceiver().onReceive(Robo.app, Intent(Intent.ACTION_BOOT_COMPLETED))
        assertEquals(LocationTrackingService::class.java.name, shadowOf(Robo.app).nextStartedService.component?.className)
    }
}

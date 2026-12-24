package tw.skyhong.infovore.health.robo

import android.content.Intent
import android.content.res.Configuration
import android.view.View
import android.widget.Button
import android.widget.CompoundButton
import android.widget.EditText
import androidx.appcompat.app.AlertDialog
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog
import tw.skyhong.infovore.health.GapRefusal
import tw.skyhong.infovore.health.MainActivity
import tw.skyhong.infovore.health.R
import tw.skyhong.infovore.health.ReconcileGap
import tw.skyhong.infovore.health.ReconcileGaps
import tw.skyhong.infovore.health.robo.Robo.descendants
import tw.skyhong.infovore.health.robo.Robo.hasVisibleText
import tw.skyhong.infovore.health.robo.Robo.textView

/**
 * The real MainActivity on Robolectric: what each section shows, TalkBack semantics, touch
 * targets, validation, the unsaved-changes dialog, and that it still renders with large text and
 * in dark mode. A phone-sized screen (411×891 dp, xxhdpi).
 */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp-xxhdpi")
class MainActivityUiTest {
    private fun launch(intent: Intent? = null): ActivityController<MainActivity> {
        val controller = if (intent == null) Robolectric.buildActivity(MainActivity::class.java) else Robolectric.buildActivity(MainActivity::class.java, intent)
        controller.setup()
        Robo.waitFor { true }
        return controller
    }

    private val MainActivity.root: View get() = window.decorView

    private fun sectionHeader(activity: MainActivity, title: String): View = Robo.sectionHeader(activity.root, title)

    @Test
    fun firstRunShowsEverySectionWithHeadingsAndState() {
        val activity = launch().get()
        val root = activity.root
        // First-run steps, then the two sections and the privacy footer.
        assertTrue(hasVisibleText(root, activity.getString(R.string.setup_title)))
        assertTrue(ViewCompat.isAccessibilityHeading(textView(root, activity.getString(R.string.setup_title))))
        assertTrue(hasVisibleText(root, "Infovore"))
        assertTrue(hasVisibleText(root, activity.getString(R.string.footer_privacy)))

        // Nothing saved yet: the connection section starts open, health waits for it.
        val connection = sectionHeader(activity, activity.getString(R.string.section_connection))
        val health = sectionHeader(activity, activity.getString(R.string.section_health))
        for (header in listOf(connection, health)) {
            assertTrue("section header is a heading", ViewCompat.isAccessibilityHeading(header))
            assertTrue(header.isClickable)
        }
        assertEquals(activity.getString(R.string.state_expanded), ViewCompat.getStateDescription(connection))
        assertTrue(hasVisibleText(root, activity.getString(R.string.label_endpoint)))
        // The retired phone screen recorder has no section any more.
        assertFalse(hasVisibleText(root, "手機畫面記錄"))

        assertEquals(activity.getString(R.string.state_collapsed), ViewCompat.getStateDescription(health))
        assertTrue(hasVisibleText(root, activity.getString(R.string.health_summary_needs_connection)))

        // Opening a section by tapping its header updates its state.
        health.performClick()
        Robo.idle()
        assertEquals(activity.getString(R.string.state_expanded), ViewCompat.getStateDescription(health))
        // Nothing saved: no sync can start yet.
        assertFalse(Robo.button(root, activity.getString(R.string.action_sync_all)).isEnabled)
        assertTrue(health.contentDescription.toString().startsWith(activity.getString(R.string.section_health)))
    }

    @Test
    fun firstSaveClosesTheFormAndShowsTheNextPermissionStep() {
        val activity = launch().get()
        activity.findViewById<EditText>(R.id.endpoint_input).setText("https://example.com")
        activity.findViewById<EditText>(R.id.token_input).setText(Robo.HEALTH_TOKEN)
        Robo.button(activity.root, activity.getString(R.string.action_save_connection)).performClick()
        Robo.idle()
        val header = sectionHeader(activity, activity.getString(R.string.section_connection))
        assertEquals(activity.getString(R.string.state_collapsed), ViewCompat.getStateDescription(header))
        assertTrue(Robo.button(activity.root, "授權 Health Connect").isEnabled)
        assertEquals("https://example.com", Robo.settings().endpoint)
    }

    @Test
    fun recentTokenFailureShowsTheCauseAndOpensConnectionSettings() {
        val settings = Robo.settings()
        Robo.saveConnection(settings)
        Robo.grantHealthConnect()
        settings.lastSuccessfulSyncMs = System.currentTimeMillis() - 3_600_000
        settings.lastStatus = "${java.time.Instant.now()}：同步失敗：伺服器拒絕了 token（HTTP 401）"
        settings.lastSyncFailed = true
        val activity = launch().get()
        assertTrue(hasVisibleText(activity.root, "伺服器拒絕了 token"))
        Robo.button(activity.root, activity.getString(R.string.action_open_connection)).performClick()
        Robo.idle()
        val header = sectionHeader(activity, activity.getString(R.string.section_connection))
        assertEquals(activity.getString(R.string.state_expanded), ViewCompat.getStateDescription(header))
    }

    @Test
    fun everyVisibleControlIsAtLeast48dp() {
        val activity = launch().get()
        assertTouchTargets(activity)
    }

    private fun assertTouchTargets(activity: MainActivity) {
        // Every section open, so every control is measured.
        for (title in listOf(R.string.section_connection, R.string.section_health, R.string.section_location)) {
            val header = sectionHeader(activity, activity.getString(title))
            if (ViewCompat.getStateDescription(header) == activity.getString(R.string.state_collapsed)) header.performClick()
        }
        Robo.idle()
        val min = Robo.dp(activity, 48)
        val controls = descendants(activity.root).filter {
            // Selectable status text is focusable for copying, not a control.
            val selectableText = it is android.widget.TextView && it !is EditText && it.isTextSelectable
            it.isShown && (it is Button || it is CompoundButton || it is EditText || (it.isClickable && it.isFocusable && !selectableText))
        }
        assertTrue("found the controls", controls.size >= 10)
        for (view in controls) {
            val label = (view as? android.widget.TextView)?.text ?: view.contentDescription
            assertTrue("\"$label\" is ${view.height}px tall, below 48dp ($min px)", view.height >= min)
            if (view is Button) assertTrue("\"$label\" is ${view.width}px wide", view.width >= min)
        }
    }

    @Test
    @Config(qualifiers = "w360dp-h740dp-night-xhdpi", fontScale = 1.3f)
    fun largeTextAndDarkModeStillRenderEverySection() {
        val activity = launch().get()
        val night = activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        assertEquals(Configuration.UI_MODE_NIGHT_YES, night)
        assertEquals(1.3f, activity.resources.configuration.fontScale, 0.001f)
        // The dark palette is in use (values-night).
        val background = ContextCompat.getColor(activity, R.color.screen_background)
        val red = background shr 16 and 0xff
        assertTrue("dark background, red channel $red", red < 0x40)
        // Body text scales with the user's font size (Android 14 scales large text non-linearly):
        // 16sp at xhdpi (2.0) is 32px unscaled.
        val footer = textView(activity.root, activity.getString(R.string.footer_privacy))
        assertTrue("14sp caption text is ${footer.textSize}px", footer.textSize > 14f * 2f * 1.2f)
        assertTouchTargets(activity)
        assertTrue(hasVisibleText(activity.root, activity.getString(R.string.footer_privacy)))
    }

    @Test
    fun invalidEndpointAndTokenShowFieldErrors() {
        val activity = launch().get()
        val endpoint = activity.findViewById<EditText>(R.id.endpoint_input)
        val token = activity.findViewById<EditText>(R.id.token_input)
        endpoint.setText("ftp://infovore.example")
        token.setText("too-short")
        Robo.button(activity.root, activity.getString(R.string.action_save_connection)).performClick()
        Robo.idle()
        assertTrue(hasVisibleText(activity.root, "網址需以 https:// 開頭"))
        assertTrue(hasVisibleText(activity.root, activity.getString(R.string.connection_summary_invalid, 2)))
        // TalkBack hears the field as invalid, with the message as its error.
        val info = AccessibilityNodeInfoCompat.wrap(endpoint.createAccessibilityNodeInfo())
        assertTrue(info.isContentInvalid)
        assertEquals("網址需以 https:// 開頭", info.error.toString())
        val tokenInfo = AccessibilityNodeInfoCompat.wrap(token.createAccessibilityNodeInfo())
        assertTrue(tokenInfo.isContentInvalid)
        assertTrue(endpoint.hasFocus())
        // Nothing invalid was saved.
        assertEquals(tw.skyhong.infovore.health.SecureSettings.DEFAULT_ENDPOINT, Robo.settings().endpoint)
        assertEquals("", Robo.settings().token)
    }

    @Test
    fun backWithUnsavedChangesAsksFirst() {
        val controller = launch()
        val activity = controller.get()
        activity.findViewById<EditText>(R.id.endpoint_input).setText("https://other.example")
        Robo.idle()
        activity.onBackPressedDispatcher.onBackPressed()
        Robo.idle()
        val dialog = ShadowDialog.getLatestDialog() as AlertDialog
        assertTrue(dialog.isShowing)
        assertFalse(activity.isFinishing)
        assertEquals(activity.getString(R.string.unsaved_keep_editing), dialog.getButton(AlertDialog.BUTTON_NEUTRAL).text)
        // "繼續編輯" keeps the screen and the edit.
        dialog.getButton(AlertDialog.BUTTON_NEUTRAL).performClick()
        Robo.idle()
        assertFalse(activity.isFinishing)
        assertEquals("https://other.example", activity.findViewById<EditText>(R.id.endpoint_input).text.toString())
        // "捨棄" leaves without saving.
        activity.onBackPressedDispatcher.onBackPressed()
        Robo.idle()
        (ShadowDialog.getLatestDialog() as AlertDialog).getButton(AlertDialog.BUTTON_NEGATIVE).performClick()
        Robo.idle()
        assertTrue(activity.isFinishing)
        assertEquals(tw.skyhong.infovore.health.SecureSettings.DEFAULT_ENDPOINT, Robo.settings().endpoint)
    }

    @Test
    fun backWithoutChangesLeavesAtOnce() {
        val activity = launch().get()
        activity.onBackPressedDispatcher.onBackPressed()
        Robo.idle()
        assertTrue(activity.isFinishing)
    }

    @Test
    fun aDayWithoutSyncShowsTheStaleWarningWithItsActions() {
        Robo.saveConnection()
        Robo.settings().lastSuccessfulSyncMs = System.currentTimeMillis() - 30 * 3_600_000L
        Robo.grantHealthConnect()
        val activity = launch().get()
        val root = activity.root
        val warning = textView(root, "已超過 24 小時沒有成功同步")
        assertEquals(View.VISIBLE, warning.visibility)
        assertEquals(View.ACCESSIBILITY_LIVE_REGION_POLITE, warning.accessibilityLiveRegion)
        assertTrue(Robo.button(root, "立即同步").isEnabled)
        // Notifications are off: offered, only on tap.
        assertTrue(Robo.button(root, "開啟失敗通知").isShown)
        val health = sectionHeader(activity, activity.getString(R.string.section_health))
        assertTrue(health.contentDescription.toString().contains("超過 24 小時未同步"))
    }

    @Test
    fun aRecentSyncShowsNoStaleWarning() {
        Robo.saveConnection()
        Robo.settings().lastSuccessfulSyncMs = System.currentTimeMillis() - 3_600_000L
        Robo.grantHealthConnect()
        val activity = launch().get()
        assertFalse(hasVisibleText(activity.root, "已超過 24 小時沒有成功同步"))
        // Ready: the first-run steps are done and syncing is allowed.
        assertTrue(Robo.button(activity.root, activity.getString(R.string.action_sync_all)).isEnabled)
    }

    @Test
    fun anUnverifiedWindowShowsTheReconcileReminder() {
        Robo.saveConnection()
        Robo.grantHealthConnect()
        val now = System.currentTimeMillis()
        Robo.settings().reconcileGapsText = ReconcileGaps.encode(
            listOf(ReconcileGap("steps", now - 7 * 86_400_000L, now - 86_400_000L, "interrupted", now - 3_600_000L)),
        )
        val activity = launch().get()
        val reverify = Robo.button(activity.root, activity.getString(R.string.action_reverify))
        assertTrue(reverify.isEnabled)
        assertTrue(hasVisibleText(activity.root, "步數"))
        val health = sectionHeader(activity, activity.getString(R.string.section_health))
        assertTrue(health.contentDescription.toString().contains(activity.getString(R.string.health_summary_unverified)))
    }

    @Test
    fun tooManyRecordsToDeleteOfferOnlyTheDetails() {
        Robo.saveConnection()
        Robo.grantHealthConnect()
        val now = System.currentTimeMillis()
        val (start, end) = now - 7 * 86_400_000L to now - 86_400_000L
        val refusal = GapRefusal(start, end, 2_001, 3_000, 999, confirmToken = "a".repeat(64), idsDigest = "b".repeat(64))
        Robo.settings().reconcileGapsText = ReconcileGaps.encode(listOf(ReconcileGap("steps", start, end, "refused", end, refusal)))
        val activity = launch().get()
        Robo.button(activity.root, "查看詳情").performClick()
        Robo.idle()
        assertFalse(hasVisibleText(activity.root, "檢視並確認刪除"))
    }

    @Test
    fun theLauncherOpensTheSettingsScreenWithOnlyConnectionHealthAndLocation() {
        val launch = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(Robo.app.packageName)
        val launchers = Robo.app.packageManager.queryIntentActivities(launch, 0)
        assertEquals(listOf(MainActivity::class.java.name), launchers.map { it.activityInfo.name })
        val activity = launch().get()
        for (section in listOf(R.string.section_connection, R.string.section_health, R.string.section_location)) {
            assertTrue(hasVisibleText(activity.root, activity.getString(section)))
        }
        // The Dayflow overview and content browsing are gone.
        for (gone in listOf("活動總覽", "瀏覽", "回到 Infovore")) assertFalse(gone, hasVisibleText(activity.root, gone))
    }
}

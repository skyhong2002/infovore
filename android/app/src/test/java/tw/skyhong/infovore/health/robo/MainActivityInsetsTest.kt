package tw.skyhong.infovore.health.robo

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Insets
import android.graphics.Paint
import android.view.View
import android.view.WindowInsets
import android.widget.EditText
import android.widget.ScrollView
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import tw.skyhong.infovore.health.MainActivity
import tw.skyhong.infovore.health.R
import java.io.File

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "zh-rTW-w411dp-h891dp-xxhdpi")
class MainActivityInsetsTest {
    @Test
    fun barsAndCutoutBoundTheViewportOnce() {
        val screen = Screen()
        screen.applyInsets()

        screen.assertViewport()
        assertFalse(screen.endpoint.hasFocus())
        assertEquals(0, screen.scroll.scrollY)
    }

    @Test
    fun imeChangesRevealTheFocusedEditorAndRestoreTheNavigationInset() {
        val screen = Screen()
        screen.applyInsets()
        assertTrue(screen.endpoint.requestFocus())
        screen.scroll.scrollTo(0, 0)
        assertTrue(screen.endpointBottom > screen.height - screen.keyboard)

        screen.applyInsets(ime = screen.keyboard)
        screen.assertViewport(ime = screen.keyboard)
        screen.assertEndpointVisible()

        val tallerKeyboard = screen.keyboard + screen.dp(40)
        screen.applyInsets(ime = tallerKeyboard)
        screen.assertViewport(ime = tallerKeyboard)
        screen.assertEndpointVisible()
        val scrollWithIme = screen.scroll.scrollY
        screen.applyInsets(ime = tallerKeyboard)
        assertEquals(scrollWithIme, screen.scroll.scrollY)

        screen.applyInsets()
        screen.assertViewport()
        screen.assertEndpointVisible()
    }

    @Test
    fun imeDoesNotScrollToAnUnrelatedFocusedButton() {
        val screen = Screen()
        screen.applyInsets()
        val save = Robo.button(screen.root, screen.activity.getString(R.string.action_save_connection))
        assertTrue(save.requestFocusFromTouch())
        val smallerKeyboard = screen.dp(260)
        // Place the save button where this keyboard will cover it, regardless of the setup card's height.
        val targetBottom = screen.height - smallerKeyboard / 2
        screen.scroll.scrollBy(0, screen.topOf(save) + save.height - targetBottom)
        val saveBottom = screen.topOf(save) + save.height
        assertTrue(saveBottom > screen.height - smallerKeyboard)
        assertTrue(screen.topOf(save) < screen.height - screen.navigation)
        val scrollBeforeIme = screen.scroll.scrollY

        screen.applyInsets(ime = smallerKeyboard)
        screen.assertViewport(ime = smallerKeyboard)
        assertTrue(save.hasFocus())
        assertEquals(scrollBeforeIme, screen.scroll.scrollY)
    }

    @Test
    fun capturePhone() = capture("phone")

    @Test
    @Config(qualifiers = "zh-rTW-sw720dp-w1280dp-h800dp-land-mdpi")
    fun captureWide() = capture("wide")

    private fun capture(name: String) {
        val directory = System.getProperty("infovore.screenshots").orEmpty()
        assumeTrue(directory.isNotBlank())
        val screen = Screen()
        screen.applyInsets()
        screen.capture(directory, "$name-bars")
        screen.scroll.scrollTo(0, screen.dp(28))
        screen.capture(directory, "$name-bars-scrolled")
        assertTrue(screen.endpoint.requestFocus())
        // Both revisions start the IME transition at the same scroll position.
        screen.scroll.scrollTo(0, 0)
        screen.applyInsets(ime = screen.keyboard)
        screen.capture(directory, "$name-ime", screen.keyboard)
    }

    private class Screen {
        val activity = run {
            Robo.settings().endpoint = Robo.ENDPOINT
            Robolectric.buildActivity(MainActivity::class.java).setup().get().also { Robo.idle() }
        }
        val root: View = activity.window.decorView
        val scroll: ScrollView = activity.findViewById(R.id.scroll)
        val endpoint: EditText = activity.findViewById(R.id.endpoint_input)
        val width = dp(activity.resources.configuration.screenWidthDp)
        val height = dp(activity.resources.configuration.screenHeightDp)
        val navigation = dp(24)
        val keyboard = dp(390)
        val endpointBottom get() = topOf(endpoint) + endpoint.height
        private val cutoutLeft = dp(18)
        private val cutoutTop = dp(40)
        private val cutoutRight = dp(10)

        fun dp(value: Int) = Robo.dp(activity, value)

        fun applyInsets(ime: Int = 0) {
            root.dispatchApplyWindowInsets(
                WindowInsets.Builder()
                    .setInsets(WindowInsets.Type.statusBars(), Insets.of(0, dp(28), 0, 0))
                    .setInsets(WindowInsets.Type.navigationBars(), Insets.of(0, 0, 0, navigation))
                    .setInsets(WindowInsets.Type.displayCutout(), Insets.of(cutoutLeft, cutoutTop, cutoutRight, 0))
                    .setInsets(WindowInsets.Type.ime(), Insets.of(0, 0, 0, ime))
                    .setVisible(WindowInsets.Type.ime(), ime > 0)
                    .build(),
            )
            // Model a full-size edge-to-edge window, with insets relative to that window.
            root.measure(
                View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY),
            )
            root.layout(0, 0, width, height)
        }

        fun topOf(view: View) = IntArray(2).also(view::getLocationInWindow)[1]

        fun assertViewport(ime: Int = 0) {
            val position = IntArray(2).also(scroll::getLocationInWindow)
            assertEquals(cutoutLeft, position[0])
            assertEquals(cutoutTop, position[1])
            assertEquals(width - cutoutRight, position[0] + scroll.width)
            assertEquals(height - maxOf(navigation, ime), position[1] + scroll.height)
        }

        fun assertEndpointVisible() {
            assertTrue(endpoint.hasFocus())
            assertTrue(topOf(endpoint) >= topOf(scroll))
            assertTrue("editor bottom $endpointBottom exceeds viewport", endpointBottom <= topOf(scroll) + scroll.height)
        }

        fun capture(directory: String, name: String, ime: Int = 0) {
            val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            root.draw(canvas)
            // Shaded regions indicate the synthetic insets. No system UI is rendered by Robolectric.
            val shade = Paint().apply { color = 0x55495e70 }
            canvas.drawRect(0f, 0f, width.toFloat(), cutoutTop.toFloat(), shade)
            canvas.drawRect(0f, cutoutTop.toFloat(), cutoutLeft.toFloat(), height.toFloat(), shade)
            canvas.drawRect((width - cutoutRight).toFloat(), cutoutTop.toFloat(), width.toFloat(), height.toFloat(), shade)
            shade.color = if (ime > 0) 0xCC495e70.toInt() else 0x55495e70
            val bottom = height - maxOf(navigation, ime)
            canvas.drawRect(0f, bottom.toFloat(), width.toFloat(), height.toFloat(), shade)
            File(directory).mkdirs()
            File(directory, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
            bitmap.recycle()
            File(directory, "$name.txt").writeText(
                "window=${width}x$height cutoutTop=$cutoutTop insetBottom=${height - bottom}\n" +
                    "brandTop=${topOf(Robo.textView(root, activity.getString(R.string.app_name)))} " +
                    "headlineTop=${topOf(Robo.textView(root, activity.getString(R.string.setup_title)))} " +
                    "viewportTop=${topOf(scroll)} viewportBottom=${topOf(scroll) + scroll.height} " +
                    "scrollY=${scroll.scrollY} endpointTop=${topOf(endpoint)} endpointBottom=$endpointBottom " +
                    "endpointFocused=${endpoint.hasFocus()} unobscuredBottom=$bottom\n",
            )
        }
    }
}

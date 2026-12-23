package tw.skyhong.infovore.health.main

import com.google.android.material.dialog.MaterialAlertDialogBuilder
import android.content.ActivityNotFoundException
import android.content.Intent
import android.text.format.DateFormat
import android.view.View
import android.widget.ScrollView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import tw.skyhong.infovore.health.DestinationChange
import tw.skyhong.infovore.health.MainViewModel
import tw.skyhong.infovore.health.R
import tw.skyhong.infovore.health.SecureSettings
import tw.skyhong.infovore.health.ui.DialogText
import tw.skyhong.infovore.health.ui.Field
import tw.skyhong.infovore.health.ui.ViewKit

/**
 * What every section controller of the main screen shares: the activity, settings, the view
 * kit and ViewModel, and small view helpers. Owns no section state.
 */
class UiHost(
    val activity: AppCompatActivity,
    val kit: ViewKit,
    val settings: SecureSettings,
    val model: MainViewModel,
) {
    /** Set once the content is built. */
    lateinit var scroll: ScrollView

    val use24Hour: Boolean get() = DateFormat.is24HourFormat(activity)

    /** The normalised saved endpoint: where syncs go. */
    fun currentDestination(): String = DestinationChange.normalize(settings.endpoint)

    fun string(id: Int, vararg args: Any): String = activity.getString(id, *args)

    fun focusField(field: Field) {
        field.input.requestFocus()
        scrollTo(field.input)
    }

    fun scrollTo(view: View) {
        scroll.post {
            val rect = android.graphics.Rect()
            view.getDrawingRect(rect)
            scroll.offsetDescendantRectToMyCoords(view, rect)
            scroll.smoothScrollTo(0, (rect.top - kit.dp(24)).coerceAtLeast(0))
        }
    }

    /**
     * Starts [intent]; false when no app handles it, or when the system refuses to let this app
     * start it (a [SecurityException], e.g. a settings screen that is not exported to other apps
     * on this Android version), so the caller can fall back instead of crashing.
     */
    fun openSafely(intent: Intent, showError: Boolean = true): Boolean = try {
        activity.startActivity(intent)
        true
    } catch (_: ActivityNotFoundException) {
        if (showError) toast(string(R.string.error_no_activity))
        false
    } catch (_: SecurityException) {
        if (showError) toast(string(R.string.error_no_activity))
        false
    }

    fun toast(text: String) {
        Toast.makeText(activity, text, Toast.LENGTH_LONG).show()
    }

    /** A confirmation dialog with a cancel button; [onOk] runs only when confirmed. */
    fun confirm(text: DialogText, destructive: Boolean = false, onOk: () -> Unit) {
        MaterialAlertDialogBuilder(activity, if (destructive) R.style.ThemeOverlay_Infovore_Dialog_Delete else 0)
            .setTitle(text.title)
            .setMessage(text.message)
            .setPositiveButton(text.ok) { _, _ -> onOk() }
            .setNegativeButton(R.string.action_cancel, null)
            .show()
    }
}

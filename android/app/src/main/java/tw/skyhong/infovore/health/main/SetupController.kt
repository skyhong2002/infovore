package tw.skyhong.infovore.health.main

import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import tw.skyhong.infovore.health.R
import tw.skyhong.infovore.health.ui.SetupProgress
import tw.skyhong.infovore.health.ui.SetupStep
import tw.skyhong.infovore.health.ui.StepState
import tw.skyhong.infovore.health.ui.ViewKit
import tw.skyhong.infovore.health.ui.ViewKit.Style

/**
 * The "開始使用" checklist. The saved connection and Health Connect permissions can be completed in
 * either order. Both are required before the first full sync.
 */
class SetupController(
    private val host: UiHost,
    private val connection: ConnectionController,
    private val health: HealthController,
) {
    private val kit = host.kit
    private lateinit var card: View
    private lateinit var summary: TextView
    private lateinit var rows: List<StepRow>
    private lateinit var permissionButton: Button
    private lateinit var syncButton: Button

    /** True once all three steps are done and the card is hidden. */
    var complete = false
        private set

    private class StepRow(val root: View, val marker: TextView, val title: TextView, val caption: TextView)

    fun build(): View {
        val card = kit.card().apply { setPadding(kit.dp(20), kit.dp(16), kit.dp(20), kit.dp(16)) }
        card.addView(kit.heading(Style.SECTION, host.string(R.string.setup_title)))
        summary = kit.liveText(Style.CAPTION)
        card.addView(summary, ViewKit.matchWrap(kit.dp(2)))
        permissionButton = kit.primaryButton("").apply {
            setOnClickListener {
                if (health.ui?.actionLabel != null) {
                    if (connection.savedReady()) health.section.setExpanded(true)
                    health.performAction()
                } else {
                    health.section.setExpanded(true)
                    host.scrollTo(health.section.root)
                }
            }
        }
        rows = SetupStep.entries.map { step ->
            stepRow().also {
                card.addView(it.root, ViewKit.matchWrap(kit.dp(14)))
                if (step == SetupStep.PERMISSIONS) card.addView(permissionButton, ViewKit.matchWrap(kit.dp(10)))
            }
        }
        syncButton = kit.primaryButton("").apply {
            setOnClickListener {
                health.section.setExpanded(true)
                host.scrollTo(health.section.root)
                health.performRecommendedFullSyncAction()
            }
        }
        card.addView(syncButton, ViewKit.matchWrap(kit.dp(16)))
        this.card = card
        return card
    }

    private fun stepRow(): StepRow {
        val marker = kit.text(Style.CAPTION).apply {
            gravity = Gravity.CENTER
            typeface = kit.medium
            includeFontPadding = false
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        val title = kit.text(Style.BODY).apply { typeface = kit.medium }
        val caption = kit.text(Style.CAPTION)
        // The row speaks its full description once; its texts are not separate stops.
        val texts = kit.column().apply {
            addView(title)
            addView(caption, ViewKit.matchWrap(kit.dp(2)))
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        }
        val root = LinearLayout(host.activity).apply {
            orientation = LinearLayout.HORIZONTAL
            val markerSize = maxOf(kit.dp(24), marker.lineHeight + kit.dp(2))
            addView(marker, LinearLayout.LayoutParams(markerSize, markerSize).apply {
                marginEnd = kit.dp(14)
                topMargin = ((title.lineHeight - markerSize) / 2).coerceAtLeast(0)
            })
            addView(texts, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            // One TalkBack stop per step (its full description), not a keyboard-focusable control.
            androidx.core.view.ViewCompat.setScreenReaderFocusable(this, true)
        }
        return StepRow(root, marker, title, caption)
    }

    fun render() {
        if (!::summary.isInitialized) return
        val connectionSaved = connection.savedReady()
        val steps = SetupProgress.compute(
            connectionSaved = connectionSaved,
            permissionsGranted = health.readPermissionsGranted || host.settings.initialImportDone,
            firstSyncDone = host.settings.initialImportDone,
            background = health.backgroundState(),
            partialImport = host.settings.initialImportPartial,
        )
        val next = SetupProgress.nextStep(steps)
        val permissionActionLabel = health.ui?.actionLabel
        val permissionsPending = steps[SetupStep.PERMISSIONS.ordinal].state != StepState.DONE
        val permissionCanBeGranted = permissionsPending && health.granted != null && permissionActionLabel != null
        complete = next == null
        card.visibility = if (complete) View.GONE else View.VISIBLE
        // The section that holds the step to do now gets the accent dot.
        connection.section.currentStep = next == SetupStep.CONNECTION
        health.section.currentStep = next == SetupStep.PERMISSIONS || next == SetupStep.FIRST_SYNC
        if (complete) return
        summary.text = SetupProgress.summary(steps)
        steps.forEachIndexed { index, step ->
            val row = rows[index]
            val caption = when {
                step.step == SetupStep.PERMISSIONS && permissionCanBeGranted &&
                    host.model.healthPermissionRequestHadNoEffect ->
                    host.string(if (connectionSaved) R.string.setup_permission_no_change else R.string.setup_permission_no_change_independent)
                step.step == SetupStep.PERMISSIONS && !connectionSaved && permissionCanBeGranted ->
                    host.string(R.string.setup_permission_independent)
                step.step == SetupStep.FIRST_SYNC && step.state == StepState.PENDING ->
                    host.string(R.string.setup_sync_requirements)
                else -> step.text
            }
            row.title.text = step.step.title
            row.caption.text = caption
            row.root.contentDescription = step.accessibilityText(caption)
            styleMarker(row.marker, step.state, step.number)
            row.title.setTextColor(kit.color(if (step.state == StepState.PENDING) R.color.text_secondary else R.color.text_primary))
        }
        val hadPermissionFocus = permissionButton.hasFocus()
        val showPermission = permissionsPending && (permissionActionLabel != null || next == SetupStep.PERMISSIONS)
        permissionButton.visibility = if (showPermission) View.VISIBLE else View.GONE
        permissionButton.text = permissionActionLabel ?: host.string(R.string.setup_view_health_status)
        kit.setFilled(permissionButton, connectionSaved)
        permissionButton.isEnabled = !host.model.sync.value.busy
        syncButton.visibility = if (next == SetupStep.FIRST_SYNC) View.VISIBLE else View.GONE
        syncButton.text = health.recommendedFullSyncActionLabel
        syncButton.isEnabled = health.recommendedFullSyncActionEnabled
        if (hadPermissionFocus && !showPermission) {
            if (!connectionSaved) connection.section.focusHeader()
            else if (syncButton.isEnabled) syncButton.requestFocus()
        }
    }

    /** A filled circle with ✓ (done) or the number (next), an outlined one (later). */
    private fun styleMarker(marker: TextView, state: StepState, number: Int) {
        val circle = GradientDrawable().apply { shape = GradientDrawable.OVAL }
        when (state) {
            StepState.DONE -> {
                marker.text = "✓"
                circle.setColor(kit.color(R.color.tone_ok))
                marker.setTextColor(kit.color(R.color.card_background))
            }
            StepState.CURRENT -> {
                marker.text = String.format(java.util.Locale.getDefault(), "%d", number)
                circle.setColor(kit.color(R.color.brand_primary))
                marker.setTextColor(kit.color(R.color.on_primary))
            }
            StepState.PENDING -> {
                marker.text = String.format(java.util.Locale.getDefault(), "%d", number)
                circle.setColor(0)
                circle.setStroke(kit.dp(1), kit.color(R.color.outline))
                marker.setTextColor(kit.color(R.color.text_secondary))
            }
        }
        marker.background = circle
    }
}

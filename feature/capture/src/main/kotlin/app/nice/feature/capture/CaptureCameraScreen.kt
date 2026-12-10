package app.nice.feature.capture

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.dimensionResource
import androidx.compose.ui.res.integerResource
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.core.content.res.ResourcesCompat
import app.nice.core.designsystem.component.NiceButton
import app.nice.core.designsystem.component.NiceIconButton
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.core.designsystem.theme.withReadoutDigits
import app.nice.face.capture.CaptureMode
import app.nice.face.capture.CaptureView
import app.nice.face.capture.RetryReason
import app.nice.face.capture.SweepPhase
import app.nice.face.capture.SweepStatus
import app.nice.core.designsystem.R as DsR

/**
 * The guided sweep over the live camera: a face guide whose outline fills while the pose is
 * held, one large instruction (readable by a helper), the most important issue, the views taken
 * so far, and a shutter flash ([flashes] counts shots). Always dark.
 */
@Composable
internal fun CaptureCameraScreen(
    mode: CaptureMode,
    views: List<CaptureView>,
    status: SweepStatus?,
    retry: RetryReason?,
    readout: LiveReadout,
    showDebugOverlay: Boolean,
    flashes: Int,
    onClose: () -> Unit,
    onManualShot: () -> Unit = {},
    cameraContent: @Composable () -> Unit,
) {
    val spacing = NiceTheme.spacing
    val colors = NiceTheme.colors
    val current = status ?: SweepStatus(views.firstOrNull(), SweepPhase.SEARCHING)
    val ready = current.phase == SweepPhase.HOLDING && current.issues.none { it.blocking }
    Box(
        Modifier
            .fillMaxSize()
            .background(colors.background),
    ) {
        cameraContent()
        FaceGuide(
            progress = if (ready || current.phase == SweepPhase.SHOOTING) current.holdProgress else 0f,
            active = ready || current.phase == SweepPhase.SHOOTING,
            modifier = Modifier.fillMaxSize(),
        )
        Column(
            Modifier
                .fillMaxSize()
                .safeDrawingPadding()
                .padding(spacing.s),
        ) {
            NiceIconButton(
                icon = DsR.drawable.ic_nice_close,
                contentDescription = stringResource(R.string.capture_cd_close),
                onClick = onClose,
                modifier = Modifier
                    .clip(NiceTheme.shapes.pill)
                    .background(colors.scrim),
            )
            Instruction(current, mode, retry, Modifier.align(Alignment.CenterHorizontally))
            Spacer(Modifier.weight(1f))
            if (showDebugOverlay) DebugReadout(readout, Modifier.align(Alignment.CenterHorizontally))
            if (current.target?.isProfile == true && current.phase != SweepPhase.SHOOTING) {
                NiceButton(
                    text = stringResource(R.string.capture_manual_shot),
                    onClick = onManualShot,
                    leadingIcon = DsR.drawable.ic_nice_camera,
                    modifier = Modifier
                        .align(Alignment.CenterHorizontally)
                        .padding(bottom = spacing.s),
                )
            }
            ViewProgress(views, current, Modifier.align(Alignment.CenterHorizontally))
        }
        Flash(flashes)
    }
}

@Composable
private fun Instruction(status: SweepStatus, mode: CaptureMode, retry: RetryReason?, modifier: Modifier = Modifier) {
    val spacing = NiceTheme.spacing
    val colors = NiceTheme.colors
    val detail = detail(status, retry)
    val blocking = status.issues.any { it.blocking }
    Column(
        modifier
            .padding(top = spacing.s)
            .clip(NiceTheme.shapes.card)
            .background(colors.scrim)
            .padding(horizontal = spacing.l, vertical = spacing.m),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(spacing.xs),
    ) {
        Text(
            stringResource(instruction(status, mode)),
            style = NiceTheme.typography.titleStrong,
            color = colors.textPrimary,
            textAlign = TextAlign.Center,
        )
        if (detail != null) {
            Text(
                stringResource(detail),
                style = NiceTheme.typography.body,
                color = if (blocking) colors.warning else colors.textSecondary,
                textAlign = TextAlign.Center,
            )
        }
    }
}

/** The oval face guide; the outline fills clockwise with [progress] while the pose is held. */
@Composable
private fun FaceGuide(progress: Float, active: Boolean, modifier: Modifier = Modifier) {
    val resources = LocalContext.current.resources
    val widthFraction = remember { ResourcesCompat.getFloat(resources, R.dimen.capture_guide_width_fraction) }
    val aspect = remember { ResourcesCompat.getFloat(resources, R.dimen.capture_guide_aspect) }
    val stroke = dimensionResource(R.dimen.capture_guide_stroke)
    val progressStroke = dimensionResource(R.dimen.capture_guide_progress_stroke)
    val colors = NiceTheme.colors
    val outline = if (active) colors.primary else colors.textPrimary.copy(alpha = NiceTheme.alpha.disabled)
    val fill = colors.success
    Canvas(modifier) {
        val w = size.width * widthFraction
        val h = w * aspect
        val topLeft = Offset((size.width - w) / 2f, (size.height - h) / 2f)
        val ovalSize = Size(w, h)
        drawOval(outline, topLeft, ovalSize, style = Stroke(stroke.toPx()))
        if (progress > 0f) {
            drawArc(
                color = fill,
                startAngle = -90f,
                sweepAngle = 360f * progress,
                useCenter = false,
                topLeft = topLeft,
                size = ovalSize,
                style = Stroke(progressStroke.toPx(), cap = StrokeCap.Round),
            )
        }
    }
}

/** The views of the sweep as pills; taken views get a check, the current one is highlighted. */
@Composable
private fun ViewProgress(views: List<CaptureView>, status: SweepStatus, modifier: Modifier = Modifier) {
    val spacing = NiceTheme.spacing
    val colors = NiceTheme.colors
    Row(
        modifier
            .padding(bottom = spacing.s)
            .clip(NiceTheme.shapes.pill)
            .background(colors.scrim)
            .padding(horizontal = spacing.s, vertical = spacing.xs),
        horizontalArrangement = Arrangement.spacedBy(spacing.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        views.forEach { view ->
            val done = view in status.completed
            val currentView = view == status.target
            Row(
                Modifier
                    .clip(NiceTheme.shapes.pill)
                    .background(if (currentView) colors.primary else Color.Transparent)
                    .padding(horizontal = spacing.s, vertical = spacing.xs),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (done) {
                    Icon(
                        painterResource(DsR.drawable.ic_nice_check),
                        contentDescription = null,
                        tint = colors.success,
                        modifier = Modifier.size(spacing.iconSizeSmall),
                    )
                    Spacer(Modifier.width(spacing.xxs))
                }
                Text(
                    stringResource(view.label()),
                    style = NiceTheme.typography.caption,
                    color = if (currentView) colors.onPrimary else if (done) colors.textPrimary else colors.textSecondary,
                )
            }
        }
    }
}

@Composable
private fun DebugReadout(readout: LiveReadout, modifier: Modifier = Modifier) {
    val spacing = NiceTheme.spacing
    fun f(v: Float?) = v?.let { "%.0f".format(it) } ?: "–"
    Text(
        stringResource(R.string.capture_debug_readout, f(readout.distanceMm), f(readout.sharpness), f(readout.luma), f(readout.yaw))
            .withReadoutDigits(),
        style = NiceTheme.typography.readout,
        color = NiceTheme.colors.measure,
        modifier = modifier
            .padding(bottom = spacing.s)
            .clip(NiceTheme.shapes.small)
            .background(NiceTheme.colors.scrim)
            .padding(horizontal = spacing.s, vertical = spacing.xs),
    )
}

/** A brief white flash for each new value of [flashes] (not on the first composition). */
@Composable
private fun Flash(flashes: Int) {
    val alpha = remember { Animatable(0f) }
    val peak = ResourcesCompat.getFloat(LocalContext.current.resources, R.dimen.capture_flash_alpha)
    val millis = integerResource(R.integer.capture_flash_millis)
    LaunchedEffect(flashes) {
        if (flashes == 0) return@LaunchedEffect
        alpha.snapTo(peak)
        alpha.animateTo(0f, tween(millis))
    }
    if (alpha.value > 0f) {
        Box(
            Modifier
                .fillMaxSize()
                .background(NiceTheme.colors.textPrimary.copy(alpha = alpha.value)),
        )
    }
}

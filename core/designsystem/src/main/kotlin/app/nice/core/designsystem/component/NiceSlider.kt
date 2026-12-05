package app.nice.core.designsystem.component

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.LayoutDirection
import app.nice.core.designsystem.R
import app.nice.core.designsystem.preview.NicePreviewSurface
import app.nice.core.designsystem.preview.NicePreviews
import app.nice.core.designsystem.theme.NiceTheme

/**
 * Labelled parameter slider: label at the start, formatted value (with unit) at the end,
 * hard min/max limits, and haptic ticks at [detents] (the preset values).
 *
 * The slider never leaves [valueRange] — this is what separates Nice from a toy filter.
 * [valueText] is formatted by the caller so units and digits stay in resources / the theme.
 */
@Composable
fun NiceSlider(
    label: String,
    value: Float,
    onValueChange: (Float) -> Unit,
    valueRange: ClosedFloatingPointRange<Float>,
    valueText: String,
    modifier: Modifier = Modifier,
    detents: List<Float> = emptyList(),
    enabled: Boolean = true,
    onValueChangeFinished: () -> Unit = {},
) {
    val colors = NiceTheme.colors
    val spacing = NiceTheme.spacing
    val disabledAlpha = NiceTheme.alpha.disabled
    val haptics = rememberNiceHaptics()
    val isRtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val currentValue by rememberUpdatedState(value)
    val currentOnChange by rememberUpdatedState(onValueChange)
    val currentOnFinished by rememberUpdatedState(onValueChangeFinished)
    var trackWidthPx by remember { mutableFloatStateOf(0f) }

    val span = valueRange.endInclusive - valueRange.start
    val fraction = if (span > 0f) ((value - valueRange.start) / span).coerceIn(0f, 1f) else 0f

    fun valueAt(x: Float): Float {
        if (trackWidthPx <= 0f) return currentValue
        val f = (x / trackWidthPx).coerceIn(0f, 1f).let { if (isRtl) 1f - it else it }
        return (valueRange.start + f * span).coerceIn(valueRange.start, valueRange.endInclusive)
    }

    fun update(newValue: Float) {
        val old = currentValue
        if (newValue == old) return
        val lo = minOf(old, newValue)
        val hi = maxOf(old, newValue)
        if (detents.any { it in lo..hi && it != old }) haptics.tick()
        currentOnChange(newValue)
    }

    val stateText = stringResource(R.string.ds_slider_state, label, valueText)
    Column(
        modifier = modifier
            .graphicsLayer { alpha = if (enabled) 1f else disabledAlpha }
            .semantics(mergeDescendants = true) {
                contentDescription = label
                stateDescription = stateText
                progressBarRangeInfo = ProgressBarRangeInfo(value, valueRange)
                if (enabled) {
                    setProgress { target ->
                        update(target.coerceIn(valueRange.start, valueRange.endInclusive))
                        currentOnFinished()
                        true
                    }
                }
            },
        verticalArrangement = Arrangement.spacedBy(spacing.xs),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(label, style = NiceTheme.typography.label, color = colors.textPrimary)
            Text(valueText, style = NiceTheme.typography.readout, color = colors.textPrimary)
        }

        val trackColor = colors.surfaceElevated
        val activeColor = colors.primary
        val detentColor = colors.textSecondary
        val thumbRing = colors.background
        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .height(spacing.minTouchTarget)
                .onSizeChanged { trackWidthPx = it.width.toFloat() }
                .pointerInput(enabled, isRtl, valueRange) {
                    if (!enabled) return@pointerInput
                    detectTapGestures { offset ->
                        update(valueAt(offset.x))
                        currentOnFinished()
                    }
                }
                .pointerInput(enabled, isRtl, valueRange) {
                    if (!enabled) return@pointerInput
                    detectHorizontalDragGestures(
                        onDragStart = { offset -> update(valueAt(offset.x)) },
                        onDragEnd = { currentOnFinished() },
                        onDragCancel = { currentOnFinished() },
                        onHorizontalDrag = { change, _ ->
                            change.consume()
                            update(valueAt(change.position.x))
                        },
                    )
                },
        ) {
            val trackHeight = spacing.sliderTrackHeight.toPx()
            val thumbRadius = spacing.sliderThumbSize.toPx() / 2f
            val detentRadius = spacing.sliderDetentSize.toPx() / 2f
            val cy = size.height / 2f
            val radius = CornerRadius(trackHeight / 2f)

            fun xFor(f: Float) = if (isRtl) size.width * (1f - f) else size.width * f

            drawRoundRect(trackColor, Offset(0f, cy - trackHeight / 2f), Size(size.width, trackHeight), radius)
            val startX = xFor(0f)
            val thumbX = xFor(fraction)
            drawRoundRect(
                activeColor,
                Offset(minOf(startX, thumbX), cy - trackHeight / 2f),
                Size(kotlin.math.abs(thumbX - startX), trackHeight),
                radius,
            )
            if (span > 0f) {
                for (d in detents) {
                    val dx = xFor(((d - valueRange.start) / span).coerceIn(0f, 1f))
                    drawCircle(detentColor, detentRadius, Offset(dx, cy))
                }
            }
            drawCircle(thumbRing, thumbRadius + trackHeight / 2f, Offset(thumbX, cy))
            drawCircle(activeColor, thumbRadius, Offset(thumbX, cy))
        }
    }
}

@NicePreviews
@Composable
private fun NiceSliderPreview() {
    NicePreviewSurface {
        NiceSlider(
            label = stringResource(R.string.ds_preview_slider_label),
            value = 2f,
            onValueChange = {},
            valueRange = 0f..4f,
            valueText = stringResource(R.string.ds_preview_slider_value),
            detents = listOf(1f, 2f, 3.5f),
        )
    }
}

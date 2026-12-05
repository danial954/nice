package app.nice.core.designsystem.component

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import app.nice.core.designsystem.R
import app.nice.core.designsystem.preview.NicePreviewSurface
import app.nice.core.designsystem.preview.NicePreviews
import app.nice.core.designsystem.theme.NiceTheme

/**
 * Pill-shaped segmented control (e.g. Natural / Moderate / Pronounced). The indicator glides
 * between segments on a no-overshoot spring and every change gives a haptic tick.
 */
@Composable
fun PresetSegmentedControl(
    options: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    require(options.isNotEmpty()) { "PresetSegmentedControl needs at least one option" }
    val colors = NiceTheme.colors
    val spacing = NiceTheme.spacing
    val shapes = NiceTheme.shapes
    val motion = NiceTheme.motion
    val haptics = rememberNiceHaptics()

    BoxWithConstraints(
        modifier = modifier
            .fillMaxWidth()
            .height(spacing.segmentedHeight)
            .clip(shapes.pill)
            .background(colors.surfaceElevated)
            .padding(spacing.xs),
    ) {
        val segmentWidth: Dp = maxWidth / options.size
        val indicatorOffset by animateDpAsState(
            targetValue = segmentWidth * selectedIndex.coerceIn(0, options.lastIndex),
            animationSpec = motion.standardSpring(),
            label = "segmentIndicator",
        )
        Box(
            Modifier
                .offset(x = indicatorOffset)
                .width(segmentWidth)
                .fillMaxHeight()
                .clip(shapes.pill)
                .background(colors.primary),
        )
        Row(Modifier.fillMaxWidth().fillMaxHeight().selectableGroup()) {
            options.forEachIndexed { index, option ->
                val selected = index == selectedIndex
                val textColor by animateColorAsState(
                    targetValue = if (selected) colors.onPrimary else colors.textSecondary,
                    animationSpec = motion.standardSpring(),
                    label = "segmentText",
                )
                Box(
                    modifier = Modifier
                        .width(segmentWidth)
                        .fillMaxHeight()
                        .clip(shapes.pill)
                        .semantics { this.selected = selected }
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            role = Role.Tab,
                        ) {
                            if (!selected) {
                                haptics.tick()
                                onSelect(index)
                            }
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = option,
                        style = NiceTheme.typography.label,
                        color = textColor,
                        textAlign = TextAlign.Center,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

@NicePreviews
@Composable
private fun PresetSegmentedControlPreview() {
    NicePreviewSurface {
        PresetSegmentedControl(
            options = listOf(
                stringResource(R.string.ds_preview_preset_natural),
                stringResource(R.string.ds_preview_preset_moderate),
                stringResource(R.string.ds_preview_preset_pronounced),
            ),
            selectedIndex = 1,
            onSelect = {},
        )
    }
}

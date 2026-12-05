package app.nice.core.designsystem.component

import androidx.annotation.DrawableRes
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import app.nice.core.designsystem.R
import app.nice.core.designsystem.preview.NicePreviewSurface
import app.nice.core.designsystem.preview.NicePreviews
import app.nice.core.designsystem.theme.NiceTheme

enum class NiceButtonStyle { Primary, Secondary, Ghost }

/**
 * Pill-shaped button. Primary is the single main action of a screen; Secondary for
 * alternatives; Ghost for low-emphasis actions. Presses scale down slightly on a spring.
 *
 * [compact] buttons sit inside cards (smaller padding, still a 48dp touch target).
 * Icons are auto-mirrored drawables where direction matters (e.g. the forward arrow).
 */
@Composable
fun NiceButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    style: NiceButtonStyle = NiceButtonStyle.Primary,
    enabled: Boolean = true,
    @DrawableRes leadingIcon: Int? = null,
    @DrawableRes trailingIcon: Int? = null,
    compact: Boolean = false,
) {
    val colors = NiceTheme.colors
    val spacing = NiceTheme.spacing
    val shapes = NiceTheme.shapes
    val niceAlpha = NiceTheme.alpha

    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed) niceAlpha.pressedScale else 1f,
        animationSpec = NiceTheme.motion.standardSpring(),
        label = "buttonPressScale",
    )

    val container = when (style) {
        NiceButtonStyle.Primary -> colors.primary
        NiceButtonStyle.Secondary -> colors.surfaceElevated
        NiceButtonStyle.Ghost -> Color.Transparent
    }
    val content = when (style) {
        NiceButtonStyle.Primary -> colors.onPrimary
        NiceButtonStyle.Secondary, NiceButtonStyle.Ghost -> colors.textPrimary
    }
    val borderModifier = if (style == NiceButtonStyle.Secondary) {
        Modifier.border(spacing.hairline, colors.outline, shapes.pill)
    } else {
        Modifier
    }

    Row(
        modifier = modifier
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
                alpha = if (enabled) 1f else niceAlpha.disabled
            }
            .heightIn(min = if (compact) spacing.buttonHeightCompact else spacing.buttonHeight)
            .clip(shapes.pill)
            .background(container)
            .then(borderModifier)
            .clickable(
                interactionSource = interaction,
                indication = ripple(color = content),
                enabled = enabled,
                role = Role.Button,
                onClick = onClick,
            )
            .padding(horizontal = if (compact) spacing.m + spacing.xs else spacing.l),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (leadingIcon != null) {
            Icon(
                painter = painterResource(leadingIcon),
                contentDescription = null,
                tint = content,
                modifier = Modifier.size(spacing.iconSizeSmall),
            )
            Spacer(Modifier.width(spacing.s))
        }
        Text(
            text = text,
            style = if (compact) NiceTheme.typography.label else NiceTheme.typography.button,
            color = content,
            textAlign = TextAlign.Center,
        )
        if (trailingIcon != null) {
            Spacer(Modifier.width(spacing.s))
            Icon(
                painter = painterResource(trailingIcon),
                contentDescription = null,
                tint = content,
                modifier = Modifier.size(spacing.iconSizeSmall),
            )
        }
    }
}

@NicePreviews
@Composable
private fun NiceButtonPreview() {
    NicePreviewSurface {
        Column(verticalArrangement = Arrangement.spacedBy(NiceTheme.spacing.s)) {
            NiceButton(stringResource(R.string.ds_preview_button_primary), {}, Modifier.fillMaxWidth())
            NiceButton(
                stringResource(R.string.ds_preview_button_secondary),
                {},
                Modifier.fillMaxWidth(),
                style = NiceButtonStyle.Secondary,
                leadingIcon = R.drawable.ic_nice_tune,
            )
            NiceButton(stringResource(R.string.ds_preview_button_ghost), {}, Modifier.fillMaxWidth(), style = NiceButtonStyle.Ghost)
            NiceButton(
                stringResource(R.string.ds_preview_button_cta),
                {},
                compact = true,
                trailingIcon = R.drawable.ic_nice_arrow_forward,
            )
            NiceButton(stringResource(R.string.ds_preview_button_primary), {}, Modifier.fillMaxWidth(), enabled = false)
        }
    }
}

package app.nice.core.designsystem.component

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import app.nice.core.designsystem.theme.NiceTheme

/**
 * Screen background with the brand's soft rose light sweeps: one large glow near the top end
 * corner and a fainter one lower at the start side. Purely decorative and very low contrast,
 * so text on top keeps its contrast with [NiceColors.background].
 */
@Composable
fun Modifier.niceBackdrop(): Modifier {
    val colors = NiceTheme.colors
    val radius = NiceTheme.spacing.glowRadius
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    return drawBehind {
        drawRect(colors.background)
        val r = radius.toPx()
        val endX = if (rtl) 0f else size.width
        val startX = size.width - endX
        drawRect(
            Brush.radialGradient(
                colors = listOf(colors.glow, Color.Transparent),
                center = Offset(endX, 0f),
                radius = r,
            ),
        )
        drawRect(
            Brush.radialGradient(
                colors = listOf(colors.glow.copy(alpha = colors.glow.alpha * SECONDARY_GLOW), Color.Transparent),
                center = Offset(startX, size.height * SECONDARY_GLOW_Y),
                radius = r,
            ),
        )
    }
}

/** Dashed outline, used for empty slots (e.g. a look that has not been saved yet). */
@Composable
fun Modifier.dashedOutline(shape: Shape, color: Color = NiceTheme.colors.outline): Modifier {
    val spacing = NiceTheme.spacing
    return drawBehind {
        val stroke = Stroke(
            width = spacing.hairline.toPx(),
            pathEffect = PathEffect.dashPathEffect(floatArrayOf(spacing.dashLength.toPx(), spacing.dashGap.toPx())),
        )
        drawOutline(shape.createOutline(size, layoutDirection, this), color, style = stroke)
    }
}

/** The lower glow is this fraction of the main glow's strength … */
private const val SECONDARY_GLOW = 0.6f

/** … centred at this fraction of the screen height. */
private const val SECONDARY_GLOW_Y = 0.62f

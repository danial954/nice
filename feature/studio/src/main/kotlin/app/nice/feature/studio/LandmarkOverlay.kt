package app.nice.feature.studio

import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.face.engine.FaceFrame
import app.nice.face.geometry.FillCenterTransform

/**
 * The live landmark field: every mesh point as a small, subtle dot and the procedure region's
 * points brighter and larger. [frame] is read only while drawing, so a new face frame redraws
 * this canvas without recomposing anything.
 */
@Composable
internal fun LandmarkOverlay(
    frame: () -> FaceFrame?,
    highlight: Set<Int>,
    modifier: Modifier = Modifier,
) {
    val color = NiceTheme.colors.measure
    val fieldColor = color.copy(alpha = NiceTheme.alpha.landmarkField)
    val spacing = NiceTheme.spacing
    val highlighted = remember(highlight) { highlight }
    Canvas(modifier) {
        val face = frame() ?: return@Canvas
        val transform = FillCenterTransform(
            face.imageWidth.toFloat(),
            face.imageHeight.toFloat(),
            size.width,
            size.height,
        )
        val dot = spacing.landmarkDot.toPx()
        val bigDot = spacing.landmarkDotHighlight.toPx()
        for (i in 0 until face.landmarkCount) {
            if (i in highlighted) continue
            drawCircle(fieldColor, dot, Offset(transform.mapX(face.x(i)), transform.mapY(face.y(i))))
        }
        for (i in highlighted) {
            if (i >= face.landmarkCount) continue
            drawCircle(color, bigDot, Offset(transform.mapX(face.x(i)), transform.mapY(face.y(i))))
        }
    }
}

package app.nice.feature.studio

import android.graphics.Bitmap
import android.graphics.Matrix
import android.graphics.Paint
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.face.geometry.Vec2
import app.nice.face.geometry.profile.PixelBox
import app.nice.face.geometry.warp.WarpMesh
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import android.graphics.Canvas as AndroidCanvas

/**
 * The still (or its [focus] region), fitted into the available space, with the edit drawn on top:
 * the template method's [patch] (edited pixels, drawn at their place — the patch's border pixels
 * are unchanged, so there is no seam) or, as a fallback, the grid warp: the warp region cut out
 * of the still once and drawn as a bitmap mesh (texture = the region's regular grid, vertices =
 * the displaced nodes; border nodes never move). With [showOriginal] only the untouched still is
 * drawn.
 */
@Composable
internal fun WarpedPhoto(
    bitmap: Bitmap,
    mesh: WarpMesh?,
    showOriginal: Boolean,
    modifier: Modifier = Modifier,
    patch: PhotoPatch? = null,
    points: List<Vec2> = emptyList(),
    /** The part of the still to fill the view with (the face); null shows the whole still. */
    focus: PixelBox? = null,
) {
    val region = remember(bitmap, mesh?.x0, mesh?.y0, mesh?.step, mesh?.size) { mesh?.let { regionBitmap(bitmap, it) } }
    val vertices = remember(mesh) { mesh?.let(::displacedVertices) }
    val paint = remember { Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG) }
    val pointColor = NiceTheme.colors.measure
    val dot = NiceTheme.spacing.landmarkDotHighlight
    Canvas(modifier.clipToBounds()) {
        val fx = focus?.left?.toFloat() ?: 0f
        val fy = focus?.top?.toFloat() ?: 0f
        val fw = focus?.width?.toFloat() ?: bitmap.width.toFloat()
        val fh = focus?.height?.toFloat() ?: bitmap.height.toFloat()
        val scale = min(size.width / fw, size.height / fh)
        val left = (size.width - fw * scale) / 2f - fx * scale
        val top = (size.height - fh * scale) / 2f - fy * scale
        drawIntoCanvas { canvas ->
            val c = canvas.nativeCanvas
            c.save()
            c.translate(left, top)
            c.scale(scale, scale)
            c.drawBitmap(bitmap, 0f, 0f, paint)
            if (!showOriginal && patch != null) {
                c.drawBitmap(patch.bitmap, patch.left.toFloat(), patch.top.toFloat(), paint)
            } else if (!showOriginal && mesh != null && region != null && vertices != null) {
                c.drawBitmapMesh(region, mesh.size - 1, mesh.size - 1, vertices, 0, null, 0, paint)
            }
            c.restore()
        }
        val r = dot.toPx()
        for (p in points) drawCircle(pointColor, r, Offset(left + p.x * scale, top + p.y * scale))
    }
}

/** The warp region of [src] as its own bitmap (pixels outside the still stay transparent). */
private fun regionBitmap(src: Bitmap, mesh: WarpMesh): Bitmap {
    val side = mesh.step * (mesh.size - 1)
    val px = max(1, ceil(side).toInt())
    val out = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888)
    val matrix = Matrix().apply {
        postTranslate(-mesh.x0, -mesh.y0)
        postScale(px / side, px / side)
    }
    AndroidCanvas(out).drawBitmap(src, matrix, Paint(Paint.FILTER_BITMAP_FLAG))
    return out
}

private fun displacedVertices(mesh: WarpMesh): FloatArray {
    val n = mesh.size
    val v = FloatArray(n * n * 2)
    for (j in 0 until n) for (i in 0 until n) {
        val p = mesh.displaced(i, j)
        v[(j * n + i) * 2] = p.x
        v[(j * n + i) * 2 + 1] = p.y
    }
    return v
}

/** The "analysing" scan: a bright line sweeping over the photo with a soft glow behind it. */
@Composable
internal fun ScanOverlay(modifier: Modifier = Modifier) {
    val motion = NiceTheme.motion
    val colors = NiceTheme.colors
    val spacing = NiceTheme.spacing
    val glowAlpha = NiceTheme.alpha.scanGlow
    val position = if (motion.reduced) {
        REDUCED_POSITION
    } else {
        rememberInfiniteTransition(label = "scan").animateFloat(
            initialValue = 0f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(tween(motion.scanSweepMillis * 2, easing = LinearEasing), RepeatMode.Reverse),
            label = "scanPosition",
        ).value
    }
    Canvas(modifier) {
        val y = size.height * position
        val glow = spacing.scanGlowHeight.toPx()
        val line = spacing.scanLineHeight.toPx()
        drawRect(
            brush = Brush.verticalGradient(listOf(Color.Transparent, colors.primary.copy(alpha = glowAlpha)), startY = y - glow, endY = y),
            topLeft = Offset(0f, y - glow),
            size = Size(size.width, glow),
        )
        drawRect(colors.primary, topLeft = Offset(0f, y - line / 2f), size = Size(size.width, line))
    }
}

/** Where the scan line rests when animations are off (and in screenshots). */
private const val REDUCED_POSITION = 0.45f

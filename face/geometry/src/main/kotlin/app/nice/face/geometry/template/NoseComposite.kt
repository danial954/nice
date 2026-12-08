package app.nice.face.geometry.template

import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** Edited pixels of a still: [pixels] (packed ARGB) cover [left], [top], [width] × [height]. */
class EditedPatch(val left: Int, val top: Int, val width: Int, val height: Int, val pixels: IntArray)

/** A rectangle of still pixels (packed ARGB, row-major) at [left], [top]. */
class PixelWindow(val left: Int, val top: Int, val width: Int, val height: Int, val argb: IntArray) {
    init {
        require(width > 0 && height > 0 && argb.size == width * height) { "Bad pixel window" }
    }
}

/** A rectangle of still pixels: [left], [top] inclusive, [right], [bottom] exclusive. */
data class StillRect(val left: Int, val top: Int, val right: Int, val bottom: Int) {
    val width: Int get() = right - left
    val height: Int get() = bottom - top
}

/**
 * Applies a [RelightEdit] to the still at full resolution: every still pixel inside the edit's
 * region takes its source position, gain and blend weight from the edit (bilinear on the
 * processing canvas), samples the still there and mixes in linear light.
 */
object NoseComposite {
    /** The still pixels the edit can change; null if none. */
    fun patchRect(edit: RelightEdit, stillWidth: Int, stillHeight: Int): StillRect? {
        val c = edit.canvas
        val roi = edit.roi
        val inv = 1f / c.scale
        val r = StillRect(
            max(0, floor((roi.left + c.left) * inv).toInt()),
            max(0, floor((roi.top + c.top) * inv).toInt()),
            min(stillWidth, ceil((roi.left + roi.width - 1 + c.left) * inv).toInt()),
            min(stillHeight, ceil((roi.top + roi.height - 1 + c.top) * inv).toInt()),
        )
        return r.takeIf { it.width > 0 && it.height > 0 }
    }

    /** The still pixels [apply] reads: the patch and every source position, with a pixel of room. */
    fun sourceRect(edit: RelightEdit, stillWidth: Int, stillHeight: Int): StillRect? {
        val patch = patchRect(edit, stillWidth, stillHeight) ?: return null
        val c = edit.canvas
        val rw = edit.roi.width
        var shift = 0f
        for (i in edit.sourceX.indices) {
            shift = max(shift, kotlin.math.abs(edit.sourceX[i] - (i % rw + edit.roi.left)))
            shift = max(shift, kotlin.math.abs(edit.sourceY[i] - (i / rw + edit.roi.top)))
        }
        val m = ceil(shift / c.scale).toInt() + 2
        return StillRect(max(0, patch.left - m), max(0, patch.top - m), min(stillWidth, patch.right + m), min(stillHeight, patch.bottom + m))
    }

    /** [apply] with the whole still. */
    fun apply(argb: IntArray, width: Int, height: Int, edit: RelightEdit): EditedPatch? =
        apply(PixelWindow(0, 0, width, height, argb), width, height, edit)

    /** The edited patch; [source] must cover [sourceRect]. */
    fun apply(source: PixelWindow, stillWidth: Int, stillHeight: Int, edit: RelightEdit): EditedPatch? {
        val patch = patchRect(edit, stillWidth, stillHeight) ?: return null
        val c = edit.canvas
        val roi = edit.roi
        val inv = 1f / c.scale
        val pw = patch.width
        val out = IntArray(pw * patch.height)
        val rw = roi.width
        val rh = roi.height
        // sampling is clamped to the still and then to the window
        val x0 = max(0, source.left)
        val y0 = max(0, source.top)
        val x1 = min(stillWidth, source.left + source.width) - 1
        val y1 = min(stillHeight, source.top + source.height) - 1
        for (y in 0 until patch.height) for (x in 0 until pw) {
            val sxStill = patch.left + x
            val syStill = patch.top + y
            val p = source.argb[(syStill - source.top) * source.width + sxStill - source.left]
            // position on the ROI grid
            val gx = sxStill * c.scale - c.left - roi.left
            val gy = syStill * c.scale - c.top - roi.top
            val a = Planes.sample(edit.alpha, rw, rh, gx, gy).coerceIn(0f, 1f)
            val inGrid = gx >= 0 && gy >= 0 && gx <= rw - 1 && gy <= rh - 1
            if (a <= 0f || !inGrid) {
                out[y * pw + x] = p
                continue
            }
            val g = Planes.sample(edit.gain, rw, rh, gx, gy)
            val srcX = ((Planes.sample(edit.sourceX, rw, rh, gx, gy) + c.left) * inv).coerceIn(x0.toFloat(), x1.toFloat())
            val srcY = ((Planes.sample(edit.sourceY, rw, rh, gx, gy) + c.top) * inv).coerceIn(y0.toFloat(), y1.toFloat())
            var rgb = 0
            for (ch in 0 until 3) {
                val shift = 16 - 8 * ch
                val orig = Gamma.toLinear[(p shr shift) and 0xFF]
                val moved = sample(source, srcX, srcY, x1, y1, shift) * g
                rgb = rgb or (Gamma.toByte(orig + (moved - orig) * a) shl shift)
            }
            out[y * pw + x] = (p and 0xFF000000.toInt()) or rgb
        }
        return EditedPatch(patch.left, patch.top, pw, patch.height, out)
    }

    /** Bilinear sample (linear light) at still position (x, y) inside the window, last pixel [x1], [y1]. */
    private fun sample(w: PixelWindow, x: Float, y: Float, x1: Int, y1: Int, shift: Int): Float {
        val xi = x.toInt()
        val yi = y.toInt()
        val xj = min(xi + 1, x1)
        val yj = min(yi + 1, y1)
        val fx = x - xi
        val fy = y - yi
        fun px(xx: Int, yy: Int) = Gamma.toLinear[(w.argb[(yy - w.top) * w.width + xx - w.left] shr shift) and 0xFF]
        val a = px(xi, yi) * (1 - fx) + px(xj, yi) * fx
        val b = px(xi, yj) * (1 - fx) + px(xj, yj) * fx
        return a * (1 - fy) + b * fy
    }
}

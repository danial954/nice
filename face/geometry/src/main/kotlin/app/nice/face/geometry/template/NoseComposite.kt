package app.nice.face.geometry.template

import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** Edited pixels of a still: [pixels] (packed ARGB) cover [left], [top], [width] × [height]. */
class EditedPatch(val left: Int, val top: Int, val width: Int, val height: Int, val pixels: IntArray)

/**
 * Applies a [RelightEdit] to the still at full resolution: every still pixel inside the edit's
 * region takes its source position, gain and blend weight from the edit (bilinear on the
 * processing canvas), samples the still there and mixes in linear light.
 */
object NoseComposite {
    fun apply(argb: IntArray, width: Int, height: Int, edit: RelightEdit): EditedPatch? {
        val c = edit.canvas
        val roi = edit.roi
        val inv = 1f / c.scale
        val left = max(0, floor((roi.left + c.left) * inv).toInt())
        val top = max(0, floor((roi.top + c.top) * inv).toInt())
        val right = min(width, ceil((roi.left + roi.width - 1 + c.left) * inv).toInt())
        val bottom = min(height, ceil((roi.top + roi.height - 1 + c.top) * inv).toInt())
        val pw = right - left
        val ph = bottom - top
        if (pw <= 0 || ph <= 0) return null
        val out = IntArray(pw * ph)
        val rw = roi.width
        val rh = roi.height
        for (y in 0 until ph) for (x in 0 until pw) {
            val sxStill = left + x
            val syStill = top + y
            val i = syStill * width + sxStill
            // position on the ROI grid
            val gx = sxStill * c.scale - c.left - roi.left
            val gy = syStill * c.scale - c.top - roi.top
            val a = Planes.sample(edit.alpha, rw, rh, gx, gy).coerceIn(0f, 1f)
            val inGrid = gx >= 0 && gy >= 0 && gx <= rw - 1 && gy <= rh - 1
            if (a <= 0f || !inGrid) {
                out[y * pw + x] = argb[i]
                continue
            }
            val g = Planes.sample(edit.gain, rw, rh, gx, gy)
            val srcX = (Planes.sample(edit.sourceX, rw, rh, gx, gy) + c.left) * inv
            val srcY = (Planes.sample(edit.sourceY, rw, rh, gx, gy) + c.top) * inv
            val p = argb[i]
            var rgb = 0
            for (ch in 0 until 3) {
                val shift = 16 - 8 * ch
                val orig = Gamma.toLinear[(p shr shift) and 0xFF]
                val moved = WorkImage.sampleStill(argb, width, height, srcX, srcY, ch) * g
                rgb = rgb or (Gamma.toByte(orig + (moved - orig) * a) shl shift)
            }
            out[y * pw + x] = (p and 0xFF000000.toInt()) or rgb
        }
        return EditedPatch(left, top, pw, ph, out)
    }
}

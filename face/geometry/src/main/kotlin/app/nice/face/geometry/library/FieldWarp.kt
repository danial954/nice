package app.nice.face.geometry.library

import app.nice.face.geometry.profile.PixelBox
import kotlin.math.min

/**
 * Applies a displacement field to the pixels of a photo region: every output pixel is sampled
 * (bilinearly) from the source position s with s + field(s) = pixel. The field is evaluated on a
 * coarse grid (it is smooth) and interpolated.
 */
object FieldWarp {
    private const val GRID = 4
    private const val ITERATIONS = 12

    /** [pixels]: ARGB of the region [box], row by row. Returns the warped region. */
    fun warp(pixels: IntArray, box: PixelBox, field: RbfField): IntArray {
        val w = box.width
        val h = box.height
        require(pixels.size == w * h) { "Pixels do not match the box" }
        val gw = (w - 1) / GRID + 2
        val gh = (h - 1) / GRID + 2
        val gx = FloatArray(gw * gh)
        val gy = FloatArray(gw * gh)
        for (j in 0 until gh) {
            for (i in 0 until gw) {
                val d = field.at((box.left + i * GRID).toFloat(), (box.top + j * GRID).toFloat())
                gx[j * gw + i] = d.x
                gy[j * gw + i] = d.y
            }
        }
        fun sample(g: FloatArray, x: Float, y: Float): Float {
            val fx = (x / GRID).coerceIn(0f, gw - 1.001f)
            val fy = (y / GRID).coerceIn(0f, gh - 1.001f)
            val i = fx.toInt()
            val j = fy.toInt()
            val tx = fx - i
            val ty = fy - j
            val a = g[j * gw + i] * (1 - tx) + g[j * gw + i + 1] * tx
            val b = g[(j + 1) * gw + i] * (1 - tx) + g[(j + 1) * gw + i + 1] * tx
            return a * (1 - ty) + b * ty
        }
        val out = IntArray(w * h)
        for (y in 0 until h) {
            for (x in 0 until w) {
                var sx = x.toFloat()
                var sy = y.toFloat()
                for (k in 0 until ITERATIONS) {
                    val dx = sample(gx, sx, sy)
                    val dy = sample(gy, sx, sy)
                    sx = x - dx
                    sy = y - dy
                }
                out[y * w + x] = bilinear(pixels, w, h, sx, sy)
            }
        }
        return out
    }

    /** ARGB at (x, y), clamped to the image. */
    internal fun bilinear(p: IntArray, w: Int, h: Int, x: Float, y: Float): Int {
        val cx = x.coerceIn(0f, w - 1f)
        val cy = y.coerceIn(0f, h - 1f)
        val x0 = cx.toInt()
        val y0 = cy.toInt()
        val x1 = min(x0 + 1, w - 1)
        val y1 = min(y0 + 1, h - 1)
        val tx = cx - x0
        val ty = cy - y0
        val a = p[y0 * w + x0]
        val b = p[y0 * w + x1]
        val c = p[y1 * w + x0]
        val d = p[y1 * w + x1]
        var result = 0xFF shl 24
        for (shift in intArrayOf(16, 8, 0)) {
            val top = ((a shr shift) and 0xFF) * (1 - tx) + ((b shr shift) and 0xFF) * tx
            val bottom = ((c shr shift) and 0xFF) * (1 - tx) + ((d shr shift) and 0xFF) * tx
            val v = (top * (1 - ty) + bottom * ty + 0.5f).toInt().coerceIn(0, 255)
            result = result or (v shl shift)
        }
        return result
    }
}

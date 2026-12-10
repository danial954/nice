package app.nice.face.geometry.library

import app.nice.face.geometry.profile.PixelBox
import app.nice.face.geometry.template.Planes
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * The pixel side of the "make it real" step (pure): where the image model may draw, which square
 * of the photo is sent to it, and how its answer is put back (as `tools/lab/realism/ai_probe.py`).
 */
object LibraryComposite {
    /** Side of the square sent to the model, as a multiple of the mask's longer side. */
    private const val CROP_FACTOR = 2.2f

    /** Margin around the nose's silhouette, as a share of the nose length. */
    private const val GROW = 0.015f
    private const val FEATHER = 0.012f
    private const val ALIGN_RANGE = 8

    /**
     * The edit mask over [fit]'s box (1 = may be repainted): the library nose's silhouette
     * ([noseAlpha], box-sized), the old nose base under it (front), slightly grown, and never
     * beyond the person's outline (profile).
     */
    fun mask(noseAlpha: FloatArray, fit: LibraryFit): FloatArray {
        val box = fit.box
        val w = box.width
        val h = box.height
        require(noseAlpha.size == w * h) { "Alpha does not match the box" }
        val m = FloatArray(w * h) { if (noseAlpha[it] > 0.5f) 1f else 0f }
        if (fit.cover.size >= 3) {
            Planes.fillConvexHull(m, w, h, fit.cover.map { (it.x - box.left).toInt() to (it.y - box.top).toInt() }, 1f)
        }
        val k = max(3, (GROW * fit.noseLength).roundToInt() * 2 + 1)
        val grown = Planes.dilate(m, w, h, k)
        val sx = fit.silhouetteX
        val sy = fit.silhouetteY
        if (sx != null && sy != null) {
            val person = Planes.fillPolygon(
                FloatArray(sx.size) { sx[it] - box.left },
                FloatArray(sy.size) { sy[it] - box.top },
                w,
                h,
            )
            val inside = Planes.dilate(person, w, h, 5)
            for (i in grown.indices) grown[i] = min(grown[i], inside[i])
        }
        return grown
    }

    /** The square of the photo (size [width] × [height]) around the mask that is sent to the model. */
    fun cropSquare(mask: FloatArray, box: PixelBox, width: Int, height: Int): PixelBox? {
        var x0 = Int.MAX_VALUE
        var y0 = Int.MAX_VALUE
        var x1 = -1
        var y1 = -1
        for (y in 0 until box.height) {
            for (x in 0 until box.width) {
                if (mask[y * box.width + x] > 0.5f) {
                    x0 = min(x0, x); x1 = max(x1, x)
                    y0 = min(y0, y); y1 = max(y1, y)
                }
            }
        }
        if (x1 < 0) return null
        val cx = box.left + (x0 + x1) / 2f
        val cy = box.top + (y0 + y1) / 2f
        val side = min((max(x1 - x0, y1 - y0) * CROP_FACTOR).toInt(), min(width, height))
        val left = (cx - side / 2f).toInt().coerceIn(0, width - side)
        val top = (cy - side / 2f).toInt().coerceIn(0, height - side)
        return PixelBox(left, top, left + side, top + side)
    }

    /**
     * The model's [answer] put onto [base] (both [side] × [side] ARGB) inside the feathered
     * [mask] only. The model redraws the whole square slightly shifted, so it is first moved by
     * the small translation that best matches [base] outside the mask.
     */
    fun compose(base: IntArray, answer: IntArray, mask: FloatArray, side: Int): IntArray {
        require(base.size == side * side && answer.size == base.size && mask.size == base.size)
        val (dx, dy) = shift(base, answer, mask, side)
        val feather = Planes.blur(mask, side, side, max(1f, FEATHER * side))
        val out = base.copyOf()
        for (y in 0 until side) {
            for (x in 0 until side) {
                val i = y * side + x
                val a = feather[i].coerceIn(0f, 1f)
                if (a <= 0.003f) continue
                val j = (y + dy).coerceIn(0, side - 1) * side + (x + dx).coerceIn(0, side - 1)
                var px = 0xFF shl 24
                for (s in intArrayOf(16, 8, 0)) {
                    val v = ((base[i] shr s) and 0xFF) * (1 - a) + ((answer[j] shr s) and 0xFF) * a
                    px = px or ((v + 0.5f).toInt().coerceIn(0, 255) shl s)
                }
                out[i] = px
            }
        }
        return out
    }

    /** (dx, dy) with answer(x + dx, y + dy) ≈ base(x, y) outside the mask. */
    internal fun shift(base: IntArray, answer: IntArray, mask: FloatArray, side: Int): Pair<Int, Int> {
        val step = max(1, side / 160)
        var best = 0 to 0
        var bestError = Float.MAX_VALUE
        for (dy in -ALIGN_RANGE..ALIGN_RANGE) {
            for (dx in -ALIGN_RANGE..ALIGN_RANGE) {
                var error = 0f
                var count = 0
                var y = ALIGN_RANGE
                while (y < side - ALIGN_RANGE) {
                    var x = ALIGN_RANGE
                    while (x < side - ALIGN_RANGE) {
                        val i = y * side + x
                        if (mask[i] <= 0f) {
                            val a = base[i]
                            val b = answer[(y + dy) * side + x + dx]
                            error += abs(((a shr 8) and 0xFF) - ((b shr 8) and 0xFF))
                            count++
                        }
                        x += step
                    }
                    y += step
                }
                if (count == 0) continue
                // A tiny preference for no shift settles flat areas.
                val e = error / count + 0.01f * (abs(dx) + abs(dy))
                if (e < bestError) {
                    bestError = e
                    best = dx to dy
                }
            }
        }
        return best
    }
}

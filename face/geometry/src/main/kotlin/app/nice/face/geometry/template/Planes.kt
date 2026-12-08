package app.nice.face.geometry.template

import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Image operations of the template method on float planes (row-major, one value per pixel),
 * matching the OpenCV calls of the lab (`tools/lab/nose_relight`).
 */
internal object Planes {
    /** Gaussian blur, OpenCV's kernel for float images (radius round(4σ)), border reflect-101. */
    fun blur(src: FloatArray, w: Int, h: Int, sigma: Float): FloatArray {
        if (sigma <= 0f) return src.copyOf()
        val r = max(1, (4 * sigma).roundToInt())
        val k = FloatArray(2 * r + 1) { i -> val t = (i - r) / sigma; exp(-0.5f * t * t) }
        val sum = k.sum()
        for (i in k.indices) k[i] /= sum
        // horizontal: each row padded by reflection, then the symmetric kernel
        val tmp = FloatArray(src.size)
        val pad = FloatArray(w + 2 * r)
        for (y in 0 until h) {
            val row = y * w
            for (i in pad.indices) pad[i] = src[row + reflect(i - r, w)]
            for (x in 0 until w) {
                var s = k[r] * pad[x + r]
                for (i in 0 until r) s += k[i] * (pad[x + i] + pad[x + 2 * r - i])
                tmp[row + x] = s
            }
        }
        // vertical: whole rows at a time (cache friendly)
        val out = FloatArray(src.size)
        for (y in 0 until h) {
            val o = y * w
            for (i in 0..2 * r) {
                val ki = k[i]
                val srcRow = reflect(y + i - r, h) * w
                for (x in 0 until w) out[o + x] += ki * tmp[srcRow + x]
            }
        }
        return out
    }

    /** OpenCV BORDER_REFLECT_101. */
    fun reflect(i: Int, n: Int): Int {
        if (n == 1) return 0
        var j = i
        while (j < 0 || j >= n) j = if (j < 0) -j else 2 * n - 2 - j
        return j
    }

    /** Maximum over a k×k window (anchor k/2; pixels outside the image are ignored). */
    fun dilate(src: FloatArray, w: Int, h: Int, k: Int): FloatArray = morph(src, w, h, k, true)

    /** Minimum over a k×k window (anchor k/2; pixels outside the image are ignored). */
    fun erode(src: FloatArray, w: Int, h: Int, k: Int): FloatArray = morph(src, w, h, k, false)

    private fun morph(src: FloatArray, w: Int, h: Int, k: Int, max: Boolean): FloatArray {
        val a = k / 2
        val b = k - 1 - a
        val tmp = FloatArray(src.size)
        for (y in 0 until h) for (x in 0 until w) {
            var m = if (max) Float.NEGATIVE_INFINITY else Float.POSITIVE_INFINITY
            for (xx in max(0, x - a)..min(w - 1, x + b)) {
                val v = src[y * w + xx]
                m = if (max) max(m, v) else min(m, v)
            }
            tmp[y * w + x] = m
        }
        val out = FloatArray(src.size)
        for (y in 0 until h) for (x in 0 until w) {
            var m = if (max) Float.NEGATIVE_INFINITY else Float.POSITIVE_INFINITY
            for (yy in max(0, y - a)..min(h - 1, y + b)) {
                val v = tmp[yy * w + x]
                m = if (max) max(m, v) else min(m, v)
            }
            out[y * w + x] = m
        }
        return out
    }

    /** Bilinear sample with a zero border (OpenCV remap, INTER_LINEAR, BORDER_CONSTANT 0). */
    fun sample(src: FloatArray, w: Int, h: Int, x: Float, y: Float): Float {
        val x0 = floor(x).toInt()
        val y0 = floor(y).toInt()
        val fx = x - x0
        val fy = y - y0
        fun px(xx: Int, yy: Int) = if (xx < 0 || yy < 0 || xx >= w || yy >= h) 0f else src[yy * w + xx]
        val a = px(x0, y0) * (1 - fx) + px(x0 + 1, y0) * fx
        val b = px(x0, y0 + 1) * (1 - fx) + px(x0 + 1, y0 + 1) * fx
        return a * (1 - fy) + b * fy
    }

    /** src sampled at every (sx, sy). */
    fun remap(src: FloatArray, w: Int, h: Int, sx: FloatArray, sy: FloatArray): FloatArray =
        FloatArray(w * h) { i -> sample(src, w, h, sx[i], sy[i]) }

    /**
     * Inverse of a forward displacement field (dx, dy): the source position s(p) with
     * s + d(s) = p, by fixed-point iteration (lab: `relight.invert`; sy uses the updated sx).
     */
    fun invert(dx: FloatArray, dy: FloatArray, w: Int, h: Int, iterations: Int): Pair<FloatArray, FloatArray> {
        val sx = FloatArray(w * h) { (it % w).toFloat() }
        val sy = FloatArray(w * h) { (it / w).toFloat() }
        repeat(iterations) {
            for (i in sx.indices) sx[i] = (i % w) - sample(dx, w, h, sx[i], sy[i])
            for (i in sy.indices) sy[i] = (i / w) - sample(dy, w, h, sx[i], sy[i])
        }
        return sx to sy
    }

    /**
     * Euclidean distance of every pixel to the nearest pixel where [inside] is true
     * (0 inside; Felzenszwalb–Huttenlocher squared distance transform).
     */
    fun distanceTo(inside: BooleanArray, w: Int, h: Int): FloatArray {
        // "infinite" squared distance: larger than any real one, small enough to stay exact in
        // double precision when q² is added
        val far = 1e12
        val g = DoubleArray(w * h) { if (inside[it]) 0.0 else far }
        val m = max(w, h)
        val f = DoubleArray(m)
        val d = DoubleArray(m)
        val v = IntArray(m)
        val z = DoubleArray(m + 1)
        fun pass(n: Int) {
            var k = 0
            v[0] = 0; z[0] = Double.NEGATIVE_INFINITY; z[1] = Double.POSITIVE_INFINITY
            for (q in 1 until n) {
                var s = ((f[q] + q.toDouble() * q) - (f[v[k]] + v[k].toDouble() * v[k])) / (2.0 * q - 2.0 * v[k])
                while (s <= z[k]) {
                    k--
                    s = ((f[q] + q.toDouble() * q) - (f[v[k]] + v[k].toDouble() * v[k])) / (2.0 * q - 2.0 * v[k])
                }
                k++
                v[k] = q; z[k] = s; z[k + 1] = Double.POSITIVE_INFINITY
            }
            k = 0
            for (q in 0 until n) {
                while (z[k + 1] < q) k++
                val dq = (q - v[k]).toDouble()
                d[q] = dq * dq + f[v[k]]
            }
        }
        for (x in 0 until w) {
            for (y in 0 until h) f[y] = g[y * w + x]
            pass(h)
            for (y in 0 until h) g[y * w + x] = d[y]
        }
        val out = FloatArray(w * h)
        for (y in 0 until h) {
            for (x in 0 until w) f[x] = g[y * w + x]
            pass(w)
            for (x in 0 until w) out[y * w + x] = sqrt(d[x]).toFloat()
        }
        return out
    }

    /** Fills the convex hull of [points] (x, y pairs; truncated to integers as the lab does) with [value]. */
    fun fillConvexHull(dst: FloatArray, w: Int, h: Int, points: List<Pair<Int, Int>>, value: Float) {
        val hull = convexHull(points.distinct())
        if (hull.size < 3) return
        val y0 = max(0, hull.minOf { it.second })
        val y1 = min(h - 1, hull.maxOf { it.second })
        for (y in y0..y1) {
            var lo = Float.MAX_VALUE
            var hi = -Float.MAX_VALUE
            for (i in hull.indices) {
                val (ax, ay) = hull[i]
                val (bx, by) = hull[(i + 1) % hull.size]
                if (ay == by) {
                    if (ay == y) { lo = min(lo, min(ax, bx).toFloat()); hi = max(hi, max(ax, bx).toFloat()) }
                    continue
                }
                if (y < min(ay, by) || y > max(ay, by)) continue
                val x = ax + (bx - ax) * (y - ay).toFloat() / (by - ay)
                lo = min(lo, x); hi = max(hi, x)
            }
            if (lo > hi) continue
            for (x in max(0, floor(lo).toInt())..min(w - 1, floor(hi + 0.5f).toInt())) dst[y * w + x] = value
        }
    }

    /** Andrew's monotone chain; counter-clockwise, no repeated end point. */
    private fun convexHull(p: List<Pair<Int, Int>>): List<Pair<Int, Int>> {
        if (p.size < 3) return p
        val s = p.sortedWith(compareBy({ it.first }, { it.second }))
        fun cross(o: Pair<Int, Int>, a: Pair<Int, Int>, b: Pair<Int, Int>) =
            (a.first - o.first).toLong() * (b.second - o.second) - (a.second - o.second).toLong() * (b.first - o.first)
        val lower = ArrayList<Pair<Int, Int>>()
        for (q in s) {
            while (lower.size >= 2 && cross(lower[lower.size - 2], lower.last(), q) <= 0) lower.removeAt(lower.size - 1)
            lower.add(q)
        }
        val upper = ArrayList<Pair<Int, Int>>()
        for (q in s.asReversed()) {
            while (upper.size >= 2 && cross(upper[upper.size - 2], upper.last(), q) <= 0) upper.removeAt(upper.size - 1)
            upper.add(q)
        }
        return lower.dropLast(1) + upper.dropLast(1)
    }

    /** Fills a closed polygon (x, y in pixels) with 1 (even–odd rule, pixel centres at integers). */
    fun fillPolygon(xs: FloatArray, ys: FloatArray, w: Int, h: Int): FloatArray {
        val out = FloatArray(w * h)
        val n = xs.size
        val cross = FloatArray(n)
        for (y in 0 until h) {
            var c = 0
            for (i in 0 until n) {
                val j = (i + 1) % n
                val ay = ys[i]; val by = ys[j]
                if ((ay <= y && by > y) || (by <= y && ay > y)) {
                    cross[c++] = xs[i] + (y - ay) / (by - ay) * (xs[j] - xs[i])
                }
            }
            java.util.Arrays.sort(cross, 0, c)
            var k = 0
            while (k + 1 < c) {
                val x0 = max(0, kotlin.math.ceil(cross[k]).toInt())
                val x1 = min(w - 1, floor(cross[k + 1]).toInt())
                for (x in x0..x1) out[y * w + x] = 1f
                k += 2
            }
        }
        return out
    }

    fun smoothstep(e0: Float, e1: Float, x: Float): Float {
        val t = ((x - e0) / (e1 - e0)).coerceIn(0f, 1f)
        return t * t * (3 - 2 * t)
    }

    fun band(x: Float, a: Float, b: Float, soft: Float): Float = smoothstep(a - soft, a, x) * (1 - smoothstep(b, b + soft, x))

    /** NumPy's default (linear) percentile of [v]. */
    fun percentile(v: FloatArray, q: Float): Float {
        if (v.isEmpty()) return 0f
        val s = v.sortedArray()
        val pos = q / 100f * (s.size - 1)
        val i = floor(pos).toInt().coerceIn(0, s.size - 1)
        val j = min(i + 1, s.size - 1)
        return s[i] + (s[j] - s[i]) * (pos - i)
    }
}

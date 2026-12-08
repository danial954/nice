package app.nice.face.geometry.template

import kotlin.math.hypot
import kotlin.math.sqrt
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class PlanesTest {
    @Test
    fun blurKeepsAConstantAndTheMass() {
        val w = 40
        val h = 30
        val c = Planes.blur(FloatArray(w * h) { 0.7f }, w, h, 3f)
        for (v in c) assertEquals(0.7f, v, 1e-5f)
        val dot = FloatArray(w * h).also { it[15 * w + 20] = 1f }
        val b = Planes.blur(dot, w, h, 2f)
        assertEquals(1f, b.sum(), 1e-4f)
        assertTrue(b[15 * w + 20] > b[15 * w + 22] && b[15 * w + 22] > b[15 * w + 25])
    }

    @Test
    fun morphologyGrowsAndShrinks() {
        val w = 9
        val m = FloatArray(w * w).also { it[4 * w + 4] = 1f }
        val d = Planes.dilate(m, w, w, 3)
        assertEquals(9f, d.sum())
        assertEquals(0f, Planes.erode(d, w, w, 3).sum() - 1f)
    }

    @Test
    fun distanceTransformIsEuclidean() {
        val w = 50
        val h = 40
        val inside = BooleanArray(w * h).also { it[10 * w + 10] = true; it[30 * w + 40] = true }
        val d = Planes.distanceTo(inside, w, h)
        for (y in 0 until h) for (x in 0 until w) {
            val e = minOf(hypot(x - 10f, y - 10f), hypot(x - 40f, y - 30f))
            assertEquals(e, d[y * w + x], 1e-3f)
        }
    }

    @Test
    fun invertingAShiftGivesTheSourcePositions() {
        val w = 60
        val h = 50
        // a smooth bump moving pixels right by up to 4 px
        val dx = FloatArray(w * h) { i -> val x = i % w; val y = i / w; 4f * kotlin.math.exp(-((x - 30f) * (x - 30f) + (y - 25f) * (y - 25f)) / 200f) }
        val dy = FloatArray(w * h)
        val (sx, sy) = Planes.invert(dx, dy, w, h, 25)
        for (y in 5 until h - 5) for (x in 5 until w - 5) {
            val i = y * w + x
            // s + d(s) = p
            assertEquals(x.toFloat(), sx[i] + Planes.sample(dx, w, h, sx[i], sy[i]), 1e-2f)
            assertEquals(y.toFloat(), sy[i], 1e-4f)
        }
    }

    @Test
    fun polygonsAndHullsFill() {
        val w = 30
        val sq = Planes.fillPolygon(floatArrayOf(5f, 25f, 25f, 5f), floatArrayOf(5f, 5f, 15f, 15f), w, w)
        assertEquals(20f * 10f, sq.sum(), 21f)
        val m = FloatArray(w * w) { 1f }
        Planes.fillConvexHull(m, w, w, listOf(10 to 10, 20 to 10, 15 to 20, 15 to 12), 0f)
        assertEquals(0f, m[14 * w + 15])
        assertEquals(1f, m[2 * w + 2])
    }

    @Test
    fun percentileMatchesNumpy() {
        val v = floatArrayOf(1f, 2f, 3f, 4f, 10f)
        assertEquals(7.6f, Planes.percentile(v, 90f), 1e-5f) // numpy.percentile([1,2,3,4,10], 90)
        assertEquals(3f, Planes.percentile(v, 50f), 1e-6f)
    }

    @Test
    fun splatKeepsTheFrontSurface() {
        val w = 40
        val h = 40
        // two parallel grids of vertices, the near one (z = 10) covering the middle only
        val pos = ArrayList<Float>()
        val attr = ArrayList<Float>()
        for (y in 0..78) for (x in 0..78) {
            pos += listOf(x * 0.5f, y * 0.5f, 0f); attr += 1f
        }
        for (y in 20..60) for (x in 20..60) {
            pos += listOf(x * 0.5f, y * 0.5f, 10f); attr += 5f
        }
        val p = pos.toFloatArray()
        val s = Splat.splat(p, attr.toFloatArray(), 1, w, h, BooleanArray(p.size / 3) { true })
        assertEquals(5f, s.values[0][20 * w + 20], 1e-4f)
        assertEquals(1f, s.values[0][3 * w + 3], 1e-4f)
        assertTrue(s.covered[3 * w + 3])
    }

    @Test
    fun lightFitRecoversSphericalHarmonics() {
        val coef = arrayOf(
            doubleArrayOf(0.5, 0.1, -0.2, 0.3, 0.02, 0.05, -0.03, 0.01, 0.04),
            doubleArrayOf(0.4, 0.1, -0.1, 0.25, 0.0, 0.04, -0.02, 0.01, 0.03),
            doubleArrayOf(0.3, 0.05, -0.1, 0.2, 0.01, 0.03, -0.02, 0.0, 0.02),
        )
        val truth = ShLight(coef)
        val n = 4000
        val rnd = java.util.Random(7)
        val nx = FloatArray(n); val ny = FloatArray(n); val nz = FloatArray(n)
        val values = Array(3) { FloatArray(n) }
        for (i in 0 until n) {
            val x = rnd.nextFloat() * 2 - 1
            val y = rnd.nextFloat() * 2 - 1
            val z = sqrt(maxOf(0f, 1 - x * x - y * y)) // hemisphere towards the camera
            val l = sqrt(x * x + y * y + z * z)
            nx[i] = x / l; ny[i] = y / l; nz[i] = z / l
            for (c in 0 until 3) values[c][i] = truth.shade(c, nx[i], ny[i], nz[i]) + (rnd.nextFloat() - 0.5f) * 1e-3f
        }
        // a few outliers (specular highlights) the trimmed fit ignores
        for (i in 0 until 100) for (c in 0 until 3) values[c][i] += 0.8f
        val fit = assertNotNull(ShLight.fit(nx, ny, nz, values, BooleanArray(n) { true }, 85f))
        for (i in 200 until n step 37) {
            assertEquals(truth.brightness(nx[i], ny[i], nz[i]), fit.brightness(nx[i], ny[i], nz[i]), 5e-3f)
        }
    }
}

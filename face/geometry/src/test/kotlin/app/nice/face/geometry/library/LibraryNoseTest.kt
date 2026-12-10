package app.nice.face.geometry.library

import app.nice.face.geometry.Vec2
import app.nice.face.geometry.profile.PixelBox
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class LibraryNoseTest {
    private val nose = LibraryNose(
        id = "test",
        outlineZ = floatArrayOf(0f, 0.1f, 0f),
        outlineY = floatArrayOf(0.3f, 0.1f, 0f),
        tipIndex = 1,
        nasionY = 0.3f,
        subnasaleY = 0f,
        halfWidthT = floatArrayOf(0f, 0.5f, 1f),
        halfWidth = floatArrayOf(0.09f, 0.05f, 0.03f),
        pixelsPerUnit = 900f,
        frontOriginX = 0f,
        frontOriginY = 0f,
        sideOriginX = 0f,
        sideOriginY = 0f,
    )

    @Test
    fun halfWidthInterpolatesAndClamps() {
        assertEquals(0.09f, nose.halfWidthAt(-1f))
        assertEquals(0.07f, nose.halfWidthAt(0.25f), 1e-6f)
        assertEquals(0.03f, nose.halfWidthAt(2f))
    }

    @Test
    fun fieldMovesControlPointsAndPinsAnchors() {
        val field = RbfField(
            listOf(Vec2(50f, 50f), Vec2(150f, 50f)),
            listOf(Vec2(8f, -4f), Vec2(0f, 0f)),
            sigma = 25f,
            lambda = 1e-4,
        )
        val moved = field.at(50f, 50f)
        assertTrue(abs(moved.x - 8f) < 0.1f && abs(moved.y + 4f) < 0.1f)
        val pinned = field.at(150f, 50f)
        assertTrue(abs(pinned.x) < 0.1f && abs(pinned.y) < 0.1f)
        val far = field.at(1000f, 1000f)
        assertEquals(0f, far.x)
        assertEquals(0f, far.y)
    }

    @Test
    fun zeroFieldLeavesPixelsUnchanged() {
        val box = PixelBox(0, 0, 16, 12)
        val pixels = IntArray(16 * 12) { (0xFF shl 24) or (it * 997 and 0xFFFFFF) }
        val field = RbfField(listOf(Vec2(8f, 6f)), listOf(Vec2(0f, 0f)), sigma = 5f, lambda = 1e-3)
        assertTrue(FieldWarp.warp(pixels, box, field).contentEquals(pixels))
    }

    @Test
    fun warpMovesAPixelAlongTheField() {
        val size = 64
        val box = PixelBox(0, 0, size, size)
        // A vertical white line at x = 28 on black, pushed 6 px to the right.
        val pixels = IntArray(size * size) { if (it % size in 27..29) -1 else (0xFF shl 24) }
        val field = RbfField(listOf(Vec2(28f, 32f)), listOf(Vec2(6f, 0f)), sigma = 20f, lambda = 1e-6)
        val out = FieldWarp.warp(pixels, box, field)
        assertEquals(255, out[32 * size + 34] and 0xFF)
    }

    @Test
    fun resampleKeepsTheEnds() {
        val line = listOf(Vec2(0f, 0f), Vec2(10f, 0f), Vec2(10f, 10f))
        val out = LibraryFitter.resample(line, 5)
        assertEquals(5, out.size)
        assertEquals(0f, out.first().x)
        assertEquals(10f, out.last().y, 1e-4f)
        assertEquals(10f, out[2].x, 1e-4f)
    }

    @Test
    fun frontNoseLeansWithTheHead() {
        val angle = (10.0 * Math.PI / 180.0)
        val lm = FloatArray(478 * 3)
        // The same wide nose, turned 10° clockwise around (200, 175).
        fun set(i: Int, x: Float, y: Float) {
            val dx = x - 200f
            val dy = y - 175f
            lm[i * 3] = (200 + dx * cos(angle) - dy * sin(angle)).toFloat()
            lm[i * 3 + 1] = (175 + dx * sin(angle) + dy * cos(angle)).toFloat()
        }
        for (i in 0 until 478) set(i, 200f, 175f)
        set(168, 200f, 100f)
        set(2, 200f, 250f)
        val edges = listOf(188 to 412, 236 to 456, 198 to 420, 131 to 360, 49 to 279, 129 to 358)
        edges.forEachIndexed { k, (l, r) ->
            set(l, 120f, 130f + k * 20f)
            set(r, 280f, 130f + k * 20f)
        }
        val fit = LibraryFitter.front(lm, nose, 400, 400)!!
        assertEquals(angle.toFloat(), fit.roll, 1e-3f)
        // The mesh's subnasale lands on the photo's, and its nasion on the photo's nasion.
        val sn = fit.map.map(nose.frontOriginX, nose.frontOriginY - nose.subnasaleY * nose.pixelsPerUnit)
        assertEquals(lm[2 * 3], sn.x, 0.01f)
        assertEquals(lm[2 * 3 + 1], sn.y, 0.01f)
        val na = fit.map.map(nose.frontOriginX, nose.frontOriginY - nose.nasionY * nose.pixelsPerUnit)
        assertEquals(lm[168 * 3], na.x, 0.01f)
        assertEquals(lm[168 * 3 + 1], na.y, 0.01f)
    }

    @Test
    fun frontFitNarrowsAWideNose() {
        // Only the points the fitter reads matter; the rest sit at the centre.
        val lm = FloatArray(478 * 3) { if (it % 3 == 0) 200f else if (it % 3 == 1) 250f else 0f }
        fun set(i: Int, x: Float, y: Float) {
            lm[i * 3] = x
            lm[i * 3 + 1] = y
        }
        set(168, 200f, 100f)
        set(2, 200f, 250f)
        val edges = listOf(188 to 412, 236 to 456, 198 to 420, 131 to 360, 49 to 279, 129 to 358)
        edges.forEachIndexed { k, (l, r) ->
            val y = 130f + k * 20f
            set(l, 120f, y)
            set(r, 280f, y)
        }
        val fit = LibraryFitter.front(lm, nose, 400, 400)!!
        val left = fit.field.at(120f, 230f)
        val right = fit.field.at(280f, 230f)
        assertTrue(left.x > 5f, "left edge moves in: ${left.x}")
        assertTrue(right.x < -5f, "right edge moves in: ${right.x}")
    }
}

package app.nice.face.geometry.profile

import app.nice.face.geometry.Vec2
import kotlin.math.max
import kotlin.math.min
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * A synthetic head in profile (the schematic of the marking tool, ×4), filled with a skin colour
 * on a light wall. The mask is a blurred, slightly too large version of the true shape, as a
 * 256-px segmenter gives; the edge snap must bring the outline back onto the photo's edge.
 */
class ProfileAnalyzerTest {
    private val scale = 4f

    // Face side top → down, then neck and back of the head (schematic units, facing +x).
    private val anchors = listOf(
        118f to 6f, 136f to 50f, 138f to 72f, 132f to 92f, 149f to 119f, 171f to 141f, 163f to 152f,
        146f to 158f, 151f to 176f, 148f to 186f, 149f to 196f, 138f to 208f, 146f to 228f, 129f to 246f,
        100f to 254f, 92f to 290f, 55f to 290f, 48f to 230f, 36f to 170f, 34f to 110f, 44f to 55f, 70f to 18f,
    )
    private val truth = mapOf(
        ProfilePoint.NASION to Vec2(132f, 92f), ProfilePoint.PRONASALE to Vec2(171f, 141f),
        ProfilePoint.SUBNASALE to Vec2(146f, 158f), ProfilePoint.LABRALE_SUPERIUS to Vec2(151f, 176f),
        ProfilePoint.POGONION to Vec2(146f, 228f),
    ).mapValues { it.value * scale }

    private val width = 240 * scale.toInt()
    private val height = 270 * scale.toInt()

    private fun polygon(mirror: Boolean): List<Vec2> {
        val p = anchors.map { (x, y) -> Vec2((if (mirror) 240f - x else x) * scale, y * scale) }
        // Closed Catmull–Rom spline through the anchors.
        val out = ArrayList<Vec2>()
        for (i in p.indices) {
            val p0 = p[(i - 1 + p.size) % p.size]; val p1 = p[i]; val p2 = p[(i + 1) % p.size]; val p3 = p[(i + 2) % p.size]
            for (s in 0 until 16) {
                val t = s / 16f
                val t2 = t * t; val t3 = t2 * t
                out += (p1 * 2f + (p2 - p0) * t + (p0 * 2f - p1 * 5f + p2 * 4f - p3) * t2 + (p1 * 3f - p0 - p2 * 3f + p3) * t3) * 0.5f
            }
        }
        return out
    }

    private fun inside(poly: List<Vec2>, w: Int, h: Int): BooleanArray {
        val r = BooleanArray(w * h)
        val xs = ArrayList<Float>()
        for (y in 0 until h) {
            xs.clear()
            val cy = y.toFloat()
            for (i in poly.indices) {
                val a = poly[i]; val b = poly[(i + 1) % poly.size]
                if ((a.y <= cy && b.y > cy) || (b.y <= cy && a.y > cy)) xs += a.x + (cy - a.y) / (b.y - a.y) * (b.x - a.x)
            }
            xs.sort()
            for (k in 0 until xs.size - 1 step 2) for (x in max(0, xs[k].toInt() + 1)..min(w - 1, xs[k + 1].toInt())) r[y * w + x] = true
        }
        return r
    }

    private fun scene(mirror: Boolean): Pair<RgbImage, ProbabilityMask> {
        val inside = inside(polygon(mirror), width, height)
        val skin = floatArrayOf(205f, 160f, 135f)
        val wall = floatArrayOf(232f, 230f, 222f)
        val img = FloatArray(width * height * 3) { i -> if (inside[i / 3]) skin[i % 3] else wall[i % 3] }
        // Coarse mask: 4× box-downsampled, dilated by one cell, upsampled nearest.
        val cell = 4
        val cw = width / cell; val ch = height / cell
        val coarse = FloatArray(cw * ch) { k ->
            val cx = k % cw; val cy = k / cw
            var s = 0
            for (y in cy * cell until (cy + 1) * cell) for (x in cx * cell until (cx + 1) * cell) if (inside[y * width + x]) s++
            s / (cell * cell).toFloat()
        }
        val dilated = FloatArray(cw * ch) { k ->
            val cx = k % cw; val cy = k / cw
            var m = 0f
            for (dy in -1..1) for (dx in -1..1) {
                val x = (cx + dx).coerceIn(0, cw - 1); val y = (cy + dy).coerceIn(0, ch - 1)
                m = max(m, coarse[y * cw + x])
            }
            m
        }
        val mask = FloatArray(width * height) { i -> dilated[min(ch - 1, (i / width) / cell) * cw + min(cw - 1, (i % width) / cell)] }
        return RgbImage(width, height, img) to ProbabilityMask(width, height, mask)
    }

    @Test
    fun findsTheProfilePointsOnTheRealEdge() {
        val (image, mask) = scene(mirror = false)
        val result = assertNotNull(ProfileAnalyzer.analyze(image, mask))
        assertEquals(1f, result.facing)
        val nose = truth.getValue(ProfilePoint.PRONASALE).distanceTo(truth.getValue(ProfilePoint.NASION))
        val tolerance = mapOf(
            ProfilePoint.PRONASALE to 0.03f, ProfilePoint.SUBNASALE to 0.05f, ProfilePoint.NASION to 0.08f,
            ProfilePoint.LABRALE_SUPERIUS to 0.05f, ProfilePoint.POGONION to 0.06f,
        )
        for ((p, expected) in truth) {
            val found = assertNotNull(result[p], "$p not found")
            assertTrue(found.distanceTo(expected) / nose <= tolerance.getValue(p), "$p at $found, expected $expected")
        }
        assertNotNull(result[ProfilePoint.MENTON])
        assertNotNull(result[ProfilePoint.COLUMELLA])
    }

    @Test
    fun aMirroredProfileFacesTheOtherWay() {
        val (image, mask) = scene(mirror = true)
        val result = assertNotNull(ProfileAnalyzer.analyze(image, mask))
        assertEquals(-1f, result.facing)
        val tip = assertNotNull(result[ProfilePoint.PRONASALE])
        val expected = Vec2(240f * scale - truth.getValue(ProfilePoint.PRONASALE).x, truth.getValue(ProfilePoint.PRONASALE).y)
        assertTrue(tip.distanceTo(expected) < 0.03f * 250f, "tip at $tip, expected $expected")
    }

    @Test
    fun theEdgeSnapPullsTheCoarseMaskOntoThePhoto() {
        val (image, mask) = scene(mirror = false)
        val outline = assertNotNull(ProfileOutline.trace(image, mask))
        val inside = inside(polygon(false), width, height)
        // Every outline point (off the crop border) lies within 2 px of a skin/wall boundary.
        var far = 0
        for (i in 0 until outline.size) {
            if (outline.onBorder[i]) continue
            val x = outline.x[i].toInt(); val y = outline.y[i].toInt()
            var edge = false
            for (dy in -2..2) for (dx in -2..2) {
                val a = (y + dy).coerceIn(0, height - 1) * width + (x + dx).coerceIn(0, width - 1)
                val b = (y + dy).coerceIn(0, height - 1) * width + (x + dx + 1).coerceIn(0, width - 1)
                val c = (y + dy + 1).coerceIn(0, height - 1) * width + (x + dx).coerceIn(0, width - 1)
                if (inside[a] != inside[b] || inside[a] != inside[c]) edge = true
            }
            if (!edge) far++
        }
        assertTrue(far < outline.size / 50, "$far of ${outline.size} outline points are off the edge, e.g. " +
            (0 until outline.size).filter { !outline.onBorder[it] }.take(0).toString())
    }

    @Test
    fun headBoxCoversTheHeadFromTheCrown() {
        val (_, mask) = scene(mirror = false)
        val box = assertNotNull(ProfileAnalyzer.headBox(mask))
        assertTrue(box.top <= 6 * scale.toInt())
        assertTrue(box.left <= (40 * scale).toInt() && box.right >= (171 * scale).toInt(), "box $box")
    }

    @Test
    fun emptyMaskGivesNothing() {
        val img = RgbImage(50, 50, FloatArray(50 * 50 * 3))
        assertNull(ProfileAnalyzer.analyze(img, ProbabilityMask(50, 50, FloatArray(2500))))
        assertNull(ProfileAnalyzer.headBox(ProbabilityMask(50, 50, FloatArray(2500))))
    }

    /** Face-side chain (top → down) sampled about every pixel, straight between anchors. */
    private fun chain(): Pair<FloatArray, FloatArray> {
        val face = anchors.take(15).map { (x, y) -> Vec2(x * scale, y * scale) }
        val xs = ArrayList<Float>(); val ys = ArrayList<Float>()
        for (i in 0 until face.size - 1) {
            val a = face[i]; val b = face[i + 1]
            val steps = max(1, a.distanceTo(b).toInt())
            for (k in 0 until steps) { val t = k / steps.toFloat(); xs += a.x + (b.x - a.x) * t; ys += a.y + (b.y - a.y) * t }
        }
        return xs.toFloatArray() to ys.toFloatArray()
    }

    @Test
    fun implausibleLowerFaceIsDroppedNotGuessed() {
        // A "chin" 2.5 nose lengths below the lip (the collar joined the outline) is dropped with
        // the menton below it; a columella beyond the subnasale range drops the whole lower face.
        val n = Vec2(0f, 0f); val prn = Vec2(30f, 50f)
        val base = mapOf(
            ProfilePoint.NASION to n, ProfilePoint.PRONASALE to prn, ProfilePoint.COLUMELLA to Vec2(26f, 58f),
            ProfilePoint.SUBNASALE to Vec2(15f, 62f), ProfilePoint.LABRALE_SUPERIUS to Vec2(18f, 75f),
            ProfilePoint.POGONION to Vec2(14f, 115f), ProfilePoint.MENTON to Vec2(4f, 128f),
        )
        assertEquals(base.keys, ProfilePoints.plausible(base).keys)
        val collar = ProfilePoints.plausible(base + (ProfilePoint.POGONION to Vec2(14f, 75f + 2.5f * 58f)))
        assertNull(collar[ProfilePoint.POGONION])
        assertNull(collar[ProfilePoint.MENTON])
        assertNotNull(collar[ProfilePoint.SUBNASALE])
        val lost = ProfilePoints.plausible(base + (ProfilePoint.COLUMELLA to Vec2(30f, 100f)))
        assertTrue(lost.keys.none { it in setOf(ProfilePoint.COLUMELLA, ProfilePoint.SUBNASALE, ProfilePoint.POGONION) })
        assertNotNull(lost[ProfilePoint.PRONASALE])
    }

    @Test
    fun aPlausibleChainKeepsTheLowerFace() {
        val (x, y) = chain()
        val result = ProfilePoints.find(x, y, 1f)
        assertNotNull(result[ProfilePoint.SUBNASALE])
        assertNotNull(result[ProfilePoint.POGONION])
    }
}

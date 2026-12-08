package app.nice.face.geometry.template

import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class TemplateFitTest {
    private val template = TemplateTestData.template

    @Test
    fun theAssetIsTheVisibleMpfbFaceWithItsLandmarks() {
        assertEquals(36726, template.vertexCount)
        assertEquals(NoseLandmarks.FACE_POINTS, template.landmarkUsable.size)
        assertEquals(31, template.sidePoints)
        assertEquals(465, template.landmarkUsable.count { it })
        for (i in listOf(NoseLandmarks.NASION, NoseLandmarks.PRONASALE, NoseLandmarks.SUBNASALE, NoseLandmarks.ALAR_LEFT, NoseLandmarks.ALAR_RIGHT)) {
            assertTrue(template.landmarkUsable[i], "landmark $i")
        }
        val n = template.landmark(NoseLandmarks.NASION)
        val tip = template.landmark(NoseLandmarks.PRONASALE)
        val sn = template.landmark(NoseLandmarks.SUBNASALE)
        // image-like axes: y down, z towards the camera; an adult nose of about 4 cm
        assertTrue(n.y < tip.y && tip.y < sn.y)
        assertTrue(tip.z > n.z && tip.z > sn.z)
        assertTrue((sn.y - n.y) in 0.03f..0.06f)
        // the side outline starts at the nasion and ends at the subnasale, tip in front
        val k = template.sidePoints / 2
        assertTrue(abs(template.side[0] - n.z) < 0.002f && abs(template.side[1] - n.y) < 0.002f)
        val last = template.sidePoints - 1
        assertTrue(abs(template.side[last * 2] - sn.z) < 0.002f && abs(template.side[last * 2 + 1] - sn.y) < 0.002f)
        assertTrue(template.side[k * 2] > template.side[0] && template.side[k * 2] > template.side[last * 2])
    }

    /** Template landmarks under a known affine map (pixels; depth towards the camera). */
    private fun mapped(angle: Float, scale: Float, tx: Float, ty: Float): Pair<FloatArray, (Float, Float, Float) -> Triple<Float, Float, Float>> {
        val c = cos(angle)
        val s = sin(angle)
        val f = { x: Float, y: Float, z: Float -> Triple(scale * (c * x - s * y) + tx, scale * (s * x + c * y) + ty, scale * z) }
        val lm = FloatArray(NoseLandmarks.FACE_POINTS * 3)
        for (i in 0 until NoseLandmarks.FACE_POINTS) {
            val (x, y, z) = f(template.landmarks[i * 3], template.landmarks[i * 3 + 1], template.landmarks[i * 3 + 2])
            lm[i * 3] = x; lm[i * 3 + 1] = y; lm[i * 3 + 2] = z
        }
        return lm to f
    }

    @Test
    fun frontFitRecoversAKnownPlacement() {
        val (lm, f) = mapped(0.1f, 3700f, 450f, 600f)
        val fit = assertNotNull(FrontFit.fit(template, lm))
        assertEquals(3700f, fit.scale, 1f)
        val placed = fit.place(template.vertices)
        for (v in 0 until template.vertexCount step 97) {
            val (x, y, z) = f(template.vertices[v * 3], template.vertices[v * 3 + 1], template.vertices[v * 3 + 2])
            assertEquals(x, placed[v * 3], 0.05f)
            assertEquals(y, placed[v * 3 + 1], 0.05f)
            assertEquals(z, placed[v * 3 + 2], 0.05f)
        }
    }

    /** Landmarks of a real face deviate from the template by several pixels (lab: median ~12 px). */
    private fun noisy(lm: FloatArray, seed: Long): FloatArray {
        val rnd = java.util.Random(seed)
        return FloatArray(lm.size) { lm[it] + (rnd.nextFloat() - 0.5f) * 16f }
    }

    @Test
    fun frontFitFollowsLocalShape() {
        val (lm, _) = mapped(0f, 3700f, 450f, 600f)
        val base = noisy(lm, 3)
        // the same face with a tip 8 px further forward
        val forward = base.copyOf().also { it[NoseLandmarks.PRONASALE * 3 + 2] += 8f }
        val tip = NoseLandmarks.PRONASALE * 3 + 2
        val a = assertNotNull(FrontFit.fit(template, base)).place(template.landmarks)[tip]
        val b = assertNotNull(FrontFit.fit(template, forward)).place(template.landmarks)[tip]
        // smoothed by the RBF regularisation (λ 0.3, as tuned in the lab) and the neighbouring points
        assertTrue(b - a > 1f, "the template tip follows forward (${b - a} px)")
    }

    @Test
    fun frontFitIgnoresWildLandmarks() {
        val (lm, _) = mapped(0f, 3700f, 450f, 600f)
        val noisy = noisy(lm, 5)
        // eye contour points far off (e.g. a landmark in an eye opening)
        val wild = intArrayOf(33, 133, 362, 263, 159, 386)
        for (i in wild) noisy[i * 3 + 1] += 300f
        val p = assertNotNull(FrontFit.fit(template, noisy)).place(template.landmarks)
        for (i in wild) assertTrue(abs(p[i * 3 + 1] - noisy[i * 3 + 1]) > 200f, "wild landmark $i is not followed")
        val n = NoseLandmarks.NASION
        assertEquals(lm[n * 3 + 1], p[n * 3 + 1], 10f)
    }

    @Test
    fun frontFitNeedsLandmarks() {
        assertNull(FrontFit.fit(template, FloatArray(30)))
    }

    @Test
    fun profileFitRecoversASimilarityForBothFacings() {
        for (facing in floatArrayOf(1f, -1f)) {
            val angle = 0.2f
            val s = 3800f
            val outline = FloatArray(template.side.size) { 0f }
            for (i in 0 until template.sidePoints) {
                val f = template.side[i * 2] * facing
                val d = template.side[i * 2 + 1]
                outline[i * 2] = s * (cos(angle) * f - sin(angle) * d) + 500f
                outline[i * 2 + 1] = s * (sin(angle) * f + cos(angle) * d) + 300f
            }
            val fit = assertNotNull(ProfileFit.fit(template, outline, facing))
            assertEquals(s, fit.scale, 1f)
            for (i in 0 until template.sidePoints) {
                val (x, y) = fit.mapSide(template.side[i * 2].toDouble() * facing, template.side[i * 2 + 1].toDouble())
                assertEquals(outline[i * 2].toDouble(), x, 0.05)
                assertEquals(outline[i * 2 + 1].toDouble(), y, 0.05)
            }
            // depth towards the camera = the template's lateral axis, scaled
            val placed = fit.place(floatArrayOf(0.01f, 0f, 0f))
            assertEquals(38f, placed[2], 0.5f)
        }
    }

    @Test
    fun outlineArcsRunFromNasionOverTheTipToSubnasale() {
        // a chain going down, bulging towards +x around y = 50 (the "tip")
        val n = 101
        val x = FloatArray(n) { i -> 30f * kotlin.math.exp(-((i - 60) / 15f).let { it * it }) }
        val y = FloatArray(n) { it.toFloat() }
        val arcs = assertNotNull(ProfileOutlineArcs.arcs(x, y, 10, 95, 1f, 16))
        assertEquals(31 * 2, arcs.size)
        assertEquals(x[10], arcs[0], 1e-3f)
        assertEquals(10f, arcs[1], 1e-3f)
        assertEquals(95f, arcs[61], 1e-3f)
        assertEquals(60f, arcs[15 * 2 + 1], 0.6f) // the tip
        // equal spacing along each half
        val d0 = hypot(arcs[2] - arcs[0], arcs[3] - arcs[1])
        val d1 = hypot(arcs[14 * 2 + 2] - arcs[14 * 2], arcs[14 * 2 + 3] - arcs[14 * 2 + 1])
        assertEquals(d0, d1, 0.15f * d0)
    }
}

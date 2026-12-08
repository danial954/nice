package app.nice.procedures.rhinoplasty

import app.nice.face.geometry.template.NoseLandmarks
import app.nice.face.geometry.template.NoseTemplate
import app.nice.procedures.api.ParameterValues
import app.nice.procedures.api.PresetLevel
import app.nice.procedures.api.ProcedureConfig
import java.io.File
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class RhinoplastyTemplateTest {
    private val config = ProcedureConfig.parse(File("src/main/assets/procedures/rhinoplasty.json").readText(), Rhinoplasty.ID)
    private val rhinoplasty = Rhinoplasty(config)
    private val template: NoseTemplate = run {
        var dir: File? = File("").absoluteFile
        val asset = "face/engine/src/main/assets/nose_template.bin"
        while (dir != null && !File(dir, asset).exists()) dir = dir.parentFile
        File(requireNotNull(dir), asset).inputStream().use { NoseTemplate.read(it) }
    }

    private fun values(vararg pairs: Pair<String, Float>) = ParameterValues(pairs.toMap())

    private val hw = abs(lm(NoseLandmarks.ALAR_LEFT)[0] - lm(NoseLandmarks.ALAR_RIGHT)[0]) / 2
    private val yN = lm(NoseLandmarks.NASION)[1]
    private val yS = lm(NoseLandmarks.SUBNASALE)[1]
    private val zFront = lm(NoseLandmarks.ALAR_RIGHT)[2] + 0.004f // in front of the cheek plane

    private fun lm(i: Int) = floatArrayOf(template.landmarks[i * 3], template.landmarks[i * 3 + 1], template.landmarks[i * 3 + 2])

    private fun yAt(t: Float) = yN + t * (yS - yN)

    /** The template with extra probe vertices (x, y, z each) appended; returns their deformed positions. */
    private fun probe(values: ParameterValues, vararg points: FloatArray): List<FloatArray> {
        val t = NoseTemplate(template.vertices + points.flatMap { it.toList() }, template.triangles, template.landmarks, template.landmarkUsable, template.side)
        val out = rhinoplasty.deformTemplate(t, values)
        return points.indices.map { k -> val i = template.vertexCount + k; floatArrayOf(out[i * 3], out[i * 3 + 1], out[i * 3 + 2]) }
    }

    @Test
    fun noChangeMovesNothing() {
        val out = rhinoplasty.deformTemplate(template, ParameterValues.EMPTY)
        assertTrue(out.contentEquals(template.vertices))
    }

    @Test
    fun matchesTheLabReference() {
        // tools/lab/nose_relight/nose_styles.deform on the asset with the pronounced values
        // (domes = tip refinement × 0.03 mm); displacement in metres.
        val expected = mapOf(
            11391 to floatArrayOf(-1.184105413e-04f, -3.187885560e-03f, -6.248092362e-04f),
            28126 to floatArrayOf(-1.367004123e-04f, -1.083832496e-03f, 1.196998483e-04f),
            27216 to floatArrayOf(-5.467649957e-07f, 9.165468384e-11f, -1.019084844e-09f),
            13933 to floatArrayOf(4.129032389e-03f, 1.299730235e-03f, -1.516500210e-03f),
            2074 to floatArrayOf(-4.058354991e-03f, 1.352912846e-03f, -1.101961350e-03f),
            31868 to floatArrayOf(-1.584168063e-04f, -2.441930256e-03f, -1.603893295e-03f),
            14791 to floatArrayOf(-5.884247283e-05f, -4.768140181e-04f, -2.229692333e-03f),
            32887 to floatArrayOf(-7.290366893e-06f, -3.884034464e-05f, -3.036305260e-03f),
            9731 to floatArrayOf(4.132539252e-03f, 6.184515162e-04f, -1.458954003e-04f),
            28305 to floatArrayOf(-4.166306246e-03f, 7.089937226e-04f, -2.211286452e-04f),
        )
        val v = values(
            Rhinoplasty.DORSAL_WIDTH to 20f, Rhinoplasty.ALAR_WIDTH to 13f, Rhinoplasty.TIP_REFINEMENT to 18f,
            Rhinoplasty.DORSAL_HUMP to 3f, Rhinoplasty.TIP_ROTATION to 15f, Rhinoplasty.TIP_PROJECTION to 1f,
        )
        val out = rhinoplasty.deformTemplate(template, v)
        for ((i, e) in expected) for (c in 0 until 3) {
            assertEquals(e[c], out[i * 3 + c] - template.vertices[i * 3 + c], 2e-6f, "vertex $i axis $c")
        }
    }

    @Test
    fun onlyTheNoseMoves() {
        val out = rhinoplasty.deformTemplate(template, config.presets.getValue(PresetLevel.PRONOUNCED))
        for (i in 0 until template.vertexCount) {
            val x = template.vertices[i * 3]
            val t = (template.vertices[i * 3 + 1] - yN) / (yS - yN)
            if (abs(x) > 2.2f * hw || t < -0.25f || t > 1.7f) {
                for (c in 0 until 3) assertEquals(template.vertices[i * 3 + c], out[i * 3 + c], 1e-7f, "vertex $i")
            }
        }
    }

    @Test
    fun alarReductionNarrowsTheBaseByItsShare() {
        val (l, r) = probe(values(Rhinoplasty.ALAR_WIDTH to 20f), floatArrayOf(-hw, yAt(0.86f), zFront), floatArrayOf(hw, yAt(0.86f), zFront))
        assertEquals(0.8f * 2 * hw, r[0] - l[0], 1e-6f)
    }

    @Test
    fun dorsalWidthAndRefinementNarrowTheirParts() {
        // dorsum: exactly the share at the reference half width
        val dw = config.tuning("template_dorsum_reference") * hw
        val (d) = probe(values(Rhinoplasty.DORSAL_WIDTH to 25f), floatArrayOf(dw, yAt(0.4f), zFront))
        assertEquals(0.75f * dw, d[0], 1e-6f)
        // tip: exactly the share at its reference half width
        val tw = config.tuning("template_tip_reference") * hw
        val (t) = probe(values(Rhinoplasty.TIP_REFINEMENT to 30f), floatArrayOf(tw, yAt(0.85f), zFront))
        assertEquals(0.7f * tw, t[0], 1e-6f)
    }

    @Test
    fun narrowingKeepsTheRoundedTopOfTheDorsum() {
        // the side walls move in, the top band (near the midline) much less: no knife edge
        val (top, wall) = probe(values(Rhinoplasty.DORSAL_WIDTH to 25f), floatArrayOf(0.1f * hw, yAt(0.4f), zFront), floatArrayOf(0.5f * hw, yAt(0.4f), zFront))
        val topShare = 1 - top[0] / (0.1f * hw)
        val wallShare = 1 - wall[0] / (0.5f * hw)
        assertTrue(topShare < 0.3f * wallShare, "top $topShare, wall $wallShare")
    }

    @Test
    fun narrowingNeverFoldsTheSurface() {
        // across every row of the nose, the order of points in x is kept (a fold would reverse it)
        val v = values(Rhinoplasty.DORSAL_WIDTH to config.parameter(Rhinoplasty.DORSAL_WIDTH).max,
            Rhinoplasty.ALAR_WIDTH to config.parameter(Rhinoplasty.ALAR_WIDTH).max,
            Rhinoplasty.TIP_REFINEMENT to config.parameter(Rhinoplasty.TIP_REFINEMENT).max)
        for (t in listOf(0.2f, 0.4f, 0.6f, 0.75f, 0.85f, 0.95f)) {
            val pts = (0..60).map { k -> floatArrayOf((k / 60f * 2.4f) * hw, yAt(t), zFront) }.toTypedArray()
            val out = probe(v, *pts)
            for (k in 1 until out.size) assertTrue(out[k][0] > out[k - 1][0], "fold at t=$t, u=${k / 60f * 2.4f}")
        }
    }

    @Test
    fun humpReductionTakesTheDorsumBackByTheValue() {
        val start = config.tuning("template_hump_start")
        val peak = start + config.tuning("template_hump_length") / 2
        val (p) = probe(values(Rhinoplasty.DORSAL_HUMP to 2f), floatArrayOf(0f, yAt(peak), zFront))
        assertEquals(zFront - 0.002f, p[2], 1e-6f)
    }

    @Test
    fun rotationTurnsTheTipUpAndProjectionBringsItForward() {
        val tip = floatArrayOf(0f, yAt(0.88f), zFront + 0.01f)
        val (up) = probe(values(Rhinoplasty.TIP_ROTATION to 10f), tip)
        assertTrue(up[1] < tip[1] - 5e-4f, "tip goes up")
        val (down) = probe(values(Rhinoplasty.TIP_ROTATION to -5f), tip)
        assertTrue(down[1] > tip[1], "negative rotation turns it down")
        val lobule = floatArrayOf(0f, yAt(config.tuning("template_lobule_centre")), zFront)
        val (fwd) = probe(values(Rhinoplasty.TIP_PROJECTION to 1.5f), lobule)
        assertEquals(zFront + 0.0015f, fwd[2], 1e-6f)
    }

    @Test
    fun theEditIsMirrorSymmetric() {
        val v = config.presets.getValue(PresetLevel.MODERATE)
        for (t in listOf(0.3f, 0.6f, 0.85f, 0.95f)) for (u in listOf(0.2f, 0.6f, 1.1f)) {
            val (a, b) = probe(v, floatArrayOf(-u * hw, yAt(t), zFront), floatArrayOf(u * hw, yAt(t), zFront))
            assertEquals(-a[0], b[0], 2e-5f)
            assertEquals(a[1], b[1], 2e-5f)
            assertEquals(a[2], b[2], 2e-5f)
        }
    }

    @Test
    fun valuesAreClampedToTheirLimits() {
        val over = rhinoplasty.deformTemplate(template, values(Rhinoplasty.DORSAL_HUMP to 40f))
        val max = rhinoplasty.deformTemplate(template, values(Rhinoplasty.DORSAL_HUMP to config.parameter(Rhinoplasty.DORSAL_HUMP).max))
        assertTrue(over.contentEquals(max))
    }
}

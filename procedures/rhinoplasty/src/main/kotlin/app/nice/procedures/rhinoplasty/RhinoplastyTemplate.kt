package app.nice.procedures.rhinoplasty

import app.nice.face.geometry.template.NoseLandmarks
import app.nice.face.geometry.template.NoseTemplate
import app.nice.procedures.api.ParameterValues
import app.nice.procedures.api.ProcedureConfig
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.pow
import kotlin.math.sign
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Rhinoplasty on the nose template (template space, metres; port of the lab's
 * `nose_styles.deform`). Positions along the nose are t = 0 at the nasion and 1 at the
 * subnasale; across it u = |x| / half alar width. Every value means what it says on the
 * template:
 *
 * - **Alar base reduction** (%): the alae move in so the alar width shrinks by that share.
 * - **Dorsal width reduction** (%): the bony dorsum narrows by that share at the reference half
 *   width `template_dorsum_reference` (of the alar half width), more towards the midline, less
 *   towards the cheeks.
 * - **Tip refinement** (%): the tip lobule narrows by that share at its centre, less towards its
 *   sides, and the dome points come forward (`template_domes_mm_per_percent`).
 * - **Dorsal hump reduction** (mm): the dorsal line moves back, most in the middle third.
 * - **Tip rotation** (°): the lobule turns up about a pivot behind the subnasale.
 * - **Tip projection** (mm): the lobule moves forward.
 *
 * Every lateral profile is C1-smooth (a kink becomes a crease on the nose). Dorsum and tip
 * narrow by a smooth squeeze x → x (1 − r(u)), r(u) = share · exp((ref² − u²) / a²) (for the
 * dorsum × a ridge factor that keeps its rounded top), which keeps the surface in order (no
 * fold); the earlier band profile folded the side wall into a horizontal crease seen in profile. Shape constants come from the `template_*` tuning of
 * `rhinoplasty.json`.
 */
internal class RhinoplastyTemplate(private val config: ProcedureConfig) {
    private fun t(name: String) = config.tuning("template_$name")

    private val dorsumBand = floatArrayOf(t("dorsum_start"), t("dorsum_end"), t("dorsum_soft"))
    private val dorsumSqueeze = Squeeze(t("dorsum_reference"), t("dorsum_width"), t("dorsum_cut_start"), t("dorsum_cut_end"), t("dorsum_ridge"))
    private val baseBand = floatArrayOf(t("base_start"), t("base_end"), t("base_soft"))
    private val tipBand = floatArrayOf(t("tip_start"), t("tip_end"), t("tip_soft"))
    private val tipSqueeze = Squeeze(t("tip_reference"), t("tip_width"), t("tip_cut_start"), t("tip_cut_end"), t("tip_ridge"))
    private val narrowEnd = floatArrayOf(t("narrow_fade_start"), t("narrow_fade_end"))
    private val frontPlane = floatArrayOf(t("front_plane_in_mm") / MM, t("front_plane_out_mm") / MM)
    private val humpStart = t("hump_start")
    private val humpLength = t("hump_length")
    private val humpPower = t("hump_power")
    private val humpLateral = floatArrayOf(t("hump_lateral_start"), t("hump_lateral_end"))
    private val pivotBack = t("rotation_pivot_back_mm") / MM
    private val rotCentre = t("rotation_centre")
    private val rotWidth = t("rotation_width")
    private val rotLateral = floatArrayOf(t("rotation_lateral_start"), t("rotation_lateral_end"))
    private val rotFade = floatArrayOf(t("rotation_fade_start"), t("rotation_fade_end"))
    private val lobCentre = t("lobule_centre")
    private val lobWidth = t("lobule_width")
    private val lobLateral = t("lobule_lateral")
    private val domeLateral = t("dome_lateral")
    private val domeUp = t("dome_up")
    private val domeRadius = t("dome_radius")
    private val domesPerPercent = t("domes_mm_per_percent") / MM

    fun deform(template: NoseTemplate, values: ParameterValues): FloatArray {
        val v = values.clampedTo(config.parameters)
        fun p(id: String) = v.getOrDefault(config.parameter(id))
        val dorsum = p(Rhinoplasty.DORSAL_WIDTH) / PERCENT
        val base = p(Rhinoplasty.ALAR_WIDTH) / PERCENT
        val refine = p(Rhinoplasty.TIP_REFINEMENT)
        val tip = refine / PERCENT
        val hump = p(Rhinoplasty.DORSAL_HUMP) / MM
        val rot = p(Rhinoplasty.TIP_ROTATION) * (PI / 180.0).toFloat()
        val proj = p(Rhinoplasty.TIP_PROJECTION) / MM
        val domes = refine * domesPerPercent

        val c = template.landmarks
        val yN = c[NoseLandmarks.NASION * 3 + 1]
        val yS = c[NoseLandmarks.SUBNASALE * 3 + 1]
        val hw = abs(c[NoseLandmarks.ALAR_LEFT * 3] - c[NoseLandmarks.ALAR_RIGHT * 3]) / 2
        val zAlar = c[NoseLandmarks.ALAR_RIGHT * 3 + 2]
        val pivotY = c[NoseLandmarks.SUBNASALE * 3 + 1]
        val pivotZ = c[NoseLandmarks.SUBNASALE * 3 + 2] - pivotBack
        val domeY = c[NoseLandmarks.PRONASALE * 3 + 1] + (yN - yS) * domeUp
        val domeZ = c[NoseLandmarks.PRONASALE * 3 + 2]
        val domeX = c[NoseLandmarks.PRONASALE * 3]

        val vin = template.vertices
        val out = vin.copyOf()
        for (i in 0 until template.vertexCount) {
            val x = vin[i * 3]
            val y = vin[i * 3 + 1]
            val z = vin[i * 3 + 2]
            val t = (y - yN) / (yS - yN)
            val u = abs(x) / hw
            val front = 1 - smoothstep(frontPlane[0], frontPlane[1], zAlar - z)

            // 1. narrowing
            // dorsum and tip are blended where their bands overlap (supratip), not added: adding
            // them made a narrow waist above the tip
            val wd = band(t, dorsumBand)
            val wt = band(t, tipBand)
            var mag = (dorsum * wd * dorsumSqueeze(u) + tip * wt * tipSqueeze(u)) / (1 + wd * wt) +
                base * band(t, baseBand) * profile(u)
            mag *= 1 - smoothstep(narrowEnd[0], narrowEnd[1], t)
            var ox = x - sign(x) * hw * mag
            var oy = y
            var oz = z

            // 2. hump down
            val s = (sin(PI * ((t - humpStart) / humpLength).coerceIn(0f, 1f)).toFloat()).coerceAtLeast(0f).pow(humpPower)
            oz -= hump * s * (1 - smoothstep(humpLateral[0], humpLateral[1], u)) * front

            // 3. tip rotation about the pivot
            val wr = exp(-((t - rotCentre) / rotWidth).let { it * it }) *
                (1 - smoothstep(rotLateral[0], rotLateral[1], u)) * front * (1 - smoothstep(rotFade[0], rotFade[1], t))
            val a = rot * wr
            val dy = y - pivotY
            val dz = z - pivotZ
            val ca = cos(a)
            val sa = sin(a)
            oy += (dy * ca - dz * sa) - dy
            oz += (dy * sa + dz * ca) - dz

            // 4. projection and dome definition
            val lob = exp(-((t - lobCentre) / lobWidth).let { it * it } - (u / lobLateral).let { it * it }) * front
            oz += proj * lob
            for (side in SIDES) {
                val ddx = x - (domeX + side * hw * domeLateral)
                val ddy = y - domeY
                val ddz = z - domeZ
                val d = sqrt(ddx * ddx + ddy * ddy + ddz * ddz)
                oz += domes * exp(-(d / (hw * domeRadius)).let { it * it }) * front
            }
            out[i * 3] = ox
            out[i * 3 + 1] = oy
            out[i * 3 + 2] = oz
        }
        return out
    }

    /**
     * Inward move (half alar widths) for share 1: u · exp((ref² − u²) / a²), cut to zero beyond the
     * nose. With ridge > 0 the top band stays nearly in place (factor (1 − e^−(u/ridge)²) /
     * (1 − e^−(ref/ridge)²)): the dorsum keeps its rounded top and the side walls move in, instead
     * of the top itself being squeezed into a knife edge.
     */
    private class Squeeze(ref: Float, private val width: Float, private val cut0: Float, private val cut1: Float, private val ridge: Float) {
        private val ref2 = ref * ref
        private val ridgeNorm = if (ridge > 0) 1 - exp(-(ref / ridge) * (ref / ridge)) else 1f

        operator fun invoke(u: Float): Float {
            var r = exp((ref2 - u * u) / (width * width))
            if (ridge > 0) r *= (1 - exp(-(u / ridge) * (u / ridge))) / ridgeNorm
            return u * r * (1 - smoothstep(cut0, cut1, u))
        }
    }

    private companion object {
        const val PERCENT = 100f
        const val MM = 1000f
        val SIDES = floatArrayOf(-1f, 1f)

        fun smoothstep(e0: Float, e1: Float, x: Float): Float {
            val t = ((x - e0) / (e1 - e0)).coerceIn(0f, 1f)
            return t * t * (3 - 2 * t)
        }

        fun band(x: Float, b: FloatArray): Float = smoothstep(b[0] - b[2], b[0], x) * (1 - smoothstep(b[1], b[1] + b[2], x))

        /** 0 on the midline, 1 at v = 1, 0 again from v = 2; C1-smooth. */
        fun profile(v: Float): Float {
            val a = abs(v)
            return if (a <= 1f) sin(0.5f * PI.toFloat() * a) else 0.5f * (1 + cos(PI.toFloat() * (a - 1f).coerceIn(0f, 1f)))
        }
    }
}

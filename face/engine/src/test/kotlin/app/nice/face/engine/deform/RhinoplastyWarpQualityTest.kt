package app.nice.face.engine.deform

import app.nice.procedures.api.ParameterValues
import app.nice.procedures.api.ProcedureConfig
import app.nice.procedures.api.ProcedureSelection
import app.nice.procedures.rhinoplasty.Rhinoplasty
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The real rhinoplasty fields through the real engine, on the canonical face in many head poses:
 * the warp must stay a smooth bijection (no flipped triangles, bounded stretch) so it can
 * neither tear nor smear, and presets (almost) never need the fold guard. The stretch bounds are
 * reached at silhouettes in the most turned poses, where hidden cheek is revealed.
 */
class RhinoplastyWarpQualityTest {
    private val config = ProcedureConfig.parse(
        File("../../procedures/rhinoplasty/src/main/assets/procedures/rhinoplasty.json").readText(),
        Rhinoplasty.ID,
    )
    private val rhinoplasty = Rhinoplasty(config)
    private val engine = DeformationEngine(listOf(rhinoplasty))

    private val poses = listOf(-35f, -20f, 0f, 20f, 35f).flatMap { yaw -> listOf(-15f, 0f, 15f).map { yaw to it } }

    private fun check(label: String, values: ParameterValues, minFoldScale: Float, maxStretch: Float, minStretch: Float) {
        for ((yaw, pitch) in poses) {
            val frame = CanonicalFrames.frame(yaw, pitch)
            val mesh = requireNotNull(engine.deform(frame, listOf(ProcedureSelection(Rhinoplasty.ID, values))))
            val d = WarpDistortion.distortion(mesh, frame.imageWidth.toFloat(), frame.imageHeight.toFloat())
            val where = "$label at yaw $yaw, pitch $pitch: $d, guard ${mesh.foldScale}"
            assertTrue(where, mesh.deformed)
            assertEquals(where, 0, d.flipped)
            assertTrue(where, mesh.foldScale >= minFoldScale)
            assertTrue(where, d.maxStretch <= maxStretch)
            assertTrue(where, d.minStretch >= minStretch)
        }
    }

    @Test
    fun presetsWarpSmoothlyAndNearlyNeverNeedTheGuard() {
        // The procedure's presets are tuned for the template method (phase C2); these 3D fields
        // are checked with the presets they were designed for (phase 3).
        for ((name, values) in FIELD_PRESETS) {
            check(name, ParameterValues(values), minFoldScale = 0.95f, maxStretch = 2.8f, minStretch = 0.3f)
        }
    }

    @Test
    fun everyParameterAtItsLimitsStaysABijection() {
        for (p in config.parameters) {
            for (value in listOf(p.min, p.max).filter { it != 0f }) {
                check("${p.id} = $value", ParameterValues(mapOf(p.id to value)), minFoldScale = 0.75f, maxStretch = 3f, minStretch = 0.15f)
            }
        }
    }

    private companion object {
        val FIELD_PRESETS = mapOf(
            "natural" to mapOf(
                "dorsal_hump_reduction" to 1f, "tip_rotation" to 3f, "tip_projection" to -0.5f,
                "alar_width_reduction" to 5f, "dorsal_width_reduction" to 5f, "tip_refinement" to 8f,
            ),
            "moderate" to mapOf(
                "dorsal_hump_reduction" to 2f, "tip_rotation" to 7f, "tip_projection" to -1f,
                "alar_width_reduction" to 10f, "dorsal_width_reduction" to 12f, "tip_refinement" to 15f,
            ),
            "pronounced" to mapOf(
                "dorsal_hump_reduction" to 3.5f, "tip_rotation" to 12f, "tip_projection" to -2f,
                "alar_width_reduction" to 16f, "dorsal_width_reduction" to 20f, "tip_refinement" to 25f,
            ),
        )
    }
}

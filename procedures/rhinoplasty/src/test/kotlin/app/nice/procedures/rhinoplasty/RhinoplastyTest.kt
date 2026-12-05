package app.nice.procedures.rhinoplasty

import app.nice.face.geometry.CanonicalFaceMesh
import app.nice.face.geometry.FacePose
import app.nice.face.geometry.Mat4
import app.nice.face.geometry.Vec3
import app.nice.procedures.api.FaceGeometry
import app.nice.procedures.api.ParameterValues
import app.nice.procedures.api.PresetLevel
import app.nice.procedures.api.ProcedureConfig
import java.io.File
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class RhinoplastyTest {
    private val config = ProcedureConfig.parse(File("src/main/assets/procedures/rhinoplasty.json").readText(), Rhinoplasty.ID)
    private val rhinoplasty = Rhinoplasty(config)
    private val face = CanonicalFace()

    private fun values(vararg pairs: Pair<String, Float>) = ParameterValues(mapOf(*pairs))

    private fun move(index: Int, vararg pairs: Pair<String, Float>): Vec3 =
        rhinoplasty.displacements(face, values(*pairs))[index]

    @Test
    fun configMatchesTheSpecTable() {
        val hump = config.parameter(Rhinoplasty.DORSAL_HUMP)
        assertEquals(0f to 4f, hump.min to hump.max)
        assertEquals(-5f to 15f, config.parameter(Rhinoplasty.TIP_ROTATION).let { it.min to it.max })
        assertEquals(3.5f, config.presets.getValue(PresetLevel.PRONOUNCED)[Rhinoplasty.DORSAL_HUMP])
        assertEquals(-1f, config.presets.getValue(PresetLevel.MODERATE)[Rhinoplasty.TIP_PROJECTION])
    }

    @Test
    fun noChangeMovesNothing() {
        assertTrue(rhinoplasty.displacements(face, ParameterValues.EMPTY).indices.isEmpty())
    }

    @Test
    fun humpReductionLowersTheBridgeOnly() {
        val bridge = move(195, Rhinoplasty.DORSAL_HUMP to 3f)
        assertTrue(bridge.z < -1.5f, "bridge moves into the face: $bridge")
        assertTrue(bridge.length in 2.5f..3.01f, "about the full 3 mm at the hump: $bridge")
        assertEquals(Vec3.ZERO, move(RhinoplastyLandmarks.NASION, Rhinoplasty.DORSAL_HUMP to 3f))
        assertEquals(Vec3.ZERO, move(RhinoplastyLandmarks.PRONASALE, Rhinoplasty.DORSAL_HUMP to 3f))
    }

    @Test
    fun tipRotationTurnsTheTipUpOrDown() {
        val up = move(RhinoplastyLandmarks.PRONASALE, Rhinoplasty.TIP_ROTATION to 10f)
        val down = move(RhinoplastyLandmarks.PRONASALE, Rhinoplasty.TIP_ROTATION to -5f)
        assertTrue(up.y > 1f && up.z < 0f, "up and slightly back: $up")
        assertTrue(down.y < 0f, "down: $down")
    }

    @Test
    fun tipProjectionMovesTheTipOutOrIn() {
        assertEquals(-2f, move(RhinoplastyLandmarks.PRONASALE, Rhinoplasty.TIP_PROJECTION to -2f).z, 1e-4f)
        assertEquals(1.5f, move(RhinoplastyLandmarks.PRONASALE, Rhinoplasty.TIP_PROJECTION to 1.5f).z, 1e-4f)
    }

    @Test
    fun alarReductionNarrowsBothWingsSymmetrically() {
        val right = move(RhinoplastyLandmarks.ALA_LATERAL_RIGHT, Rhinoplasty.ALAR_WIDTH to 10f)
        val left = move(RhinoplastyLandmarks.ALA_LATERAL_LEFT, Rhinoplasty.ALAR_WIDTH to 10f)
        val halfWidth = abs(face.landmark(RhinoplastyLandmarks.ALA_LATERAL_LEFT).x)
        assertEquals(halfWidth * 0.1f, right.x, 0.05f) // subject's right is −x: moves towards +x
        assertEquals(-right.x, left.x, 1e-4f)
    }

    @Test
    fun widthChangesMoveTowardsTheMidline() {
        for (param in listOf(Rhinoplasty.DORSAL_WIDTH, Rhinoplasty.TIP_REFINEMENT)) {
            val d = rhinoplasty.displacements(face, values(param to 20f))
            for (i in d.indices) {
                val x = face.point(i).x
                if (abs(x) > 0.5f) assertTrue(d[i].x * x < 0f, "$param: point $i moves inwards")
            }
        }
    }

    @Test
    fun nothingOutsideTheNoseMoves() {
        val all = rhinoplasty.displacements(face, config.presets.getValue(PresetLevel.PRONOUNCED))
        for (far in listOf(33, 263, 133, 362, 10, 152, 13, 14, 61, 291, 234, 454)) {
            assertEquals(Vec3.ZERO, all[far], "landmark $far")
        }
        for (i in all.indices) {
            val p = face.point(i)
            assertTrue(abs(p.x) < 25f && p.y in -50f..15f, "moved point $i at $p is on the nose")
        }
    }

    @Test
    fun theFieldIsContinuous() {
        // Probe a dense line across the nose and along it: neighbouring samples move alike.
        val probes = ArrayList<Vec3>()
        for (k in 0..600) probes += Vec3(-30f + k * 0.1f, -30f, 20f)
        for (k in 0..600) probes += Vec3(0f, 10f - k * 0.1f, 25f)
        val probeFace = CanonicalFace(probes)
        val d = rhinoplasty.displacements(probeFace, config.presets.getValue(PresetLevel.PRONOUNCED))
        val base = CanonicalFaceMesh.VERTEX_COUNT
        for (k in 1 until probes.size) {
            if (k == 601) continue // start of the second line
            val jump = (d[base + k] - d[base + k - 1]).length
            assertTrue(jump < 0.15f, "jump of $jump mm at probe $k")
        }
    }

    @Test
    fun sameResultWhateverTheHeadPose() {
        val turned = CanonicalFace(yaw = 35f)
        val preset = config.presets.getValue(PresetLevel.MODERATE)
        val a = rhinoplasty.displacements(face, preset)
        val b = rhinoplasty.displacements(turned, preset)
        for (i in a.indices) assertTrue((a[i] - b[i]).length < 0.01f, "point $i")
    }

    /** The canonical face, seen by a camera at [yaw], in face-local mm; [extra] points appended. */
    private class CanonicalFace(private val extra: List<Vec3> = emptyList(), yaw: Float = 0f) : FaceGeometry {
        private val local: List<Vec3>

        init {
            val pose = Mat4.rotationX(180f) * Mat4.rotationY(yaw)
            val observed = FloatArray(CanonicalFaceMesh.VERTEX_COUNT * 3)
            for (i in 0 until CanonicalFaceMesh.VERTEX_COUNT) {
                val p = pose.transformDirection(CanonicalFaceMesh.vertex(i)) * 40f + Vec3(320f, 240f, 0f)
                observed[i * 3] = p.x; observed[i * 3 + 1] = p.y; observed[i * 3 + 2] = p.z
            }
            val fit = requireNotNull(FacePose.fit(observed))
            local = (0 until CanonicalFaceMesh.VERTEX_COUNT).map {
                fit.toLocal(Vec3(observed[it * 3], observed[it * 3 + 1], observed[it * 3 + 2]))
            }
        }

        override val landmarkCount = CanonicalFaceMesh.VERTEX_COUNT
        override fun landmark(index: Int) = local[index]
        override val pointCount = landmarkCount + extra.size
        override fun point(index: Int) = if (index < landmarkCount) local[index] else extra[index - landmarkCount]
    }
}

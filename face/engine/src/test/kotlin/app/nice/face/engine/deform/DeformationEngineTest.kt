package app.nice.face.engine.deform

import app.nice.face.engine.FaceFrame
import app.nice.face.geometry.CanonicalFaceMesh
import app.nice.face.geometry.Mat4
import app.nice.face.geometry.Vec3
import app.nice.procedures.api.CaptureView
import app.nice.procedures.api.Displacements
import app.nice.procedures.api.FaceGeometry
import app.nice.procedures.api.FaceRegion
import app.nice.procedures.api.MeasurementSpec
import app.nice.procedures.api.ParameterSpec
import app.nice.procedures.api.ParameterValues
import app.nice.procedures.api.PresetLevel
import app.nice.procedures.api.Procedure
import app.nice.procedures.api.ProcedureCategory
import app.nice.procedures.api.ProcedureId
import app.nice.procedures.api.ProcedureSelection
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DeformationEngineTest {
    private val tip = 4
    private val chin = 152

    /** Moves the nose tip (and, wrongly, the chin) by [offset] face-mm. */
    private class FakeProcedure(private val offset: Vec3) : Procedure {
        override val id = ProcedureId("fake")
        override val nameKey = "fake_name"
        override val category = ProcedureCategory.SURGICAL
        override val region = FaceRegion(setOf(4, 1), setOf(4), falloffRadiusMm = 20f)
        override val parameters = emptyList<ParameterSpec>()
        override val presets = emptyMap<PresetLevel, ParameterValues>()
        override val requiredViews = setOf(CaptureView.FRONT)
        override val measurements = emptyList<MeasurementSpec>()
        override fun displacements(face: FaceGeometry, values: ParameterValues) =
            Displacements(mapOf(4 to offset, 152 to offset))
    }

    private val selection = listOf(ProcedureSelection(ProcedureId("fake"), ParameterValues.EMPTY))

    /** The canonical face as FaceTracker reports it: 480×640, y down, x mirrored, at [yaw]. */
    private fun frame(yaw: Float = 0f): FaceFrame {
        val pose = Mat4.rotationX(180f) * Mat4.rotationY(yaw)
        val points = FloatArray(478 * 3)
        for (i in 0 until CanonicalFaceMesh.VERTEX_COUNT) {
            val p = pose.transformDirection(CanonicalFaceMesh.vertex(i)) * 20f + Vec3(240f, 320f, 0f)
            points[i * 3] = 480f - p.x // mirrored like the preview
            points[i * 3 + 1] = p.y
            points[i * 3 + 2] = p.z
        }
        return FaceFrame(points, 480, 640, null, 0L)
    }

    private fun MeshFrame.position(i: Int) = vertices[i * 4] to vertices[i * 4 + 1]
    private fun MeshFrame.original(i: Int) = vertices[i * 4 + 2] to vertices[i * 4 + 3]

    @Test
    fun withoutSelectionsTheMeshMapsTheImageOntoItself() {
        val engine = DeformationEngine(listOf(FakeProcedure(Vec3(2f, 0f, 0f))))
        val mesh = requireNotNull(engine.deform(frame(), emptyList()))
        assertFalse(mesh.deformed)
        for (i in 0 until mesh.pointCount) assertEquals(mesh.original(i), mesh.position(i))
        assertEquals(0.75f, mesh.imageAspect, 1e-6f)
    }

    @Test
    fun subdividesAroundTheRegion() {
        val engine = DeformationEngine(listOf(FakeProcedure(Vec3.ZERO)))
        assertTrue(engine.topology.pointCount > CanonicalFaceMesh.VERTEX_COUNT)
        assertTrue(engine.triangles.size > 898 * 3)
    }

    @Test
    fun faceLeftAppearsOnTheScreenLeftLikeAMirror() {
        val mesh = requireNotNull(DeformationEngine(listOf(FakeProcedure(Vec3(2f, 0f, 0f)))).deform(frame(), selection))
        val (x, y) = mesh.position(tip)
        val (u, v) = mesh.original(tip)
        assertTrue("moves left on screen: $x vs $u", x < u)
        assertEquals(v, y, 1e-6f)
        assertTrue(mesh.deformed)
    }

    @Test
    fun faceUpIsScreenUp() {
        val mesh = requireNotNull(DeformationEngine(listOf(FakeProcedure(Vec3(0f, 2f, 0f)))).deform(frame(), selection))
        assertTrue(mesh.position(tip).second < mesh.original(tip).second)
    }

    @Test
    fun displacementOutsideTheRegionIsIgnored() {
        val mesh = requireNotNull(DeformationEngine(listOf(FakeProcedure(Vec3(2f, 2f, 0f)))).deform(frame(), selection))
        assertEquals(mesh.original(chin), mesh.position(chin))
    }

    @Test
    fun theEditFadesOutTowardsProfile() {
        val engine = DeformationEngine(listOf(FakeProcedure(Vec3(2f, 0f, 0f))))
        val turned = requireNotNull(engine.deform(frame(yaw = 60f), selection))
        assertEquals(0f, turned.effect, 0f)
        assertFalse(turned.deformed)
        assertEquals(60f, kotlin.math.abs(turned.yawDegrees), 0.1f)
        val half = requireNotNull(engine.deform(frame(yaw = 45f), selection))
        assertTrue(half.effect in 0.1f..0.9f)
    }
}

package app.nice.face.engine.deform

import app.nice.face.engine.FaceFrame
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

    /** Moves the surface around the nose tip by [offset] face-mm (Gaussian, 6 mm). */
    private class FakeProcedure(private val offset: Vec3, private val sigma: Float = 6f) : Procedure {
        override val id = ProcedureId("fake")
        override val nameKey = "fake_name"
        override val category = ProcedureCategory.SURGICAL
        override val region = FaceRegion(setOf(4, 1), setOf(4), falloffRadiusMm = 30f)
        override val parameters = emptyList<ParameterSpec>()
        override val presets = emptyMap<PresetLevel, ParameterValues>()
        override val requiredViews = setOf(CaptureView.FRONT)
        override val measurements = emptyList<MeasurementSpec>()
        override fun displacements(face: FaceGeometry, values: ParameterValues): Displacements {
            val tipPoint = face.landmark(4)
            val out = HashMap<Int, Vec3>()
            for (i in 0 until face.pointCount) {
                val d = face.point(i).distanceTo(tipPoint)
                out[i] = offset * kotlin.math.exp(-d * d / (2f * sigma * sigma))
            }
            return Displacements(out)
        }
    }

    private val selection = listOf(ProcedureSelection(ProcedureId("fake"), ParameterValues.EMPTY))

    private fun MeshFrame.position(i: Int) = vertices[i * 4] to vertices[i * 4 + 1]
    private fun MeshFrame.original(i: Int) = vertices[i * 4 + 2] to vertices[i * 4 + 3]

    /** The grid node closest to landmark [index] of [frame] (display coordinates). */
    private fun MeshFrame.nodeAt(frame: FaceFrame, index: Int): Int {
        val x = frame.x(index) / frame.imageWidth
        val y = frame.y(index) / frame.imageHeight
        return (0 until pointCount).minBy { val (u, v) = original(it); (u - x) * (u - x) + (v - y) * (v - y) }
    }

    @Test
    fun withoutSelectionsTheMeshMapsTheImageOntoItself() {
        val engine = DeformationEngine(listOf(FakeProcedure(Vec3(2f, 0f, 0f))))
        val mesh = requireNotNull(engine.deform(CanonicalFrames.frame(), emptyList()))
        assertFalse(mesh.deformed)
        for (i in 0 until mesh.pointCount) assertEquals(mesh.original(i), mesh.position(i))
        assertEquals(0.75f, mesh.imageAspect, 1e-6f)
    }

    @Test
    fun theGridCoversTheRegionWithSharedTriangles() {
        val engine = DeformationEngine(listOf(FakeProcedure(Vec3.ZERO)), DeformationConfig(gridSize = 40))
        assertEquals(1600, engine.pointCount)
        assertEquals(39 * 39 * 6, engine.triangles.size)
        val frame = CanonicalFrames.frame()
        val mesh = requireNotNull(engine.deform(frame, selection))
        // The nose tip lies inside the grid, near its centre.
        val node = mesh.nodeAt(frame, tip)
        val (u, v) = mesh.original(node)
        assertEquals(frame.x(tip) / frame.imageWidth, u, 0.02f)
        assertEquals(frame.y(tip) / frame.imageHeight, v, 0.02f)
    }

    @Test
    fun faceLeftAppearsOnTheScreenLeftLikeAMirror() {
        val frame = CanonicalFrames.frame()
        val mesh = requireNotNull(DeformationEngine(listOf(FakeProcedure(Vec3(2f, 0f, 0f)))).deform(frame, selection))
        val node = mesh.nodeAt(frame, tip)
        val (x, y) = mesh.position(node)
        val (u, v) = mesh.original(node)
        assertTrue("moves left on screen: $x vs $u", x < u)
        assertEquals(v, y, 1e-4f)
        assertTrue(mesh.deformed)
    }

    @Test
    fun faceUpIsScreenUp() {
        val frame = CanonicalFrames.frame()
        val mesh = requireNotNull(DeformationEngine(listOf(FakeProcedure(Vec3(0f, 2f, 0f)))).deform(frame, selection))
        val node = mesh.nodeAt(frame, tip)
        assertTrue(mesh.position(node).second < mesh.original(node).second)
    }

    @Test
    fun theGridBorderNeverMoves() {
        val engine = DeformationEngine(listOf(FakeProcedure(Vec3(3f, 3f, 3f), sigma = 30f)), DeformationConfig(gridSize = 30))
        val mesh = requireNotNull(engine.deform(CanonicalFrames.frame(), selection))
        assertTrue(mesh.deformed)
        for (k in 0 until 30) for (node in listOf(k, 29 * 30 + k, k * 30, k * 30 + 29)) {
            assertEquals(mesh.original(node), mesh.position(node))
        }
    }

    @Test
    fun theFoldGuardKeepsEveryTriangleTheRightWayRound() {
        val engine = DeformationEngine(listOf(FakeProcedure(Vec3(25f, 0f, 0f), sigma = 3f)))
        val frame = CanonicalFrames.frame()
        val mesh = requireNotNull(engine.deform(frame, selection))
        assertTrue("guard engaged: ${mesh.foldScale}", mesh.foldScale < 1f)
        val distortion = WarpDistortion.distortion(mesh, frame.imageWidth.toFloat(), frame.imageHeight.toFloat())
        assertEquals(0, distortion.flipped)
        assertTrue(distortion.minStretch > 0.2f)
    }

    @Test
    fun theEditFadesOutTowardsProfile() {
        val engine = DeformationEngine(listOf(FakeProcedure(Vec3(2f, 0f, 0f))))
        val turned = requireNotNull(engine.deform(CanonicalFrames.frame(yaw = 60f), selection))
        assertEquals(0f, turned.effect, 0f)
        assertFalse(turned.deformed)
        assertEquals(60f, kotlin.math.abs(turned.yawDegrees), 0.1f)
        val half = requireNotNull(engine.deform(CanonicalFrames.frame(yaw = 45f), selection))
        assertTrue(half.effect in 0.1f..0.9f)
    }
}

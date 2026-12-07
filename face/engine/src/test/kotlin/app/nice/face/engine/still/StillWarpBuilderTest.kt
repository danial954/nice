package app.nice.face.engine.still

import app.nice.face.geometry.CanonicalFaceMesh
import app.nice.face.geometry.Vec2
import app.nice.face.geometry.profile.ProfileLandmarks
import app.nice.face.geometry.profile.ProfilePoint
import app.nice.procedures.api.ParameterValues
import app.nice.procedures.api.PresetLevel
import app.nice.procedures.api.ProcedureConfig
import app.nice.procedures.api.ProcedureSelection
import app.nice.procedures.rhinoplasty.Rhinoplasty
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class StillWarpBuilderTest {
    private val rhinoplasty = Rhinoplasty(
        ProcedureConfig.parse(File("../../procedures/rhinoplasty/src/main/assets/${Rhinoplasty.CONFIG_ASSET}").readText(), Rhinoplasty.ID),
    )
    private val builder = StillWarpBuilder(listOf(rhinoplasty))
    private val moderate = listOf(ProcedureSelection(rhinoplasty.id, rhinoplasty.presets.getValue(PresetLevel.MODERATE)))

    /** The canonical mesh, front view, 40 px per cm, on a 900×1200 still (un-mirrored). */
    private fun front(): StillGeometry {
        val v = CanonicalFaceMesh.vertices
        val points = FloatArray(478 * 3)
        for (i in 0 until 478) {
            val k = if (i < CanonicalFaceMesh.VERTEX_COUNT) i else 159
            points[i * 3] = 450f + v[k * 3] * 40f
            points[i * 3 + 1] = 540f - v[k * 3 + 1] * 40f
            points[i * 3 + 2] = -v[k * 3 + 2] * 40f
        }
        return StillGeometry(StudioViewKind.FRONT, 900, 1200, points, null)
    }

    private fun profile(facing: Float = 1f): StillGeometry {
        fun p(x: Float, y: Float) = if (facing > 0) Vec2(x, y) else Vec2(900f - x, y)
        val points = mapOf(
            ProfilePoint.NASION to p(500f, 400f), ProfilePoint.HUMP to p(560f, 470f), ProfilePoint.PRONASALE to p(600f, 560f),
            ProfilePoint.SUBNASALE to p(540f, 600f), ProfilePoint.LABRALE_SUPERIUS to p(555f, 660f),
        )
        return StillGeometry(StudioViewKind.PROFILE, 900, 1200, null, ProfileLandmarks(points, facing))
    }

    @Test
    fun frontStillGetsTheRhinoplastyWarpAroundTheNose() {
        val mesh = assertNotNull(builder.build(front(), moderate))
        assertTrue(mesh.deformed)
        assertEquals(1f, mesh.foldScale)
        // The region is around the nose tip (canonical tip ≈ (0, −0.46 cm)) and inside the still.
        val tip = Vec2(450f, 540f + 0.46f * 40f)
        val side = mesh.step * (mesh.size - 1)
        assertTrue(tip.x in mesh.x0..(mesh.x0 + side) && tip.y in mesh.y0..(mesh.y0 + side), "region misses the nose")
    }

    @Test
    fun profileStillGetsTheProfileWarp() {
        for (facing in listOf(1f, -1f)) {
            val mesh = assertNotNull(builder.build(profile(facing), moderate))
            assertTrue(mesh.deformed)
            assertEquals(1f, mesh.foldScale)
            // The region is centred on the nose (nasion, tip, subnasale).
            val side = mesh.step * (mesh.size - 1)
            val centreX = mesh.x0 + side / 2f
            val expected = if (facing > 0) (500f + 600f + 540f) / 3f else 900f - (500f + 600f + 540f) / 3f
            assertTrue(kotlin.math.abs(centreX - expected) < 1f, "region centre $centreX, expected $expected")
        }
    }

    @Test
    fun focusIsTheFacePortraitAndInsideTheStill() {
        for (g in listOf(front(), profile(), profile(-1f))) {
            val box = assertNotNull(g.focusBox())
            assertEquals(3f / 4f, box.width.toFloat() / box.height, 0.02f)
            assertTrue(box.left >= 0 && box.top >= 0 && box.right <= g.width && box.bottom <= g.height, "$box")
        }
        val tip = Vec2(450f, 540f + 0.46f * 40f)
        val box = assertNotNull(front().focusBox())
        assertTrue(tip.x.toInt() in box.left..box.right && tip.y.toInt() in box.top..box.bottom)
        assertNull(StillGeometry(StudioViewKind.FRONT, 900, 1200, null, null).focusBox())
    }

    @Test
    fun noChangeMeansNoMovement() {
        val none = listOf(ProcedureSelection(rhinoplasty.id, ParameterValues.EMPTY))
        assertFalse(builder.build(front(), none)?.deformed ?: false)
        assertFalse(builder.build(profile(), none)?.deformed ?: false)
    }

    @Test
    fun stillsWithoutTheirPointsAreNotEditable() {
        val noFace = StillGeometry(StudioViewKind.FRONT, 900, 1200, null, null)
        assertFalse(noFace.editable)
        assertNull(builder.build(noFace, moderate))
        val noTip = StillGeometry(StudioViewKind.PROFILE, 900, 1200, null, ProfileLandmarks(mapOf(ProfilePoint.NASION to Vec2(1f, 1f)), 1f))
        assertFalse(noTip.editable)
        assertNull(builder.build(noTip, moderate))
        assertTrue(front().editable && profile().editable)
    }
}

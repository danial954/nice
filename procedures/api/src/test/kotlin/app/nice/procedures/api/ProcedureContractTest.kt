package app.nice.procedures.api

import app.nice.face.geometry.Vec3
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class ProcedureContractTest {

    private val spec = ParameterSpec("hump", "param_hump", ParameterUnit.MILLIMETER, min = 0f, max = 4f, default = 1f)

    @Test
    fun parameterSpecRejectsDefaultOutsideLimits() {
        assertFailsWith<IllegalArgumentException> {
            ParameterSpec("x", "k", ParameterUnit.PERCENT, min = 0f, max = 10f, default = 11f)
        }
    }

    @Test
    fun valuesAreClampedToLimits() {
        val clamped = ParameterValues(mapOf("hump" to 9f)).clampedTo(listOf(spec))
        assertEquals(4f, clamped["hump"])
        assertEquals(1f, ParameterValues.EMPTY.clampedTo(listOf(spec))["hump"])
    }

    @Test
    fun interpolationBlendsLinearly() {
        val a = ParameterValues(mapOf("hump" to 0f))
        val b = ParameterValues(mapOf("hump" to 4f))
        assertEquals(2f, a.interpolate(b, 0.5f)["hump"])
        assertEquals(b, a.interpolate(b, 1f))
    }

    @Test
    fun procedureIdIsValidated() {
        assertFailsWith<IllegalArgumentException> { ProcedureId("Nose Job") }
        assertEquals("lip_filler", ProcedureId("lip_filler").value)
    }

    @Test
    fun displacementsOfSeveralProceduresAreSummedPerVertex() {
        val registry = ProcedureRegistry(
            setOf(
                FakeProcedure("nose", mapOf(1 to Vec3(1f, 0f, 0f), 2 to Vec3(0f, 1f, 0f))),
                FakeProcedure("chin", mapOf(2 to Vec3(0f, 1f, 0f), 3 to Vec3(0f, 0f, 1f))),
            ),
        )
        val total = registry.displacements(
            FakeFace,
            listOf(
                ProcedureSelection(ProcedureId("nose"), ParameterValues.EMPTY),
                ProcedureSelection(ProcedureId("chin"), ParameterValues.EMPTY),
                ProcedureSelection(ProcedureId("unknown"), ParameterValues.EMPTY),
            ),
        )
        assertEquals(Vec3(1f, 0f, 0f), total[1])
        assertEquals(Vec3(0f, 2f, 0f), total[2])
        assertEquals(Vec3(0f, 0f, 1f), total[3])
        assertEquals(Vec3.ZERO, total[99])
    }

    @Test
    fun registryListsProceduresInStableOrder() {
        val registry = ProcedureRegistry(setOf(FakeProcedure("chin", emptyMap()), FakeProcedure("brow", emptyMap())))
        assertEquals(listOf("brow", "chin"), registry.all.map { it.id.value })
    }

    private object FakeFace : FaceGeometry {
        override val landmarkCount = 478
        override fun landmark(index: Int) = Vec3.ZERO
        override val pointCount = 478
        override fun point(index: Int) = Vec3.ZERO
    }

    private class FakeProcedure(id: String, private val offsets: Map<Int, Vec3>) : Procedure {
        override val id = ProcedureId(id)
        override val nameKey = "${id}_name"
        override val category = ProcedureCategory.SURGICAL
        override val region = FaceRegion(setOf(1, 2, 3), setOf(1), falloffRadiusMm = 10f)
        override val parameters = emptyList<ParameterSpec>()
        override val presets = emptyMap<PresetLevel, ParameterValues>()
        override val requiredViews = setOf(CaptureView.FRONT)
        override val measurements = emptyList<MeasurementSpec>()
        override fun displacements(face: FaceGeometry, values: ParameterValues) = Displacements(offsets)
    }
}

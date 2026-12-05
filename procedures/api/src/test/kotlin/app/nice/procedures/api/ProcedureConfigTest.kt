package app.nice.procedures.api

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class ProcedureConfigTest {
    private val id = ProcedureId("chin")

    private fun json(
        schema: Int = 1,
        configId: String = "chin",
        presetValue: Float = 2f,
        presetParam: String = "projection",
        levels: List<String> = listOf("NATURAL", "MODERATE", "PRONOUNCED"),
        min: Float = 0f,
    ) = """
        {
          "schemaVersion": $schema,
          "id": "$configId",
          "category": "SURGICAL",
          "nameKey": "chin_name",
          "requiredViews": ["FRONT", "PROFILE"],
          "falloffRadiusMm": 30,
          "parameters": [
            { "id": "projection", "labelKey": "chin_projection", "unit": "MILLIMETER", "min": $min, "max": 5, "default": 0 },
            { "id": "width", "labelKey": "chin_width", "unit": "PERCENT", "min": 0, "max": 20, "default": 0 }
          ],
          "presets": { ${levels.joinToString { "\"$it\": { \"$presetParam\": $presetValue }" }} },
          "measurements": [ { "id": "chin_angle", "labelKey": "chin_angle", "views": ["PROFILE"] } ],
          "tuning": { "sigma_mm": 6 }
        }
    """.trimIndent()

    @Test
    fun parsesAValidConfig() {
        val config = ProcedureConfig.parse(json(), id)
        assertEquals(id, config.id)
        assertEquals(listOf("projection", "width"), config.parameters.map { it.id })
        assertEquals(setOf(CaptureView.FRONT, CaptureView.PROFILE), config.requiredViews)
        assertEquals(30f, config.falloffRadiusMm)
        assertEquals(6f, config.tuning("sigma_mm"))
        // Presets list every parameter; unspecified ones take the default.
        assertEquals(2f, config.presets.getValue(PresetLevel.MODERATE)["projection"])
        assertEquals(0f, config.presets.getValue(PresetLevel.MODERATE)["width"])
    }

    @Test
    fun refusesAPresetOutsideTheLimits() {
        val error = assertFailsWith<IllegalArgumentException> { ProcedureConfig.parse(json(presetValue = 9f), id) }
        assertTrue("outside" in error.message.orEmpty())
    }

    @Test
    fun refusesUnknownSchemaWrongIdAndUnknownParameters() {
        assertFailsWith<IllegalArgumentException> { ProcedureConfig.parse(json(schema = 2), id) }
        assertFailsWith<IllegalArgumentException> { ProcedureConfig.parse(json(configId = "nose"), id) }
        assertFailsWith<IllegalArgumentException> { ProcedureConfig.parse(json(presetParam = "height"), id) }
    }

    @Test
    fun refusesMissingPresetsInvalidLimitsAndBrokenJson() {
        assertFailsWith<IllegalArgumentException> { ProcedureConfig.parse(json(levels = listOf("NATURAL")), id) }
        assertFailsWith<IllegalArgumentException> { ProcedureConfig.parse(json(min = 6f), id) }
        assertFailsWith<IllegalArgumentException> { ProcedureConfig.parse("{ not json", id) }
    }

    @Test
    fun missingTuningFailsLoudly() {
        assertFailsWith<IllegalArgumentException> { ProcedureConfig.parse(json(), id).tuning("nope") }
    }
}

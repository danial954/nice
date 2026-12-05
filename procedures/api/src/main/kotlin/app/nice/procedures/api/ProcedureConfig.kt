package app.nice.procedures.api

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * A procedure's configuration, loaded from `assets/procedures/<id>.json` and validated: limits,
 * presets, display keys and the tuning of its displacement field live here, not in code, so a
 * surgeon can change them without a code change. All text is a localisation key.
 */
class ProcedureConfig private constructor(
    val id: ProcedureId,
    val category: ProcedureCategory,
    val nameKey: String,
    val requiredViews: Set<CaptureView>,
    val falloffRadiusMm: Float,
    val parameters: List<ParameterSpec>,
    val presets: Map<PresetLevel, ParameterValues>,
    val measurements: List<MeasurementSpec>,
    /** Shape constants of the displacement field (widths, centres …), by name. */
    val tuning: Map<String, Float>,
) {
    fun parameter(id: String): ParameterSpec = parameters.first { it.id == id }

    /** A tuning constant; fails loudly when the JSON lacks it. */
    fun tuning(name: String): Float = requireNotNull(tuning[name]) { "Procedure $id: tuning '$name' missing" }

    companion object {
        /** The schema version this app reads. */
        const val SCHEMA_VERSION = 1

        private val json = Json { ignoreUnknownKeys = false }

        /**
         * Parses and validates [text]. Throws [IllegalArgumentException] for an unknown schema
         * version, a wrong id, duplicate or unknown parameters, invalid limits or a preset value
         * outside its limits.
         */
        fun parse(text: String, expectedId: ProcedureId): ProcedureConfig {
            val dto = try {
                json.decodeFromString(ProcedureConfigDto.serializer(), text)
            } catch (e: kotlinx.serialization.SerializationException) {
                throw IllegalArgumentException("Procedure $expectedId: invalid JSON (${e.message})", e)
            }
            require(dto.schemaVersion == SCHEMA_VERSION) {
                "Procedure $expectedId: schemaVersion ${dto.schemaVersion} is not supported (expected $SCHEMA_VERSION)"
            }
            require(dto.id == expectedId.value) { "Procedure $expectedId: config is for '${dto.id}'" }
            require(dto.falloffRadiusMm > 0f) { "Procedure $expectedId: falloffRadiusMm must be > 0" }
            val parameters = dto.parameters.map {
                ParameterSpec(it.id, it.labelKey, it.unit, it.min, it.max, it.default)
            }
            require(parameters.isNotEmpty()) { "Procedure $expectedId: no parameters" }
            require(parameters.map { it.id }.toSet().size == parameters.size) { "Procedure $expectedId: duplicate parameter ids" }
            val byId = parameters.associateBy { it.id }
            require(dto.presets.keys == PresetLevel.entries.toSet()) { "Procedure $expectedId: presets must cover ${PresetLevel.entries}" }
            val presets = dto.presets.mapValues { (level, values) ->
                for ((param, value) in values) {
                    val spec = requireNotNull(byId[param]) { "Procedure $expectedId: preset $level uses unknown parameter '$param'" }
                    require(value in spec.min..spec.max) {
                        "Procedure $expectedId: preset $level sets '$param' to $value, outside [${spec.min}, ${spec.max}]"
                    }
                }
                ParameterValues(parameters.associate { it.id to (values[it.id] ?: it.default) })
            }
            return ProcedureConfig(
                id = expectedId,
                category = dto.category,
                nameKey = dto.nameKey,
                requiredViews = dto.requiredViews.toSet(),
                falloffRadiusMm = dto.falloffRadiusMm,
                parameters = parameters,
                presets = presets,
                measurements = dto.measurements.map { MeasurementSpec(it.id, it.labelKey, it.views.toSet()) },
                tuning = dto.tuning,
            )
        }
    }
}

@Serializable
private class ProcedureConfigDto(
    val schemaVersion: Int,
    val id: String,
    val category: ProcedureCategory,
    val nameKey: String,
    val requiredViews: List<CaptureView>,
    val falloffRadiusMm: Float,
    val parameters: List<ParameterDto>,
    val presets: Map<PresetLevel, Map<String, Float>>,
    val measurements: List<MeasurementDto> = emptyList(),
    val tuning: Map<String, Float> = emptyMap(),
)

@Serializable
private class ParameterDto(
    val id: String,
    val labelKey: String,
    val unit: ParameterUnit,
    val min: Float,
    val max: Float,
    @SerialName("default") val default: Float,
)

@Serializable
private class MeasurementDto(
    val id: String,
    val labelKey: String,
    val views: List<CaptureView>,
)

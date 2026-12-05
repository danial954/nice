package app.nice.procedures.api

/** Stable identifier of a procedure, e.g. "rhinoplasty"; later "lip_filler", "chin". */
@JvmInline
value class ProcedureId(val value: String) {
    init {
        require(value.matches(Regex("[a-z][a-z0-9_]*"))) { "Invalid procedure id: $value" }
    }

    override fun toString(): String = value
}

enum class ProcedureCategory { SURGICAL, INJECTABLE, NON_INVASIVE }

/** Camera views a procedure can require during guided capture. */
enum class CaptureView { FRONT, PROFILE, THREE_QUARTER }

/** The three presets every procedure offers. */
enum class PresetLevel { NATURAL, MODERATE, PRONOUNCED }

enum class ParameterUnit { MILLIMETER, DEGREE, PERCENT }

/**
 * The part of the face a procedure may move.
 *
 * @property landmarkIndices every Face Landmarker index that belongs to the region.
 * @property centerIndices indices whose centroid is the region centre for the falloff.
 * @property falloffRadiusMm beyond this distance (face millimetres) nothing moves.
 */
data class FaceRegion(
    val landmarkIndices: Set<Int>,
    val centerIndices: Set<Int>,
    val falloffRadiusMm: Float,
) {
    init {
        require(falloffRadiusMm > 0f) { "falloffRadiusMm must be > 0" }
        require(landmarkIndices.containsAll(centerIndices)) { "centerIndices must be inside the region" }
    }
}

/**
 * One adjustable parameter. Limits and labels come from `assets/procedures/<id>.json`,
 * so a surgeon can change them without a code change. [labelKey] is a localisation key.
 */
data class ParameterSpec(
    val id: String,
    val labelKey: String,
    val unit: ParameterUnit,
    val min: Float,
    val max: Float,
    val default: Float,
) {
    init {
        require(min < max) { "Parameter $id: min must be < max" }
        require(default in min..max) { "Parameter $id: default outside [min, max]" }
    }

    /** Clamps [value] into the allowed range: sliders can never exceed the limits. */
    fun clamp(value: Float): Float = value.coerceIn(min, max)
}

/** Which measurement read-outs a procedure shows, and in which view they are valid. */
data class MeasurementSpec(
    val id: String,
    val labelKey: String,
    val views: Set<CaptureView>,
)

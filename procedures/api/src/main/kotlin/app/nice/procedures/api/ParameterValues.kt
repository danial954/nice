package app.nice.procedures.api

/** Immutable map of parameter id -> value. */
class ParameterValues(values: Map<String, Float> = emptyMap()) {
    private val values: Map<String, Float> = values.toMap()

    operator fun get(id: String): Float? = values[id]

    fun getOrDefault(spec: ParameterSpec): Float = values[spec.id] ?: spec.default

    fun with(id: String, value: Float): ParameterValues = ParameterValues(values + (id to value))

    fun asMap(): Map<String, Float> = values

    /** Returns a copy where every known parameter is clamped into its spec's limits. */
    fun clampedTo(specs: List<ParameterSpec>): ParameterValues =
        ParameterValues(specs.associate { it.id to it.clamp(getOrDefault(it)) })

    /** Linear blend towards [target]; used to animate slider changes instead of snapping. */
    fun interpolate(target: ParameterValues, t: Float): ParameterValues {
        val keys = values.keys + target.values.keys
        return ParameterValues(
            keys.associateWith { key ->
                val a = values[key] ?: target.values[key] ?: 0f
                val b = target.values[key] ?: a
                a + (b - a) * t
            },
        )
    }

    override fun equals(other: Any?): Boolean = other is ParameterValues && other.values == values
    override fun hashCode(): Int = values.hashCode()
    override fun toString(): String = "ParameterValues($values)"

    companion object {
        val EMPTY = ParameterValues()
    }
}

/** One procedure applied with specific values. A look / saved simulation holds a list of these. */
data class ProcedureSelection(
    val procedureId: ProcedureId,
    val values: ParameterValues,
)

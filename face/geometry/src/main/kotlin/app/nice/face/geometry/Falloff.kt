package app.nice.face.geometry

import kotlin.math.exp

/**
 * Weight in [0, 1] as a function of distance from a region centre. Displacements are
 * multiplied by this weight so edits fade out smoothly and never leave a visible seam.
 */
sealed interface Falloff {
    fun weight(distance: Float): Float

    /** exp(-d² / 2σ²), cut to exactly 0 beyond [cutoffSigmas]·σ so far vertices never move. */
    data class Gaussian(val sigma: Float, val cutoffSigmas: Float = 3f) : Falloff {
        init {
            require(sigma > 0f) { "sigma must be > 0" }
        }

        override fun weight(distance: Float): Float {
            val d = kotlin.math.abs(distance)
            if (d >= sigma * cutoffSigmas) return 0f
            return exp(-(d * d) / (2f * sigma * sigma))
        }
    }

    /** 1 inside [innerRadius], 0 beyond [outerRadius], C¹-smooth (smoothstep) in between. */
    data class Smooth(val innerRadius: Float, val outerRadius: Float) : Falloff {
        init {
            require(innerRadius >= 0f && outerRadius > innerRadius) { "Need 0 <= inner < outer" }
        }

        override fun weight(distance: Float): Float =
            1f - smoothstep(innerRadius, outerRadius, kotlin.math.abs(distance))
    }
}

/** Hermite smoothstep: 0 at [edge0], 1 at [edge1], zero slope at both ends. */
fun smoothstep(edge0: Float, edge1: Float, x: Float): Float {
    if (edge0 == edge1) return if (x < edge0) 0f else 1f
    val t = ((x - edge0) / (edge1 - edge0)).coerceIn(0f, 1f)
    return t * t * (3f - 2f * t)
}

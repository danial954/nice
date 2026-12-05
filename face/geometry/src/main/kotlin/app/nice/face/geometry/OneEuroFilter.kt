package app.nice.face.geometry

import kotlin.math.PI
import kotlin.math.abs

/**
 * Tuning of the One Euro filter (Casiez et al., CHI 2012).
 *
 * @property minCutoff Hz; lower = steadier when the head is still, but more lag.
 * @property beta speed coefficient; higher = less lag during fast movement.
 * @property derivativeCutoff Hz; cutoff for the speed estimate.
 */
data class OneEuroParams(
    val minCutoff: Double = 1.0,
    val beta: Double = 0.01,
    val derivativeCutoff: Double = 1.0,
) {
    init {
        require(minCutoff > 0 && derivativeCutoff > 0 && beta >= 0) { "Invalid One Euro parameters: $this" }
    }
}

/**
 * A bank of independent One Euro filters, one per channel (e.g. 478 landmarks × x, y, z).
 * Values are filtered in place; arrays avoid per-frame allocation.
 */
class OneEuroFilterBank(
    val size: Int,
    private val params: OneEuroParams = OneEuroParams(),
) {
    private val previous = FloatArray(size)
    private val previousDerivative = FloatArray(size)
    private var previousTimeSeconds = Double.NaN

    /** Forgets the history (e.g. when the face is lost); the next frame passes through unchanged. */
    fun reset() {
        previousTimeSeconds = Double.NaN
    }

    /** Filters [values] (length [size]) in place for a sample taken at [timeSeconds]. */
    fun filter(values: FloatArray, timeSeconds: Double) {
        require(values.size == size) { "Expected $size values, got ${values.size}" }
        val dt = timeSeconds - previousTimeSeconds
        if (previousTimeSeconds.isNaN() || dt <= 0.0) {
            if (previousTimeSeconds.isNaN()) {
                values.copyInto(previous)
                previousDerivative.fill(0f)
                previousTimeSeconds = timeSeconds
            } else {
                previous.copyInto(values) // Same or older timestamp: keep the last output.
            }
            return
        }
        val derivativeAlpha = alpha(params.derivativeCutoff, dt)
        for (i in 0 until size) {
            val derivative = (values[i] - previous[i]) / dt
            val smoothedDerivative = previousDerivative[i] + derivativeAlpha * (derivative - previousDerivative[i])
            val cutoff = params.minCutoff + params.beta * abs(smoothedDerivative)
            val a = alpha(cutoff, dt)
            val smoothed = previous[i] + a * (values[i] - previous[i])
            previousDerivative[i] = smoothedDerivative.toFloat()
            previous[i] = smoothed.toFloat()
            values[i] = smoothed.toFloat()
        }
        previousTimeSeconds = timeSeconds
    }

    private fun alpha(cutoff: Double, dt: Double): Double {
        val tau = 1.0 / (2.0 * PI * cutoff)
        return 1.0 / (1.0 + tau / dt)
    }
}

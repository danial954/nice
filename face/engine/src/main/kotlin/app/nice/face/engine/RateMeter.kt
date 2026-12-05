package app.nice.face.engine

/**
 * Events per second from a stream of timestamps: the interval between events is averaged
 * (exponential moving average) and inverted, so a single late frame does not make the rate jump.
 *
 * Pure logic, no Android: unit-tested. Not thread-safe; call from one thread.
 */
class RateMeter(private val weight: Float = 0.1f) {
    private var lastNanos = NONE
    private var averageIntervalNanos = 0.0

    /** Events per second so far, or 0 before the second event. */
    val perSecond: Float
        get() = if (averageIntervalNanos <= 0.0) 0f else (NANOS_PER_SECOND / averageIntervalNanos).toFloat()

    /** Records one event at [nanos] (monotonic clock) and returns the updated rate. */
    fun tick(nanos: Long): Float {
        val previous = lastNanos
        lastNanos = nanos
        if (previous == NONE || nanos <= previous) return perSecond
        val interval = (nanos - previous).toDouble()
        averageIntervalNanos = if (averageIntervalNanos <= 0.0) {
            interval
        } else {
            averageIntervalNanos + weight * (interval - averageIntervalNanos)
        }
        return perSecond
    }

    /** Forgets all history (e.g. after a configuration change). */
    fun reset() {
        lastNanos = NONE
        averageIntervalNanos = 0.0
    }

    private companion object {
        const val NONE = Long.MIN_VALUE
        const val NANOS_PER_SECOND = 1_000_000_000.0
    }
}

/** Exponential moving average of a timing value; the first sample is taken as is. */
internal fun smoothed(previous: Float, sample: Float, weight: Float): Float =
    if (previous == 0f) sample else previous + weight * (sample - previous)

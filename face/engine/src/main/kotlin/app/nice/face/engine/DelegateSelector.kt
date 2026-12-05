package app.nice.face.engine

/**
 * Picks the faster MediaPipe delegate for this phone and keeps re-checking it.
 *
 * 1. Benchmark: [samplesPerDelegate] detections on each available delegate (after
 *    [warmUpSamples] ignored warm-up frames each); the lower median wins.
 * 2. Watch: if the active delegate's running average becomes [switchRatio] × slower than the
 *    other one's last known time (e.g. the GPU heats up and throttles) for [sustainSamples]
 *    detections in a row, switch. The slowed-down time becomes the reference for switching back,
 *    so the selector does not flip back and forth.
 *
 * Pure logic, no Android: unit-tested. Not thread-safe; call from one thread.
 */
class DelegateSelector(
    available: List<EngineDelegate> = EngineDelegate.entries,
    private val warmUpSamples: Int = 5,
    private val samplesPerDelegate: Int = 20,
    private val switchRatio: Float = 1.5f,
    private val sustainSamples: Int = 30,
    private val averageWeight: Float = 0.1f,
) {
    init {
        require(available.isNotEmpty()) { "No delegate available" }
    }

    private val usable = available.toMutableList()
    private val reference = mutableMapOf<EngineDelegate, Float>()
    private var benchmarkIndex = 0
    private val samples = mutableListOf<Float>()
    private var seen = 0
    private var average = 0f
    private var slowStreak = 0

    /** The delegate that should be running now. */
    var current: EngineDelegate = usable.first()
        private set

    /** True while the initial benchmark is running. */
    val benchmarking: Boolean get() = benchmarkIndex < usable.size && usable.size > 1

    /** The [delegate] could not be created or failed: never use it again. Null if none is left. */
    fun markUnavailable(delegate: EngineDelegate): EngineDelegate? {
        usable.remove(delegate)
        reference.remove(delegate)
        if (usable.isEmpty()) return null
        benchmarkIndex = usable.size
        samples.clear()
        average = 0f
        switchTo(usable.first())
        return current
    }

    /**
     * Records one detection time on [delegate]. Returns the delegate to switch to, or null to
     * keep the current one.
     */
    fun onDetection(delegate: EngineDelegate, millis: Float): EngineDelegate? {
        if (delegate != current) return null // A late result from before a switch.
        return if (benchmarking) benchmark(millis) else watch(millis)
    }

    private fun benchmark(millis: Float): EngineDelegate? {
        seen++
        if (seen <= warmUpSamples) return null
        samples += millis
        if (samples.size < samplesPerDelegate) return null
        reference[current] = samples.sorted()[samples.size / 2]
        samples.clear()
        seen = 0
        benchmarkIndex++
        val next = if (benchmarking) usable[benchmarkIndex] else reference.minBy { it.value }.key
        average = if (benchmarking) 0f else reference.getValue(next)
        return switchTo(next)
    }

    private fun watch(millis: Float): EngineDelegate? {
        if (usable.size < 2) return null
        seen++
        if (seen <= warmUpSamples) return null
        average = if (average == 0f) millis else average + averageWeight * (millis - average)
        val other = usable.first { it != current }
        val otherTime = reference[other] ?: return null
        slowStreak = if (average > otherTime * switchRatio) slowStreak + 1 else 0
        if (slowStreak < sustainSamples) return null
        reference[current] = average
        average = otherTime
        return switchTo(other)
    }

    private fun switchTo(next: EngineDelegate): EngineDelegate? {
        slowStreak = 0
        seen = 0
        if (next == current) return null
        current = next
        return next
    }
}

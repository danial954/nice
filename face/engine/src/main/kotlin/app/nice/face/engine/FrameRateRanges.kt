package app.nice.face.engine

/**
 * Chooses the camera's auto-exposure frame-rate range for a [target] frame rate from the ranges
 * the camera reports.
 *
 * - Ranges that top out at [target] are preferred; among them the one with the highest lower
 *   bound wins (`[30, 30]` beats `[24, 30]` beats `[15, 30]`), because the lower bound is what
 *   the camera falls to in dim light — and with it the whole live pipeline.
 * - Otherwise the range that contains [target] with the highest lower bound, then the smallest
 *   upper bound (so the camera does not run faster than needed).
 * - Null if no range contains [target]: keep the camera's default.
 *
 * Pure logic, no Android: unit-tested.
 */
fun chooseFrameRateRange(available: Collection<IntRange>, target: Int): IntRange? {
    val containing = available.filter { target in it }
    if (containing.isEmpty()) return null
    val exact = containing.filter { it.last == target }
    return if (exact.isNotEmpty()) {
        exact.maxBy { it.first }
    } else {
        containing.sortedWith(compareByDescending<IntRange> { it.first }.thenBy { it.last }).first()
    }
}

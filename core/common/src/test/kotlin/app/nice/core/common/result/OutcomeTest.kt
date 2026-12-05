package app.nice.core.common.result

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull

class OutcomeTest {
    @Test
    fun successMaps() {
        assertEquals(Outcome.Success(4), outcomeOf { 2 }.map { it * 2 })
    }

    @Test
    fun exceptionsBecomeFailure() {
        val outcome = outcomeOf { error("boom") }
        assertIs<Outcome.Failure>(outcome)
        assertNull(outcome.getOrNull())
    }
}

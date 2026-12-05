package app.nice.face.geometry

import kotlin.math.abs
import kotlin.test.assertTrue

internal fun assertNear(expected: Float, actual: Float, tolerance: Float = 1e-4f) {
    assertTrue(abs(expected - actual) <= tolerance, "expected $expected but was $actual (±$tolerance)")
}

internal fun assertNear(expected: Vec3, actual: Vec3, tolerance: Float = 1e-4f) {
    assertNear(expected.x, actual.x, tolerance)
    assertNear(expected.y, actual.y, tolerance)
    assertNear(expected.z, actual.z, tolerance)
}

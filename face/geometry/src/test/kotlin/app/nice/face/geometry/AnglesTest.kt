package app.nice.face.geometry

import kotlin.test.Test
import kotlin.test.assertTrue

class AnglesTest {
    @Test
    fun rightAngle() {
        assertNear(90f, angleBetweenDegrees(Vec3.UNIT_X, Vec3.UNIT_Y))
    }

    @Test
    fun angleAtVertexWithKnownTriangle() {
        // 30-60-90 triangle: the angle at the origin between (1,0) and (1,√3) is 60°.
        val angle = angleAtDegrees(Vec3.ZERO, Vec3(1f, 0f, 0f), Vec3(1f, kotlin.math.sqrt(3f), 0f))
        assertNear(60f, angle, 1e-3f)
    }

    @Test
    fun zeroVectorGivesNaN() {
        assertTrue(angleBetweenDegrees(Vec3.ZERO, Vec3.UNIT_X).isNaN())
    }

    @Test
    fun signedAngleKnowsDirection() {
        assertNear(90f, signedAngleDegrees(Vec2(1f, 0f), Vec2(0f, 1f)))
        assertNear(-90f, signedAngleDegrees(Vec2(1f, 0f), Vec2(0f, -1f)))
    }
}

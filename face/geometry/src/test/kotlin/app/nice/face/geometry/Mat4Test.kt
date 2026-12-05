package app.nice.face.geometry

import kotlin.test.Test
import kotlin.test.assertEquals

class Mat4Test {
    @Test
    fun identityLeavesPointsUnchanged() {
        val p = Vec3(1f, -2f, 3f)
        assertEquals(p, Mat4.IDENTITY.transformPoint(p))
    }

    @Test
    fun translationMovesPointsButNotDirections() {
        val m = Mat4.translation(Vec3(10f, 0f, -5f))
        assertNear(Vec3(11f, 0f, -5f), m.transformPoint(Vec3.UNIT_X))
        assertNear(Vec3.UNIT_X, m.transformDirection(Vec3.UNIT_X))
    }

    @Test
    fun yawRotatesXTowardsMinusZ() {
        assertNear(Vec3(0f, 0f, -1f), Mat4.rotationY(90f).transformDirection(Vec3.UNIT_X))
    }

    @Test
    fun compositionAppliesRightToLeft() {
        // First scale by 2, then translate by +1 on x.
        val m = Mat4.translation(Vec3(1f, 0f, 0f)) * Mat4.scale(2f)
        assertNear(Vec3(3f, 0f, 0f), m.transformPoint(Vec3.UNIT_X))
    }

    @Test
    fun rigidInverseRoundTrips() {
        val m = Mat4.translation(Vec3(4f, -3f, 20f)) * Mat4.rotationY(25f) * Mat4.rotationX(-10f) * Mat4.scale(1.7f)
        val p = Vec3(0.3f, -1.2f, 5f)
        assertNear(p, m.inverseRigid().transformPoint(m.transformPoint(p)), 1e-3f)
        val identity = m * m.inverseRigid()
        for (r in 0 until 4) for (c in 0 until 4) {
            assertNear(if (r == c) 1f else 0f, identity[r, c], 1e-4f)
        }
    }
}

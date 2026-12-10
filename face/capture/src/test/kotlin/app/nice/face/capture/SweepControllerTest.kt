package app.nice.face.capture

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private val goodStats = FaceImageStats(meanLuma = 130f, leftLuma = 128f, rightLuma = 132f, sharpness = 200f)
private val neutral = Expression(smile = 0.05f, jawOpen = 0f, blinkLeft = 0.1f, blinkRight = 0.1f)

private fun sample(t: Long, face: FaceObservation?, distance: Float? = 1000f, stats: FaceImageStats? = goodStats, expression: Expression? = neutral) =
    FrameSample(t, face, stats, expression, distance)

class QualityRulesTest {
    private val front = spec.window(CaptureView.FRONT)
    private val profile = spec.window(CaptureView.PROFILE_RIGHT)

    private fun issues(face: FaceObservation?, mode: CaptureMode = CaptureMode.HELPER, distance: Float? = 1000f, stats: FaceImageStats? = goodStats, expression: Expression? = neutral, window: ViewWindow = front) =
        QualityRules.evaluate(spec, mode, window, sample(0, face, distance, stats, expression))

    @Test
    fun goodFrameHasNoIssues() {
        assertEquals(emptyList(), issues(observation()))
    }

    @Test
    fun noFace() {
        assertEquals(listOf(CaptureIssue.NO_FACE), issues(null))
    }

    @Test
    fun distanceDependsOnTheMode() {
        assertEquals(listOf(CaptureIssue.TOO_CLOSE), issues(observation(), distance = 400f))
        assertEquals(listOf(CaptureIssue.PERSPECTIVE), issues(observation(), mode = CaptureMode.ALONE, distance = 400f))
        assertEquals(listOf(CaptureIssue.PERSPECTIVE), issues(observation(), distance = 750f))
        assertEquals(listOf(CaptureIssue.TOO_FAR), issues(observation(), distance = 3000f))
        assertEquals(emptyList(), issues(observation(), distance = null), "unknown focal length: no distance check")
        assertFalse(CaptureIssue.PERSPECTIVE.blocking)
    }

    @Test
    fun framing() {
        assertEquals(listOf(CaptureIssue.FACE_TOO_SMALL), issues(observation(box = NormBox(0.45f, 0.45f, 0.55f, 0.55f))))
        assertEquals(listOf(CaptureIssue.FACE_TOO_BIG), issues(observation(box = NormBox(0.1f, 0.1f, 0.9f, 0.9f))))
        assertEquals(listOf(CaptureIssue.OFF_CENTRE), issues(observation(box = NormBox(0.0f, 0.33f, 0.3f, 0.67f))))
    }

    @Test
    fun light() {
        assertEquals(listOf(CaptureIssue.TOO_DARK), issues(observation(), stats = goodStats.copy(meanLuma = 30f)))
        assertEquals(listOf(CaptureIssue.TOO_BRIGHT), issues(observation(), stats = goodStats.copy(meanLuma = 240f)))
        val sideLit = goodStats.copy(leftLuma = 60f, rightLuma = 200f)
        assertEquals(listOf(CaptureIssue.UNEVEN_LIGHT), issues(observation(), stats = sideLit))
        assertEquals(emptyList(), issues(observation(yaw = 80f), stats = sideLit, window = profile), "no balance check in profile")
    }

    @Test
    fun poseAndExpression() {
        assertEquals(listOf(CaptureIssue.LOWER_CHIN), issues(observation(pitch = 20f)))
        assertEquals(listOf(CaptureIssue.RAISE_CHIN), issues(observation(pitch = -20f)))
        assertEquals(listOf(CaptureIssue.HEAD_TILTED), issues(observation(roll = 10f)))
        assertEquals(listOf(CaptureIssue.EXPRESSION), issues(observation(), expression = neutral.copy(smile = 0.8f)))
        assertEquals(listOf(CaptureIssue.EYES_CLOSED), issues(observation(), expression = neutral.copy(blinkLeft = 0.9f)))
        assertEquals(emptyList(), issues(observation(yaw = 80f), expression = neutral.copy(blinkLeft = 0.9f), window = profile))
    }

    @Test
    fun issuesAreInPriorityOrder() {
        val many = issues(observation(pitch = 20f, roll = 10f), distance = 400f, stats = goodStats.copy(meanLuma = 30f))
        assertEquals(listOf(CaptureIssue.TOO_CLOSE, CaptureIssue.TOO_DARK, CaptureIssue.LOWER_CHIN, CaptureIssue.HEAD_TILTED), many)
    }
}

class SweepControllerTest {
    private val hold = spec.motion.holdMillis
    private val step = 33L

    /** Feeds frames at a steady pose until something other than HOLDING happens. */
    private fun holdAt(c: SweepController, yaw: Float, from: Long): Pair<SweepStatus, Long> {
        var t = from
        var status: SweepStatus
        do {
            status = c.onFrame(sample(t, observation(yaw = yaw)))
            t += step
        } while (status.phase == SweepPhase.HOLDING && t < from + 10 * hold)
        return status to t
    }

    private fun goodStill(id: Long, yaw: Float) = StillResult(id, observation(yaw = yaw), goodStats)

    @Test
    fun steadyFrontViewTriggersAfterTheHold() {
        val c = SweepController(spec, CaptureMode.HELPER)
        val first = c.onFrame(sample(0, observation(yaw = 0f)))
        assertEquals(SweepPhase.HOLDING, first.phase)
        assertEquals(0f, first.holdProgress)
        val (status, t) = holdAt(c, 0f, step)
        assertEquals(CaptureView.FRONT, status.trigger)
        assertTrue(t - step >= hold, "not before the hold time")
        // While the still is out, frames do not trigger again.
        assertNull(c.onFrame(sample(t, observation())).trigger)
    }

    @Test
    fun turnDirectionPointsToTheWindow() {
        val c = SweepController(spec, CaptureMode.HELPER, listOf(CaptureView.OBLIQUE_RIGHT))
        assertEquals(TurnDirection.SUBJECT_LEFT, c.onFrame(sample(0, observation(yaw = 0f))).turn)
        assertEquals(TurnDirection.SUBJECT_RIGHT, c.onFrame(sample(33, observation(yaw = 70f))).turn)
        val inside = c.onFrame(sample(66, observation(yaw = 40f)))
        assertNull(inside.turn)
        assertEquals(SweepPhase.HOLDING, inside.phase)
    }

    @Test
    fun fullSweepInOrder() {
        val c = SweepController(spec, CaptureMode.HELPER)
        var t = 0L
        var id = 0L
        val yaws = mapOf(
            CaptureView.FRONT to 0f,
            CaptureView.OBLIQUE_RIGHT to 38f,
            CaptureView.PROFILE_RIGHT to 80f,
            CaptureView.OBLIQUE_LEFT to -38f,
        )
        for (view in spec.sequence) {
            assertEquals(view, c.target)
            val (status, next) = holdAt(c, yaws.getValue(view), t)
            t = next
            assertEquals(view, status.trigger)
            val decision = c.onStill(goodStill(++id, yaws.getValue(view)))
            assertEquals(view, assertNotNull(decision.accepted).view)
            assertTrue(decision.accepted!!.poseVerified)
        }
        assertTrue(c.isDone)
        assertEquals(spec.sequence, c.completed)
        assertEquals(SweepPhase.DONE, c.onFrame(sample(t, observation())).phase)
    }

    @Test
    fun movingRestartsTheHold() {
        val c = SweepController(spec, CaptureMode.HELPER, listOf(CaptureView.OBLIQUE_RIGHT))
        var t = 0L
        var yaw = 26f
        var sawMoving = false
        // Sweeping through the window at 60°/s never holds long enough.
        while (yaw < 50f) {
            val s = c.onFrame(sample(t, observation(yaw = yaw)))
            assertNull(s.trigger)
            if (CaptureIssue.MOVING in s.issues) sawMoving = true
            t += step
            yaw += 60f * step / 1000f
        }
        assertTrue(sawMoving)
    }

    @Test
    fun blockingIssueStopsTheHold() {
        val c = SweepController(spec, CaptureMode.HELPER)
        repeat(40) { i ->
            val s = c.onFrame(sample(i * step, observation(pitch = 25f)))
            assertNull(s.trigger)
            assertEquals(CaptureIssue.LOWER_CHIN, s.issues.first())
        }
    }

    @Test
    fun blurryStillsRetryThenTheSharpestIsAccepted() {
        val c = SweepController(spec, CaptureMode.HELPER, listOf(CaptureView.FRONT))
        var t = 0L
        val sharpness = listOf(5f, 12f, 8f)
        var decision: StillDecision? = null
        val discarded = ArrayList<Long>()
        sharpness.forEachIndexed { i, s ->
            val (status, next) = holdAt(c, 0f, t)
            t = next
            assertEquals(CaptureView.FRONT, status.trigger)
            decision = c.onStill(StillResult(i + 1L, observation(), goodStats.copy(sharpness = s)))
            discarded += decision!!.discard
            if (i < sharpness.lastIndex) assertEquals(RetryReason.BLUR, decision!!.retry)
        }
        val accepted = assertNotNull(decision?.accepted)
        assertEquals(2L, accepted.id, "the sharpest of the three")
        assertTrue(accepted.lowQuality)
        assertEquals(setOf(1L, 3L), discarded.toSet())
    }

    @Test
    fun stillWithTheWrongPoseIsRetried() {
        val c = SweepController(spec, CaptureMode.HELPER, listOf(CaptureView.FRONT))
        holdAt(c, 0f, 0)
        val d = c.onStill(goodStill(1, yaw = 30f))
        assertNull(d.accepted)
        assertEquals(RetryReason.POSE, d.retry)
        assertEquals(listOf(1L), d.discard)
        assertEquals(CaptureView.FRONT, c.target)
    }

    @Test
    fun profileIsShotBlindAfterTrackingIsLostWhileTurning() {
        val c = SweepController(spec, CaptureMode.HELPER, listOf(CaptureView.PROFILE_RIGHT))
        var t = 0L
        for (yaw in listOf(20f, 35f, 44f, 50f)) {
            assertEquals(TurnDirection.SUBJECT_LEFT, c.onFrame(sample(t, observation(yaw = yaw))).turn)
            t += step
        }
        var status: SweepStatus
        val lostAt = t
        do {
            status = c.onFrame(sample(t, null))
            assertTrue(status.blindProfile)
            t += step
        } while (status.trigger == null && t < lostAt + 5000)
        assertEquals(CaptureView.PROFILE_RIGHT, status.trigger)
        assertTrue(t - lostAt >= spec.profile.holdMillis)
        // No face in the profile still: accepted, but not pose-verified.
        val accepted = assertNotNull(c.onStill(StillResult(7, null, goodStats)).accepted)
        assertFalse(accepted.poseVerified)
    }

    @Test
    fun noBlindProfileAfterLosingAFrontalFace() {
        val c = SweepController(spec, CaptureMode.HELPER, listOf(CaptureView.PROFILE_RIGHT))
        c.onFrame(sample(0, observation(yaw = 5f)))
        val s = c.onFrame(sample(33, null))
        assertFalse(s.blindProfile)
        assertEquals(SweepPhase.SEARCHING, s.phase)
        // Nor when turning the wrong way.
        c.onFrame(sample(66, observation(yaw = -60f)))
        assertFalse(c.onFrame(sample(99, null)).blindProfile)
    }

    @Test
    fun profileStillWithAFrontalFaceIsRejected() {
        val c = SweepController(spec, CaptureMode.HELPER, listOf(CaptureView.PROFILE_RIGHT))
        holdAt(c, 80f, 0)
        val d = c.onStill(goodStill(3, yaw = 20f))
        assertNull(d.accepted)
        assertEquals(RetryReason.POSE, d.retry)
    }

    @Test
    fun aFlickeringDetectionDoesNotRestartTheBlindProfileHold() {
        val c = SweepController(spec, CaptureMode.HELPER, listOf(CaptureView.PROFILE_RIGHT))
        c.onFrame(sample(0, observation(yaw = 50f)))
        var t = step
        var status: SweepStatus
        var frame = 0
        do {
            // Every fifth frame the face is found again, still turned far.
            status = c.onFrame(sample(t, if (++frame % 5 == 0) observation(yaw = 50f) else null))
            t += step
        } while (status.trigger == null && t < 5000)
        assertEquals(CaptureView.PROFILE_RIGHT, status.trigger)
        assertTrue(t < 2 * spec.profile.holdMillis)
    }

    @Test
    fun aShotByHandIsAlwaysAccepted() {
        val c = SweepController(spec, CaptureMode.HELPER, listOf(CaptureView.PROFILE_RIGHT))
        assertEquals(CaptureView.PROFILE_RIGHT, assertNotNull(c.shootNow()).trigger)
        assertNull(c.shootNow(), "one shot at a time")
        val accepted = assertNotNull(c.onStill(goodStill(4, yaw = 20f)).accepted)
        assertEquals(4L, accepted.id)
        assertTrue(c.isDone)
    }

    @Test
    fun cameraFailureReturnsToTracking() {
        val c = SweepController(spec, CaptureMode.HELPER, listOf(CaptureView.FRONT))
        val (status, t) = holdAt(c, 0f, 0)
        assertEquals(CaptureView.FRONT, status.trigger)
        c.onStillFailed()
        assertEquals(SweepPhase.HOLDING, c.onFrame(sample(t, observation())).phase)
    }
}

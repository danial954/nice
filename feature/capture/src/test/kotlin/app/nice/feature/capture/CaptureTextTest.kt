package app.nice.feature.capture

import app.nice.face.capture.CaptureIssue
import app.nice.face.capture.CaptureMode
import app.nice.face.capture.CaptureView
import app.nice.face.capture.RetryReason
import app.nice.face.capture.SweepPhase
import app.nice.face.capture.SweepStatus
import app.nice.face.capture.TurnDirection
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class CaptureTextTest {
    @Test
    fun instructionsArePhrasedForTheMode() {
        val turn = SweepStatus(CaptureView.OBLIQUE_RIGHT, SweepPhase.TURNING, turn = TurnDirection.SUBJECT_LEFT)
        assertEquals(R.string.capture_do_turn_left_helper, instruction(turn, CaptureMode.HELPER))
        assertEquals(R.string.capture_do_turn_left_alone, instruction(turn, CaptureMode.ALONE))
        val back = turn.copy(turn = TurnDirection.SUBJECT_RIGHT)
        assertEquals(R.string.capture_do_turn_right_alone, instruction(back, CaptureMode.ALONE))
        val front = SweepStatus(CaptureView.FRONT, SweepPhase.TURNING, turn = TurnDirection.SUBJECT_RIGHT)
        assertEquals(R.string.capture_do_front_helper, instruction(front, CaptureMode.HELPER))
    }

    @Test
    fun holdingShowsHoldOrTheViewWhenBlocked() {
        val hold = SweepStatus(CaptureView.FRONT, SweepPhase.HOLDING, issues = listOf(CaptureIssue.PERSPECTIVE))
        assertEquals(R.string.capture_do_hold_alone, instruction(hold, CaptureMode.ALONE))
        val blocked = hold.copy(issues = listOf(CaptureIssue.TOO_DARK))
        assertEquals(R.string.capture_view_front, instruction(blocked, CaptureMode.ALONE))
        assertEquals(R.string.capture_issue_dark, detail(blocked, null))
    }

    @Test
    fun detailFallsBackToProfileHintAndRetry() {
        val searching = SweepStatus(CaptureView.FRONT, SweepPhase.SEARCHING, issues = listOf(CaptureIssue.NO_FACE))
        assertNull(detail(searching, null), "the instruction already says to find the face")
        val blind = SweepStatus(CaptureView.PROFILE_RIGHT, SweepPhase.HOLDING, blindProfile = true)
        assertEquals(R.string.capture_do_profile_hint, detail(blind, null))
        val plain = SweepStatus(CaptureView.FRONT, SweepPhase.HOLDING)
        assertEquals(R.string.capture_retry_blur, detail(plain, RetryReason.BLUR))
        assertEquals(R.string.capture_retry_pose, detail(plain, RetryReason.POSE))
    }

    @Test
    fun stepInstructionTurnsTowardsTheNextSide() {
        assertEquals(R.string.capture_do_turn_left_alone, stepInstruction(CaptureView.OBLIQUE_RIGHT, CaptureMode.ALONE, previousSide = 0))
        assertEquals(R.string.capture_do_turn_right_alone, stepInstruction(CaptureView.OBLIQUE_LEFT, CaptureMode.ALONE, previousSide = 1))
        assertEquals(R.string.capture_do_front_helper, stepInstruction(CaptureView.FRONT, CaptureMode.HELPER, previousSide = 0))
    }

    @Test
    fun everyIssueHasText() {
        CaptureIssue.entries.forEach { it.text() }
        CaptureView.entries.forEach { it.label() }
    }
}

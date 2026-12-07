package app.nice.feature.capture

import androidx.annotation.StringRes
import app.nice.core.data.capture.ShotRecord
import app.nice.core.data.capture.ShotSource
import app.nice.face.capture.CaptureIssue
import app.nice.face.capture.CaptureMode
import app.nice.face.capture.CaptureView
import app.nice.face.capture.RetryReason
import app.nice.face.capture.SweepPhase
import app.nice.face.capture.SweepStatus
import app.nice.face.capture.TurnDirection
import java.io.File

internal enum class CaptureStage { INTRO, CAMERA, REVIEW }

/** Camera permission as the capture screen sees it. */
internal enum class CameraPermission { Granted, NotRequested, Denied, PermanentlyDenied }

/** One still in the review grid. */
internal data class ShotUi(
    val view: CaptureView,
    val file: File?,
    val record: ShotRecord,
) {
    val fromGallery: Boolean get() = record.source == ShotSource.GALLERY
}

/** Debug read-out of the live analysis (debug builds). */
internal data class LiveReadout(
    val distanceMm: Float? = null,
    val sharpness: Float? = null,
    val luma: Float? = null,
    val yaw: Float? = null,
)

internal data class CaptureUiState(
    val stage: CaptureStage = CaptureStage.INTRO,
    val mode: CaptureMode? = null,
    /** The views of the running sweep (all views, or the one being retaken). */
    val sweepViews: List<CaptureView> = emptyList(),
    val sweep: SweepStatus? = null,
    val retry: RetryReason? = null,
    val readout: LiveReadout = LiveReadout(),
    /** Every view a set can hold, in display order, and those needed to continue. */
    val views: List<CaptureView> = emptyList(),
    val required: List<CaptureView> = emptyList(),
    val shots: Map<CaptureView, ShotUi> = emptyMap(),
    val cameraError: Boolean = false,
    val importing: Boolean = false,
    /** A gallery photo that does not look like the view it was picked for. */
    val importMismatch: CaptureView? = null,
    /** Shown after "continue" until the studio exists (phase C). */
    val saved: Boolean = false,
) {
    val missing: List<CaptureView> get() = required.filter { it !in shots }
    val canContinue: Boolean get() = missing.isEmpty()
}

/** One-shot feedback the screen plays (haptics, tones, voice, flash). */
internal sealed interface CaptureCue {
    /** A new view is the target: speak its instruction. */
    data class Step(@StringRes val instruction: Int) : CaptureCue

    /** The head entered the target window. */
    data object InWindow : CaptureCue

    /** A still is being taken. */
    data object Shutter : CaptureCue

    /** A still was accepted. */
    data object Accepted : CaptureCue

    /** The sweep is complete. */
    data object Done : CaptureCue
}

@StringRes
internal fun CaptureView.label(): Int = when (this) {
    CaptureView.FRONT -> R.string.capture_view_front
    CaptureView.OBLIQUE_RIGHT -> R.string.capture_view_oblique_right
    CaptureView.PROFILE_RIGHT -> R.string.capture_view_profile_right
    CaptureView.OBLIQUE_LEFT -> R.string.capture_view_oblique_left
    CaptureView.PROFILE_LEFT -> R.string.capture_view_profile_left
}

/** The main instruction for the current sweep status, phrased for [mode]. */
@StringRes
internal fun instruction(status: SweepStatus, mode: CaptureMode): Int {
    val helper = mode == CaptureMode.HELPER
    return when (status.phase) {
        SweepPhase.DONE -> R.string.capture_do_done
        SweepPhase.SHOOTING -> R.string.capture_do_shooting
        SweepPhase.SEARCHING -> if (helper) R.string.capture_do_find_helper else R.string.capture_do_find_alone
        SweepPhase.TURNING -> when {
            status.target == CaptureView.FRONT -> if (helper) R.string.capture_do_front_helper else R.string.capture_do_front_alone
            status.turn == TurnDirection.SUBJECT_LEFT -> if (helper) R.string.capture_do_turn_left_helper else R.string.capture_do_turn_left_alone
            else -> if (helper) R.string.capture_do_turn_right_helper else R.string.capture_do_turn_right_alone
        }
        SweepPhase.HOLDING -> if (status.issues.any { it.blocking }) {
            status.target?.label() ?: R.string.capture_do_done
        } else {
            if (helper) R.string.capture_do_hold_helper else R.string.capture_do_hold_alone
        }
    }
}

/** The instruction spoken when [view] becomes the target (before the first frame says more). */
@StringRes
internal fun stepInstruction(view: CaptureView, mode: CaptureMode, previousSide: Int): Int {
    val helper = mode == CaptureMode.HELPER
    return when {
        view == CaptureView.FRONT -> if (helper) R.string.capture_do_front_helper else R.string.capture_do_front_alone
        // Right views need a turn to the subject's left (positive yaw), unless already past it.
        view.side > previousSide -> if (helper) R.string.capture_do_turn_left_helper else R.string.capture_do_turn_left_alone
        else -> if (helper) R.string.capture_do_turn_right_helper else R.string.capture_do_turn_right_alone
    }
}

/** A secondary line: the first issue, a profile hint, or the last retry reason. */
@StringRes
internal fun detail(status: SweepStatus, retry: RetryReason?): Int? {
    val issue = status.issues.firstOrNull { it != CaptureIssue.NO_FACE || status.phase != SweepPhase.SEARCHING }
    return when {
        issue != null -> issue.text()
        status.blindProfile || (status.target?.isProfile == true && status.phase == SweepPhase.TURNING) -> R.string.capture_do_profile_hint
        retry == RetryReason.BLUR -> R.string.capture_retry_blur
        retry != null -> R.string.capture_retry_pose
        else -> null
    }
}

@StringRes
internal fun CaptureIssue.text(): Int = when (this) {
    CaptureIssue.NO_FACE -> R.string.capture_issue_no_face
    CaptureIssue.TOO_CLOSE -> R.string.capture_issue_too_close
    CaptureIssue.TOO_FAR -> R.string.capture_issue_too_far
    CaptureIssue.FACE_TOO_SMALL -> R.string.capture_issue_face_small
    CaptureIssue.FACE_TOO_BIG -> R.string.capture_issue_face_big
    CaptureIssue.OFF_CENTRE -> R.string.capture_issue_off_centre
    CaptureIssue.TOO_DARK -> R.string.capture_issue_dark
    CaptureIssue.TOO_BRIGHT -> R.string.capture_issue_bright
    CaptureIssue.UNEVEN_LIGHT -> R.string.capture_issue_uneven_light
    CaptureIssue.LOWER_CHIN -> R.string.capture_issue_lower_chin
    CaptureIssue.RAISE_CHIN -> R.string.capture_issue_raise_chin
    CaptureIssue.HEAD_TILTED -> R.string.capture_issue_tilted
    CaptureIssue.EXPRESSION -> R.string.capture_issue_expression
    CaptureIssue.EYES_CLOSED -> R.string.capture_issue_eyes
    CaptureIssue.MOVING -> R.string.capture_issue_moving
    CaptureIssue.PERSPECTIVE -> R.string.capture_issue_perspective
}

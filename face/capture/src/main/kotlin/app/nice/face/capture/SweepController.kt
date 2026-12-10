package app.nice.face.capture

import kotlin.math.abs
import kotlin.math.sign

/** Where the sweep is, for the UI. */
enum class SweepPhase {
    /** No face (and no profile fallback): look at the camera. */
    SEARCHING,

    /** The head is outside the target's yaw window: turn. */
    TURNING,

    /** In the window; a blocking issue or the hold timer is running. */
    HOLDING,

    /** A still is being taken and verified. */
    SHOOTING,

    /** Every view is taken. */
    DONE,
}

data class SweepStatus(
    /** The view being taken, null when done. */
    val target: CaptureView?,
    val phase: SweepPhase,
    val turn: TurnDirection? = null,
    /** Current issues, most important first (may include non-blocking warnings). */
    val issues: List<CaptureIssue> = emptyList(),
    /** 0–1 progress of the hold before the shot. */
    val holdProgress: Float = 0f,
    /** Non-null exactly once per shot: take a full-resolution still for this view now. */
    val trigger: CaptureView? = null,
    /** True while the profile is held without tracking (see [ProfileFallback]). */
    val blindProfile: Boolean = false,
    /** Views accepted so far, in order. */
    val completed: List<CaptureView> = emptyList(),
)

/**
 * What the full-resolution still showed: the face found by still-image detection (null if none)
 * and the light/sharpness of the face crop. [id] is the caller's handle for the stored image.
 */
data class StillResult(
    val id: Long,
    val face: FaceObservation?,
    val stats: FaceImageStats?,
)

/** Why a still was not accepted. */
enum class RetryReason { POSE, BLUR, NO_FACE }

data class AcceptedStill(
    val view: CaptureView,
    val id: Long,
    /** False for a profile accepted without a detected face (see [ProfileFallback]). */
    val poseVerified: Boolean,
    /** True if accepted below [StillLimits.minSharpness] after [StillLimits.maxAttempts]. */
    val lowQuality: Boolean,
    val face: FaceObservation?,
    val sharpness: Float?,
)

data class StillDecision(
    val accepted: AcceptedStill?,
    /** Still ids the caller may delete. */
    val discard: List<Long>,
    val retry: RetryReason?,
)

/**
 * The guided sweep as a state machine (pure; time comes from the samples):
 *
 * 1. For the current target view, every live [FrameSample] is checked: yaw inside the view's
 *    window (else a [TurnDirection]), [QualityRules] and the head's turning speed.
 * 2. When nothing blocks for [MotionLimits.holdMillis], [SweepStatus.trigger] asks for a still.
 * 3. The caller analyses the still and reports a [StillResult] to [onStill]: pose (with slack)
 *    and sharpness decide accept or retry. After [StillLimits.maxAttempts] the sharpest
 *    pose-correct still is accepted with `lowQuality`.
 * 4. Profiles: see [ProfileFallback].
 */
class SweepController(
    private val spec: CaptureSpec,
    private val mode: CaptureMode,
    views: List<CaptureView> = spec.sequence,
) {
    private val remaining = ArrayDeque(views)
    private val accepted = ArrayList<CaptureView>()
    private var holdStart: Long? = null
    private var blindSince: Long? = null
    private var lastYaw: Float? = null
    private var lastTime: Long? = null
    private var yawSpeed = 0f
    private var lastSeenYaw: Float? = null
    private var lastSeenTime: Long? = null
    private var awaiting: CaptureView? = null
    private var attempts = 0
    /** The shot in flight was asked for by hand: it is accepted whatever the checks say. */
    private var forced = false
    private var fallback: Pair<StillResult, Float>? = null

    val target: CaptureView? get() = remaining.firstOrNull()
    val completed: List<CaptureView> get() = accepted.toList()
    val isDone: Boolean get() = remaining.isEmpty()

    fun onFrame(sample: FrameSample): SweepStatus {
        val view = target ?: return SweepStatus(null, SweepPhase.DONE, completed = completed)
        if (awaiting != null) return SweepStatus(view, SweepPhase.SHOOTING, completed = completed)
        val window = spec.window(view)
        val face = sample.face
        val t = sample.timeMillis
        if (face == null) {
            lastYaw = null
            lastTime = null
            yawSpeed = 0f
            holdStart = null
            return profileFallback(view, t) ?: run {
                blindSince = null
                SweepStatus(view, SweepPhase.SEARCHING, issues = listOf(CaptureIssue.NO_FACE), completed = completed)
            }
        }
        // Detection flickers near a full profile: a frame that still sees the face turned far
        // towards the target does not restart the blind hold.
        val stillTurnedFar = view.isProfile && face.yaw.sign.toInt() == view.side && abs(face.yaw) >= spec.profile.lostAfterYawDeg
        if (!stillTurnedFar) blindSince = null
        updateSpeed(face.yaw, t)
        lastSeenYaw = face.yaw
        lastSeenTime = t
        val turn = when {
            face.yaw < window.yawMin -> TurnDirection.SUBJECT_LEFT
            face.yaw > window.yawMax -> TurnDirection.SUBJECT_RIGHT
            else -> null
        }
        val issues = QualityRules.evaluate(spec, mode, window, sample).toMutableList()
        if (turn == null && yawSpeed > spec.motion.maxYawSpeedDegPerS) issues += CaptureIssue.MOVING
        issues.sortBy { it.ordinal }
        if (turn != null) {
            holdStart = null
            return SweepStatus(view, SweepPhase.TURNING, turn = turn, issues = issues, completed = completed)
        }
        if (issues.any { it.blocking }) {
            holdStart = null
            return SweepStatus(view, SweepPhase.HOLDING, issues = issues, completed = completed)
        }
        val start = holdStart ?: t.also { holdStart = it }
        val progress = ((t - start).toFloat() / spec.motion.holdMillis).coerceIn(0f, 1f)
        return if (progress >= 1f) shoot(view, issues, blind = false) else {
            SweepStatus(view, SweepPhase.HOLDING, issues = issues, holdProgress = progress, completed = completed)
        }
    }

    /**
     * The user (or helper) presses the shutter: the current view is shot now and the still is
     * kept without pose or sharpness checks. Null if nothing can be shot.
     */
    fun shootNow(): SweepStatus? {
        val view = target ?: return null
        if (awaiting != null) return null
        forced = true
        return shoot(view, emptyList(), blind = true)
    }

    /** Lost tracking right after turning far towards a profile target: hold, then shoot blind. */
    private fun profileFallback(view: CaptureView, t: Long): SweepStatus? {
        if (!view.isProfile) return null
        val fb = spec.profile
        val seenYaw = lastSeenYaw ?: return null
        val seenAt = lastSeenTime ?: return null
        val turnedFar = seenYaw.sign.toInt() == view.side && abs(seenYaw) >= fb.lostAfterYawDeg
        val since = blindSince ?: if (turnedFar && t - seenAt <= fb.lostWithinMillis) t.also { blindSince = it } else return null
        val progress = ((t - since).toFloat() / fb.holdMillis).coerceIn(0f, 1f)
        return if (progress >= 1f) shoot(view, emptyList(), blind = true) else {
            SweepStatus(view, SweepPhase.HOLDING, holdProgress = progress, blindProfile = true, completed = completed)
        }
    }

    private fun shoot(view: CaptureView, issues: List<CaptureIssue>, blind: Boolean): SweepStatus {
        awaiting = view
        attempts++
        holdStart = null
        blindSince = null
        return SweepStatus(
            view, SweepPhase.SHOOTING, issues = issues, holdProgress = 1f, trigger = view,
            blindProfile = blind, completed = completed,
        )
    }

    private fun updateSpeed(yaw: Float, t: Long) {
        val previousYaw = lastYaw
        val previousTime = lastTime
        if (previousYaw != null && previousTime != null && t > previousTime) {
            val instant = abs(yaw - previousYaw) * MILLIS_PER_SECOND / (t - previousTime)
            val k = spec.motion.speedSmoothing
            yawSpeed += k * (instant - yawSpeed)
        }
        lastYaw = yaw
        lastTime = t
    }

    /** The still requested by the last trigger. */
    fun onStill(result: StillResult): StillDecision {
        val view = awaiting ?: return StillDecision(null, listOf(result.id), null)
        awaiting = null
        val window = spec.window(view)
        val slack = spec.still.yawSlackDeg
        val face = result.face
        val poseOk = if (face == null) {
            view.isProfile // full profiles are not detected in still images
        } else {
            face.yaw in (window.yawMin - slack)..(window.yawMax + slack) && abs(face.pitch) <= window.maxPitchDeg + slack
        }
        val sharpness = result.stats?.sharpness
        val sharp = sharpness != null && sharpness >= spec.still.minSharpness
        if (forced) {
            forced = false
            return accept(view, result, lowQuality = !sharp, discard = listOfNotNull(fallback?.first?.id))
        }
        if (poseOk && sharp) return accept(view, result, lowQuality = false, discard = listOfNotNull(fallback?.first?.id))
        val discard = ArrayList<Long>()
        if (poseOk) {
            val best = fallback
            if (best == null || (sharpness ?: 0f) > best.second) {
                best?.let { discard += it.first.id }
                fallback = result to (sharpness ?: 0f)
            } else {
                discard += result.id
            }
        } else {
            discard += result.id
        }
        val reason = when {
            !poseOk && face == null -> RetryReason.NO_FACE
            !poseOk -> RetryReason.POSE
            else -> RetryReason.BLUR
        }
        val best = fallback
        if (attempts >= spec.still.maxAttempts && best != null) {
            return accept(view, best.first, lowQuality = true, discard = discard)
        }
        return StillDecision(null, discard, reason)
    }

    /** The still could not be taken (camera error): go back to tracking the same view. */
    fun onStillFailed() {
        awaiting = null
        forced = false
    }

    private fun accept(view: CaptureView, result: StillResult, lowQuality: Boolean, discard: List<Long>): StillDecision {
        remaining.removeFirst()
        accepted += view
        attempts = 0
        fallback = null
        return StillDecision(
            accepted = AcceptedStill(
                view = view,
                id = result.id,
                poseVerified = result.face != null,
                lowQuality = lowQuality,
                face = result.face,
                sharpness = result.stats?.sharpness,
            ),
            discard = discard.filter { it != result.id },
            retry = null,
        )
    }

    private companion object {
        const val MILLIS_PER_SECOND = 1000f
    }
}

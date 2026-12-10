package app.nice.face.capture

import kotlin.math.abs

/**
 * Something that keeps a frame from being a good still, in priority order (the UI shows the
 * first one). A blocking issue stops the hold; a non-blocking one is only a warning.
 */
enum class CaptureIssue(val blocking: Boolean) {
    NO_FACE(true),
    TOO_CLOSE(true),
    TOO_FAR(true),
    FACE_TOO_SMALL(true),
    FACE_TOO_BIG(true),
    OFF_CENTRE(true),
    TOO_DARK(true),
    TOO_BRIGHT(true),
    UNEVEN_LIGHT(true),
    /** Looking up: lower the chin. */
    LOWER_CHIN(true),
    /** Looking down: raise the chin. */
    RAISE_CHIN(true),
    HEAD_TILTED(true),
    EXPRESSION(true),
    EYES_CLOSED(true),
    MOVING(true),
    /** Closer than recommended: allowed, but the perspective enlarges the nose. */
    PERSPECTIVE(false),
}

/** What the analysis produced for one live frame. */
data class FrameSample(
    val timeMillis: Long,
    val face: FaceObservation?,
    val stats: FaceImageStats? = null,
    val expression: Expression? = null,
    /** Camera-to-face distance, or null when the camera's focal length is unknown. */
    val distanceMm: Float? = null,
)

/** Frame checks that do not depend on time (pose window and motion are the sweep's job). */
object QualityRules {
    fun evaluate(spec: CaptureSpec, mode: CaptureMode, window: ViewWindow, sample: FrameSample): List<CaptureIssue> {
        val face = sample.face ?: return listOf(CaptureIssue.NO_FACE)
        val issues = ArrayList<CaptureIssue>()
        // The distance comes from the iris size, which is meaningless on a face seen from the side
        // (profile views, where the eyes are not checked either).
        sample.distanceMm?.takeIf { window.checkEyes }?.let { d ->
            val limits = spec.distanceMm.getValue(mode)
            when {
                d < limits.min -> issues += CaptureIssue.TOO_CLOSE
                d > limits.max -> issues += CaptureIssue.TOO_FAR
                d < limits.recommended -> issues += CaptureIssue.PERSPECTIVE
            }
        }
        val framing = spec.framing
        when {
            face.box.height < framing.minFaceHeight -> issues += CaptureIssue.FACE_TOO_SMALL
            face.box.height > framing.maxFaceHeight -> issues += CaptureIssue.FACE_TOO_BIG
        }
        if (abs(face.box.centreX - 0.5f) > framing.maxCentreOffset || abs(face.box.centreY - 0.5f) > framing.maxCentreOffset) {
            issues += CaptureIssue.OFF_CENTRE
        }
        sample.stats?.let { s ->
            val light = spec.light
            when {
                s.meanLuma < light.minLuma -> issues += CaptureIssue.TOO_DARK
                s.meanLuma > light.maxLuma -> issues += CaptureIssue.TOO_BRIGHT
                window.checkLightBalance && s.imbalance > light.maxImbalance -> issues += CaptureIssue.UNEVEN_LIGHT
            }
        }
        when {
            face.pitch > window.maxPitchDeg -> issues += CaptureIssue.LOWER_CHIN
            face.pitch < -window.maxPitchDeg -> issues += CaptureIssue.RAISE_CHIN
        }
        if (abs(face.roll) > window.maxRollDeg) issues += CaptureIssue.HEAD_TILTED
        sample.expression?.let { e ->
            val limits = spec.expression
            if (e.smile > limits.maxSmile || e.jawOpen > limits.maxJawOpen) issues += CaptureIssue.EXPRESSION
            if (window.checkEyes && maxOf(e.blinkLeft, e.blinkRight) > limits.maxBlink) issues += CaptureIssue.EYES_CLOSED
        }
        return issues.sortedBy { it.ordinal }
    }
}

package app.nice.face.capture

import kotlin.math.abs
import kotlin.math.sign

/** Which view a single photo shows (gallery import, still verification). Pure. */
object ViewClassifier {
    /**
     * The view whose yaw window (widened by [StillLimits.yawSlackDeg]) contains the face's yaw,
     * nearest window centre first; null if none does or no face was found.
     */
    fun classify(spec: CaptureSpec, face: FaceObservation?): CaptureView? {
        face ?: return null
        val slack = spec.still.yawSlackDeg
        return spec.views
            .filter { (_, w) -> face.yaw in (w.yawMin - slack)..(w.yawMax + slack) }
            .minByOrNull { (_, w) -> abs(face.yaw - w.centre) }
            ?.key
    }

    /**
     * Whether a photo can serve as [view]. A profile without a detected face is accepted
     * (Face Landmarker does not detect full profiles) but is not pose-verified. A profile with a
     * face is accepted when it is turned clearly to the right side: the detector under-reads the
     * angle of strongly turned heads.
     */
    fun matches(spec: CaptureSpec, view: CaptureView, face: FaceObservation?): Boolean = when {
        face == null -> view.isProfile
        view.isProfile -> face.yaw.sign.toInt() == view.side && abs(face.yaw) >= spec.profile.lostAfterYawDeg
        else -> classify(spec, face) == view
    }
}

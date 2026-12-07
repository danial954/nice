package app.nice.face.capture

/**
 * The still views of a capture set, named by the side of the face that is shown (clinical
 * convention: a right profile shows the right side of the face).
 *
 * Yaw convention (see [app.nice.face.geometry.FacePose.yawDegrees], un-mirrored image): the
 * subject turning to their own left gives a positive yaw and shows their right side, so the
 * RIGHT views have positive yaw.
 */
enum class CaptureView(val side: Int) {
    FRONT(0),
    OBLIQUE_RIGHT(+1),
    PROFILE_RIGHT(+1),
    OBLIQUE_LEFT(-1),
    PROFILE_LEFT(-1),
    ;

    val isProfile: Boolean get() = this == PROFILE_RIGHT || this == PROFILE_LEFT
}

/** Who holds the phone. */
enum class CaptureMode {
    /** Someone else holds the phone: rear camera at about a metre, zoomed (recommended). */
    HELPER,

    /** Selfie: front camera at arm's length (perspective enlarges the nose; warned). */
    ALONE,
}

/** Which way the subject should turn their head, in their own terms. */
enum class TurnDirection {
    /** Towards the subject's own left (yaw increases). */
    SUBJECT_LEFT,

    /** Towards the subject's own right (yaw decreases). */
    SUBJECT_RIGHT,
}

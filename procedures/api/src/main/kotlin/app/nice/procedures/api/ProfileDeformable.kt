package app.nice.procedures.api

import app.nice.face.geometry.Vec2
import app.nice.face.geometry.profile.ProfilePoint
import app.nice.face.geometry.warp.ImageField

/**
 * A face profile in a still photo: soft-tissue points on the outline, in image pixels.
 *
 * Profile photos have no face mesh (Face Landmarker does not see full profiles), so procedures
 * that change the profile work in the image plane instead of the 3D face frame.
 */
interface ProfileGeometry {
    /** +1 when the face looks towards +x in the image, −1 towards −x. */
    val facing: Float

    /** Image pixels per face millimetre (an estimate: see the studio's profile scale). */
    val pixelsPerMm: Float

    /** The point, or null if the outline did not show it reliably. */
    fun point(p: ProfilePoint): Vec2?
}

/**
 * Optional contract for procedures that can change a profile photo. [profileField] returns the
 * image displacement field for [values] (zero far from the region, smooth, in pixels), or null
 * when the profile lacks the points the procedure needs. Parameters that do not show in profile
 * (e.g. alar width) are ignored.
 */
interface ProfileDeformable {
    fun profileField(profile: ProfileGeometry, values: ParameterValues): ImageField?
}

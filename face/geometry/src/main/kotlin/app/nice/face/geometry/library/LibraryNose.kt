package app.nice.face.geometry.library

import app.nice.face.geometry.Vec2
import app.nice.face.geometry.profile.PixelBox

/**
 * One nose of the 3D library (exported by `tools/lab/nose_library/export_app_assets.py`).
 * Lengths are in the mesh's units: y up, z forward out of the face.
 *
 * @property outlineZ, outlineY the midline silhouette from the nasion (first) to the subnasale.
 * @property tipIndex index of the pronasale in the outline.
 * @property halfWidthT heights as a share of subnasale (0) → nasion (1).
 * @property halfWidth front-view half-width of the nose at those heights.
 * @property frontOriginX, frontOriginY pixel of the mesh point x = 0, y = 0 in the front normal map.
 * @property sideOriginX, sideOriginY pixel of the mesh point z = 0, y = 0 in the side normal map
 *   (nose pointing right).
 */
class LibraryNose(
    val id: String,
    val outlineZ: FloatArray,
    val outlineY: FloatArray,
    val tipIndex: Int,
    val nasionY: Float,
    val subnasaleY: Float,
    val halfWidthT: FloatArray,
    val halfWidth: FloatArray,
    val pixelsPerUnit: Float,
    val frontOriginX: Float,
    val frontOriginY: Float,
    val sideOriginX: Float,
    val sideOriginY: Float,
) {
    init {
        require(outlineZ.size == outlineY.size && outlineZ.size > 2) { "Bad outline" }
        require(tipIndex in 1 until outlineZ.size - 1) { "Bad tip index" }
        require(halfWidthT.size == halfWidth.size && halfWidth.isNotEmpty()) { "Bad widths" }
    }

    /** Half-width at height share [t] (linear, clamped at the ends). */
    fun halfWidthAt(t: Float): Float {
        if (t <= halfWidthT.first()) return halfWidth.first()
        for (i in 1 until halfWidthT.size) {
            if (t <= halfWidthT[i]) {
                val k = (t - halfWidthT[i - 1]) / (halfWidthT[i] - halfWidthT[i - 1])
                return halfWidth[i - 1] + k * (halfWidth[i] - halfWidth[i - 1])
            }
        }
        return halfWidth.last()
    }
}

/** Normal-map pixel (u, v) → photo pixel: x = a·u + b·v + c, y = d·u + e·v + f. */
data class MapToPhoto(val a: Float, val b: Float, val c: Float, val d: Float, val e: Float, val f: Float) {
    fun map(u: Float, v: Float) = Vec2(a * u + b * v + c, d * u + e * v + f)
}

/**
 * A library nose placed on one photo.
 *
 * @property field the displacement that reshapes the photo's nose into the library nose.
 * @property box the photo region the field is applied to.
 * @property map where the nose's normal map goes.
 * @property side true: the side normal map is used (profile), false: the front one.
 * @property mirrored the face looks towards −x: the side normals' x is inverted.
 * @property noseLength a length of the nose on this photo (pixels), the unit of margins.
 * @property cover photo points of the old nose base after the warp (front only): the image model
 *   may repaint there too.
 * @property silhouetteX, silhouetteY the person's outline after the warp (profile only).
 * @property roll how far the nose leans in the photo (front only), radians, clockwise positive:
 *   the normal map's directions are turned by this much.
 */
class LibraryFit(
    val field: RbfField,
    val box: PixelBox,
    val map: MapToPhoto,
    val side: Boolean,
    val mirrored: Boolean,
    val noseLength: Float,
    val cover: List<Vec2> = emptyList(),
    val silhouetteX: FloatArray? = null,
    val silhouetteY: FloatArray? = null,
    val roll: Float = 0f,
)

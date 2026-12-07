package app.nice.face.engine.still

import app.nice.face.geometry.profile.PixelBox
import kotlin.math.max
import kotlin.math.min

/**
 * Where to cut a still for the studio: the head, at full resolution, instead of the whole frame
 * (a helper photo shows the upper body, so the nose would be ~70 px long and hard to see).
 * Pure functions; [StudioAnalyzer] does the decoding.
 */
object StillFraming {
    /** Width / height of the studio crop (portrait, like the photo area). */
    const val ASPECT = 3f / 4f

    /** Face height (landmark box) → crop height: forehead above, chin and a little neck below. */
    const val FACE_MARGIN = 1.9f

    /** Extra room above the crown in profile crops (the outline must not touch the top border). */
    const val CROWN_MARGIN = 0.08f

    /**
     * Crop around a face landmark box (front / oblique), [ASPECT], centred slightly below the box
     * centre, clamped into the image. Coordinates in the same pixels as the box.
     */
    fun aroundFace(box: PixelBox, imageWidth: Int, imageHeight: Int): PixelBox {
        val height = box.height * FACE_MARGIN
        val width = max(height * ASPECT, box.width * FACE_MARGIN / 1.4f)
        val cx = box.left + box.width / 2f
        val cy = box.top + box.height * 0.55f
        return fit(cx, cy, width, max(height, width / ASPECT), imageWidth, imageHeight)
    }

    /**
     * Crop around a head box from the person mask (profile): keeps the crown with a margin and
     * extends the square head box to [ASPECT].
     */
    fun aroundHead(box: PixelBox, imageWidth: Int, imageHeight: Int): PixelBox {
        val width = box.width.toFloat()
        val height = max(box.height.toFloat(), width / ASPECT)
        val top = box.top - CROWN_MARGIN * height
        return fit(box.left + width / 2f, top + height / 2f, width, height, imageWidth, imageHeight)
    }

    /** A box of [w]×[h] centred at ([cx], [cy]), shifted (not shrunk) into the image, then clipped. */
    private fun fit(cx: Float, cy: Float, w: Float, h: Float, imageWidth: Int, imageHeight: Int): PixelBox {
        val cw = min(w, imageWidth.toFloat())
        val ch = min(h, imageHeight.toFloat())
        val left = (cx - cw / 2f).coerceIn(0f, imageWidth - cw)
        val top = (cy - ch / 2f).coerceIn(0f, imageHeight - ch)
        return PixelBox(left.toInt(), top.toInt(), min(imageWidth, (left + cw).toInt()), min(imageHeight, (top + ch).toInt()))
    }

    /**
     * The rectangle of the stored (raw, un-rotated) JPEG that shows [upright] of the upright
     * image. The upright image is the raw one mirrored ([mirror]) and then rotated clockwise by
     * [rotation] degrees (EXIF), as `StillAnalyzer.decodeUpright` builds it.
     */
    fun rawRect(upright: PixelBox, rotation: Int, mirror: Boolean, rawWidth: Int, rawHeight: Int): PixelBox {
        val (u0, v0, u1, v1) = upright
        // Inverse rotation: upright → mirrored-raw coordinates.
        val r = when (Math.floorMod(rotation, 360)) {
            90 -> PixelBox(v0, rawHeight - u1, v1, rawHeight - u0)
            180 -> PixelBox(rawWidth - u1, rawHeight - v1, rawWidth - u0, rawHeight - v0)
            270 -> PixelBox(rawWidth - v1, u0, rawWidth - v0, u1)
            else -> upright
        }
        val m = if (mirror) PixelBox(rawWidth - r.right, r.top, rawWidth - r.left, r.bottom) else r
        return PixelBox(
            m.left.coerceIn(0, rawWidth), m.top.coerceIn(0, rawHeight),
            m.right.coerceIn(0, rawWidth), m.bottom.coerceIn(0, rawHeight),
        )
    }
}

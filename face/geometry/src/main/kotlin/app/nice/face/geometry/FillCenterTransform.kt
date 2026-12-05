package app.nice.face.geometry

import kotlin.math.max

/**
 * Maps points of a content image (e.g. the camera frame) onto a view that shows it scaled to
 * fill and centred (crop the overflow) — the same rule as CameraX PreviewView FILL_CENTER.
 */
class FillCenterTransform(
    contentWidth: Float,
    contentHeight: Float,
    viewWidth: Float,
    viewHeight: Float,
) {
    init {
        require(contentWidth > 0 && contentHeight > 0) { "Content size must be positive" }
    }

    val scale: Float = max(viewWidth / contentWidth, viewHeight / contentHeight)
    val offsetX: Float = (viewWidth - contentWidth * scale) / 2f
    val offsetY: Float = (viewHeight - contentHeight * scale) / 2f

    fun mapX(x: Float): Float = x * scale + offsetX

    fun mapY(y: Float): Float = y * scale + offsetY
}

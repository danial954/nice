package app.nice.face.capture

import kotlin.math.max

/**
 * Camera-to-face distance from the iris (pinhole model): an adult's visible iris is about
 * 11.7 mm across with little variation, so distance = focal length (px) × iris (mm) / iris (px).
 */
object DistanceEstimator {
    fun distanceMm(irisDiameterPx: Float, focalLengthPx: Float, irisDiameterMm: Float): Float? =
        if (irisDiameterPx <= 0f || focalLengthPx <= 0f) null else focalLengthPx * irisDiameterMm / irisDiameterPx

    /**
     * Focal length in pixels of an image of [imageWidth] × [imageHeight] (any orientation) taken
     * with a lens of [focalLengthMm] on a sensor of [sensorWidthMm] × [sensorHeightMm], digitally
     * zoomed by [zoomRatio]. Long sides are matched to long sides; when the stream is cropped to
     * another aspect ratio, the uncropped side gives the true scale (the cropped one, divided by
     * the full sensor side, would underestimate it), hence the max.
     */
    fun focalLengthPx(
        focalLengthMm: Float,
        sensorWidthMm: Float,
        sensorHeightMm: Float,
        imageWidth: Int,
        imageHeight: Int,
        zoomRatio: Float = 1f,
    ): Float? {
        if (focalLengthMm <= 0f || sensorWidthMm <= 0f || sensorHeightMm <= 0f || imageWidth <= 0 || imageHeight <= 0) return null
        val sensorLong = max(sensorWidthMm, sensorHeightMm)
        val sensorShort = minOf(sensorWidthMm, sensorHeightMm)
        val imageLong = max(imageWidth, imageHeight).toFloat()
        val imageShort = minOf(imageWidth, imageHeight).toFloat()
        val pixelsPerMm = max(imageLong / sensorLong, imageShort / sensorShort)
        return focalLengthMm * pixelsPerMm * zoomRatio.coerceAtLeast(1f)
    }
}

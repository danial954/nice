package app.nice.face.engine

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.util.Log
import app.nice.face.capture.FaceImageStats
import app.nice.face.capture.FaceMeasurer
import app.nice.face.capture.FaceObservation
import app.nice.face.capture.ImageQuality
import app.nice.face.capture.NormBox
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarker
import java.io.File
import kotlin.math.max

/** What a still shows. Landmarks are in pixels of the upright still (never mirrored). */
class StillAnalysis(
    val face: FaceObservation?,
    val stats: FaceImageStats?,
    /** Upright size of the original still. */
    val width: Int,
    val height: Int,
)

/**
 * Analyses a full-resolution still (a capture or a gallery photo): decodes it upright (EXIF) with
 * its long side at most `analysisLongSide`, runs Face Landmarker in IMAGE mode (CPU: one-off
 * runs, no GPU warm-up) and measures light and sharpness of the face crop.
 *
 * Face Landmarker does not detect full profiles; for those the caller passes the last tracked
 * face box ([fallbackBox]) so light and sharpness can still be measured.
 *
 * Blocking: call from a background thread. Not thread-safe; one instance per screen.
 */
class StillAnalyzer(
    context: Context,
    private val modelAssetPath: String = FaceTrackerConfig().modelAssetPath,
) : AutoCloseable {
    private val appContext = context.applicationContext
    private var landmarker: FaceLandmarker? = null

    fun analyze(file: File, analysisLongSide: Int, cropSampleWidth: Int, fallbackBox: NormBox? = null): StillAnalysis? {
        val bitmap = decodeUpright(file, analysisLongSide) ?: return null
        try {
            val (width, height) = originalUprightSize(file)
            val detector = landmarker ?: runCatching { create() }
                .onFailure { Log.w(TAG, "Face Landmarker unavailable", it) }
                .getOrNull()?.also { landmarker = it }
            val landmarks = detector?.detect(BitmapImageBuilder(bitmap).build())?.faceLandmarks()?.firstOrNull()
            val face = landmarks?.let { lm ->
                val points = FloatArray(lm.size * 3)
                lm.forEachIndexed { i, p ->
                    points[i * 3] = p.x() * bitmap.width
                    points[i * 3 + 1] = p.y() * bitmap.height
                    points[i * 3 + 2] = p.z() * bitmap.width
                }
                FaceMeasurer.measure(points, bitmap.width, bitmap.height, mirrored = false)
            }
            val box = face?.box?.expanded(CROP_MARGIN) ?: fallbackBox
            val stats = box?.let { cropStats(bitmap, it, cropSampleWidth) }
            return StillAnalysis(face, stats, width, height)
        } finally {
            bitmap.recycle()
        }
    }

    private fun cropStats(bitmap: Bitmap, box: NormBox, sampleWidth: Int): FaceImageStats? {
        val x0 = (box.left * bitmap.width).toInt().coerceIn(0, bitmap.width - 1)
        val y0 = (box.top * bitmap.height).toInt().coerceIn(0, bitmap.height - 1)
        val w = ((box.right * bitmap.width).toInt() - x0).coerceIn(0, bitmap.width - x0)
        val h = ((box.bottom * bitmap.height).toInt() - y0).coerceIn(0, bitmap.height - y0)
        if (w < 2 || h < 2) return null
        val pixels = IntArray(w * h)
        bitmap.getPixels(pixels, 0, w, x0, y0, w, h)
        return ImageQuality.sampleLuma(pixels, w, h, NormBox(0f, 0f, 1f, 1f), sampleWidth)?.analyze()
    }

    private fun create(): FaceLandmarker {
        val base = BaseOptions.builder()
            .setModelAssetPath(modelAssetPath)
            .setDelegate(Delegate.CPU)
            .build()
        val options = FaceLandmarker.FaceLandmarkerOptions.builder()
            .setBaseOptions(base)
            .setRunningMode(RunningMode.IMAGE)
            .setNumFaces(1)
            .build()
        return FaceLandmarker.createFromOptions(appContext, options)
    }

    override fun close() {
        landmarker?.close()
        landmarker = null
    }

    companion object {
        private const val TAG = "StillAnalyzer"

        /** The face crop for light/sharpness is the landmark box grown by this much per side. */
        private const val CROP_MARGIN = 0.05f

        /** EXIF rotation in degrees and whether the image is mirrored. */
        internal fun exifTransform(file: File): Pair<Int, Boolean> = runCatching {
            when (ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90 to false
                ExifInterface.ORIENTATION_ROTATE_180 -> 180 to false
                ExifInterface.ORIENTATION_ROTATE_270 -> 270 to false
                ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> 0 to true
                ExifInterface.ORIENTATION_TRANSPOSE -> 90 to true
                ExifInterface.ORIENTATION_TRANSVERSE -> 270 to true
                ExifInterface.ORIENTATION_FLIP_VERTICAL -> 180 to true
                else -> 0 to false
            }
        }.getOrDefault(0 to false)

        /** Size of the still once turned upright. */
        fun originalUprightSize(file: File): Pair<Int, Int> {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.path, bounds)
            val (rotation, _) = exifTransform(file)
            return if (rotation % 180 == 0) bounds.outWidth to bounds.outHeight else bounds.outHeight to bounds.outWidth
        }

        /**
         * Decodes [file] upright with its long side at most [longSide] (power-of-two subsampling,
         * then an exact scale), or null if it is not an image.
         */
        fun decodeUpright(file: File, longSide: Int): Bitmap? {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.path, bounds)
            val long = max(bounds.outWidth, bounds.outHeight)
            if (long <= 0) return null
            var sample = 1
            while (long / (sample * 2) >= longSide) sample *= 2
            val decoded = BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
            val (rotation, mirror) = exifTransform(file)
            val scale = minOf(1f, longSide.toFloat() / max(decoded.width, decoded.height))
            if (rotation == 0 && !mirror && scale == 1f) return decoded
            val matrix = Matrix().apply {
                postScale(if (mirror) -scale else scale, scale)
                postRotate(rotation.toFloat())
            }
            return Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true).also {
                if (it !== decoded) decoded.recycle()
            }
        }
    }
}

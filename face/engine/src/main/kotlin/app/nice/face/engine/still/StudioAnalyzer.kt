package app.nice.face.engine.still

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapRegionDecoder
import android.graphics.Matrix
import android.graphics.Rect
import android.os.Build
import android.util.Log
import app.nice.face.engine.FaceTrackerConfig
import app.nice.face.engine.StillAnalyzer
import app.nice.face.geometry.Vec2
import app.nice.face.geometry.profile.ProbabilityMask
import app.nice.face.geometry.profile.PixelBox
import app.nice.face.geometry.profile.ProfileAnalyzer
import app.nice.face.geometry.profile.ProfileLandmarks
import app.nice.face.geometry.profile.RgbImage
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.framework.image.ByteBufferExtractor
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarker
import com.google.mediapipe.tasks.vision.imagesegmenter.ImageSegmenter
import java.io.File
import java.nio.ByteOrder
import kotlin.math.max
import kotlin.math.min

/** A decoded still with what the analysis found on it. */
class StudioPhoto(val bitmap: Bitmap, val geometry: StillGeometry, val analysisMillis: Long)

/**
 * Analyses a capture still for the photo studio (blocking: call from a background thread; one
 * instance per screen, not thread-safe):
 *
 * - decodes the head region upright at full resolution (long side at most `longSide`,
 *   [StillFraming]); the whole still only if no face / head is found;
 * - Face Landmarker (IMAGE mode, CPU) for the face mesh — front and oblique views;
 * - profile view: MediaPipe Selfie Segmenter on the whole still gives the head box, a second pass
 *   on the head crop gives the person mask, and [ProfileAnalyzer] finds the profile points on its
 *   outline (the method of the accuracy lab, `tools/lab/accuracy`).
 */
class StudioAnalyzer(
    context: Context,
    private val landmarkerAsset: String = FaceTrackerConfig().modelAssetPath,
    private val segmenterAsset: String = SEGMENTER_ASSET,
) : AutoCloseable {
    private val appContext = context.applicationContext
    private var landmarker: FaceLandmarker? = null
    private var segmenter: ImageSegmenter? = null

    fun analyze(file: File, kind: StudioViewKind, longSide: Int, maxProfileCrop: Int): StudioPhoto? {
        val started = System.nanoTime()
        val bitmap = decodeHead(file, kind, longSide) ?: StillAnalyzer.decodeUpright(file, longSide) ?: return null
        val landmarks = runCatching { landmarks(bitmap) }.onFailure { Log.w(TAG, "Face Landmarker failed", it) }.getOrNull()
        val profile = if (kind == StudioViewKind.PROFILE) {
            runCatching { profile(bitmap, landmarks, maxProfileCrop) }.onFailure { Log.w(TAG, "Profile analysis failed", it) }.getOrNull()
        } else {
            null
        }
        val geometry = StillGeometry(kind, bitmap.width, bitmap.height, landmarks, profile)
        return StudioPhoto(bitmap, geometry, (System.nanoTime() - started) / NANOS_PER_MILLI)
    }

    /**
     * The head of the still at full resolution (long side at most [longSide]), framed by
     * [StillFraming]: a small overview finds the face (landmarks) or, in profile, the head (person
     * mask); only that region of the JPEG is decoded. Null if neither is found (the caller then
     * shows the whole still).
     */
    private fun decodeHead(file: File, kind: StudioViewKind, longSide: Int): Bitmap? {
        val overview = StillAnalyzer.decodeUpright(file, OVERVIEW_LONG_SIDE) ?: return null
        val ow = overview.width
        val oh = overview.height
        val found = runCatching {
            if (kind == StudioViewKind.PROFILE) {
                personMask(overview)?.let { ProfileAnalyzer.headBox(it) }?.let { StillFraming.aroundHead(it, ow, oh) }
            } else {
                landmarks(overview)?.let { faceBox(it) }?.let { StillFraming.aroundFace(it, ow, oh) }
            }
        }.onFailure { Log.w(TAG, "Head framing failed", it) }.getOrNull()
        overview.recycle()
        val box = found ?: return null
        val (uprightWidth, uprightHeight) = StillAnalyzer.originalUprightSize(file)
        val s = uprightWidth.toFloat() / ow
        val upright = PixelBox(
            (box.left * s).toInt().coerceIn(0, uprightWidth), (box.top * s).toInt().coerceIn(0, uprightHeight),
            (box.right * s).toInt().coerceIn(0, uprightWidth), (box.bottom * s).toInt().coerceIn(0, uprightHeight),
        )
        return runCatching { decodeRegionUpright(file, upright, longSide) }.onFailure { Log.w(TAG, "Region decode failed", it) }.getOrNull()
    }

    private fun decodeRegionUpright(file: File, upright: PixelBox, longSide: Int): Bitmap? {
        val (rotation, mirror) = StillAnalyzer.exifTransform(file)
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, bounds)
        val raw = StillFraming.rawRect(upright, rotation, mirror, bounds.outWidth, bounds.outHeight)
        if (raw.width < MIN_CROP || raw.height < MIN_CROP) return null
        val decoder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            BitmapRegionDecoder.newInstance(file.path)
        } else {
            @Suppress("DEPRECATION")
            BitmapRegionDecoder.newInstance(file.path, false)
        } ?: return null
        try {
            var sample = 1
            while (max(raw.width, raw.height) / (sample * 2) >= longSide) sample *= 2
            val region = decoder.decodeRegion(
                Rect(raw.left, raw.top, raw.right, raw.bottom),
                BitmapFactory.Options().apply { inSampleSize = sample },
            ) ?: return null
            val scale = min(1f, longSide.toFloat() / max(region.width, region.height))
            if (rotation == 0 && !mirror && scale == 1f) return region
            val matrix = Matrix().apply {
                postScale(if (mirror) -scale else scale, scale)
                postRotate(rotation.toFloat())
            }
            return Bitmap.createBitmap(region, 0, 0, region.width, region.height, matrix, true).also {
                if (it !== region) region.recycle()
            }
        } finally {
            decoder.recycle()
        }
    }

    private fun landmarks(bitmap: Bitmap): FloatArray? {
        val detector = landmarker ?: createLandmarker().also { landmarker = it }
        val lm = detector.detect(BitmapImageBuilder(bitmap).build()).faceLandmarks().firstOrNull() ?: return null
        val points = FloatArray(lm.size * 3)
        lm.forEachIndexed { i, p ->
            points[i * 3] = p.x() * bitmap.width
            points[i * 3 + 1] = p.y() * bitmap.height
            points[i * 3 + 2] = p.z() * bitmap.width
        }
        return points
    }

    private fun profile(bitmap: Bitmap, landmarks: FloatArray?, maxCrop: Int): ProfileLandmarks? = run {
        val whole = personMask(bitmap) ?: return@run null
        val box = ProfileAnalyzer.headBox(whole) ?: return@run null
        if (box.width < MIN_CROP || box.height < MIN_CROP) return@run null
        val crop = Bitmap.createBitmap(bitmap, box.left, box.top, box.width, box.height)
        // Large crops are analysed smaller (the lab's crops were 1000–2600 px; above this size the
        // outline gains nothing but time and memory).
        val scale = min(1f, maxCrop.toFloat() / max(crop.width, crop.height))
        val work = if (scale < 1f) {
            Bitmap.createScaledBitmap(crop, (crop.width * scale).toInt(), (crop.height * scale).toInt(), true)
        } else {
            crop
        }
        try {
            val mask = personMask(work) ?: return@run null
            val pixels = IntArray(work.width * work.height)
            work.getPixels(pixels, 0, work.width, 0, 0, work.width, work.height)
            val image = RgbImage.fromArgb(pixels, work.width, work.height)
            val facingHint = landmarks?.let { if (it[NOSE_TIP * 3] > meanX(it)) 1f else -1f }
            ProfileAnalyzer.analyze(image, mask, facingHint)?.let { found ->
                val points = found.points.mapValues { (_, p) ->
                    Vec2(box.left + p.x / scale, box.top + p.y / scale)
                }
                ProfileLandmarks(points, found.facing)
            }
        } finally {
            if (work !== crop) work.recycle()
            if (crop !== bitmap) crop.recycle()
        }
    }

    /** Person confidence per pixel of [bitmap] (resized to the bitmap if the model's mask is smaller). */
    private fun personMask(bitmap: Bitmap): ProbabilityMask? {
        val seg = segmenter ?: createSegmenter().also { segmenter = it }
        val result = seg.segment(BitmapImageBuilder(bitmap).build())
        val masks = result.confidenceMasks()
        if (!masks.isPresent || masks.get().isEmpty()) return null
        val image = masks.get()[0]
        val floats = ByteBufferExtractor.extract(image).order(ByteOrder.nativeOrder()).asFloatBuffer()
        val mw = image.width
        val mh = image.height
        val raw = FloatArray(mw * mh) { floats.get(it) }
        if (mw == bitmap.width && mh == bitmap.height) return ProbabilityMask(mw, mh, raw)
        return ProbabilityMask(bitmap.width, bitmap.height, resize(raw, mw, mh, bitmap.width, bitmap.height))
    }

    private fun createLandmarker(): FaceLandmarker = FaceLandmarker.createFromOptions(
        appContext,
        FaceLandmarker.FaceLandmarkerOptions.builder()
            .setBaseOptions(BaseOptions.builder().setModelAssetPath(landmarkerAsset).setDelegate(Delegate.CPU).build())
            .setRunningMode(RunningMode.IMAGE)
            .setNumFaces(1)
            .build(),
    )

    private fun createSegmenter(): ImageSegmenter = ImageSegmenter.createFromOptions(
        appContext,
        ImageSegmenter.ImageSegmenterOptions.builder()
            .setBaseOptions(BaseOptions.builder().setModelAssetPath(segmenterAsset).setDelegate(Delegate.CPU).build())
            .setRunningMode(RunningMode.IMAGE)
            .setOutputConfidenceMasks(true)
            .setOutputCategoryMask(false)
            .build(),
    )

    override fun close() {
        landmarker?.close()
        landmarker = null
        segmenter?.close()
        segmenter = null
    }

    companion object {
        /** MediaPipe Selfie Segmenter (square 256×256), bundled in the engine's assets. */
        const val SEGMENTER_ASSET = "selfie_segmenter.tflite"

        private const val TAG = "StudioAnalyzer"
        private const val NANOS_PER_MILLI = 1_000_000L
        private const val NOSE_TIP = 4
        private const val FACE_POINTS = 468
        private const val MIN_CROP = 32

        /** Long side of the overview that finds the face before the full-resolution crop. */
        private const val OVERVIEW_LONG_SIDE = 1024

        /** Bounding box of the face mesh points (not the iris points). */
        private fun faceBox(points: FloatArray): PixelBox {
            var x0 = Float.MAX_VALUE; var y0 = Float.MAX_VALUE; var x1 = -Float.MAX_VALUE; var y1 = -Float.MAX_VALUE
            for (i in 0 until FACE_POINTS) {
                x0 = min(x0, points[i * 3]); x1 = max(x1, points[i * 3])
                y0 = min(y0, points[i * 3 + 1]); y1 = max(y1, points[i * 3 + 1])
            }
            return PixelBox(x0.toInt(), y0.toInt(), x1.toInt(), y1.toInt())
        }

        private fun meanX(points: FloatArray): Float {
            var s = 0f
            for (i in 0 until FACE_POINTS) s += points[i * 3]
            return s / FACE_POINTS
        }

        /** Bilinear resize of a float mask (pixel centres aligned). */
        internal fun resize(src: FloatArray, sw: Int, sh: Int, dw: Int, dh: Int): FloatArray {
            val out = FloatArray(dw * dh)
            val fx = sw.toFloat() / dw
            val fy = sh.toFloat() / dh
            for (y in 0 until dh) {
                val sy = ((y + 0.5f) * fy - 0.5f).coerceIn(0f, sh - 1f)
                val y0 = sy.toInt()
                val y1 = min(y0 + 1, sh - 1)
                val ty = sy - y0
                for (x in 0 until dw) {
                    val sx = ((x + 0.5f) * fx - 0.5f).coerceIn(0f, sw - 1f)
                    val x0 = sx.toInt()
                    val x1 = min(x0 + 1, sw - 1)
                    val tx = sx - x0
                    val a = src[y0 * sw + x0] * (1 - tx) + src[y0 * sw + x1] * tx
                    val b = src[y1 * sw + x0] * (1 - tx) + src[y1 * sw + x1] * tx
                    out[y * dw + x] = a * (1 - ty) + b * ty
                }
            }
            return out
        }
    }
}

package app.nice.face.capture

import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json

/**
 * Every threshold of guided capture, loaded from `assets/capture/capture.json` and validated,
 * so limits can be tuned without a code change. Angles in degrees (yaw signed, see
 * [CaptureView]), distances in millimetres, image values on the 0–255 luma scale, face sizes as
 * fractions of the analysis frame height.
 */
@Serializable
data class CaptureSpec(
    val schemaVersion: Int,
    /** Views of one sweep, in the order they are taken. */
    val sequence: List<CaptureView>,
    /** Views a set needs before the studio can open it. */
    val required: List<CaptureView>,
    val views: Map<CaptureView, ViewWindow>,
    val framing: Framing,
    val distanceMm: Map<CaptureMode, DistanceLimits>,
    /** Visible iris diameter used for the distance estimate (adult mean ≈ 11.7 mm). */
    val irisDiameterMm: Float,
    val light: LightLimits,
    val expression: ExpressionLimits,
    val motion: MotionLimits,
    val profile: ProfileFallback,
    val still: StillLimits,
    val camera: Map<CaptureMode, CameraSettings>,
) {
    fun window(view: CaptureView): ViewWindow = views.getValue(view)

    companion object {
        const val SCHEMA_VERSION = 1

        private val json = Json { ignoreUnknownKeys = false }

        /** The bundled `capture.json` (a resource of this module). */
        fun default(): CaptureSpec {
            val stream = requireNotNull(CaptureSpec::class.java.getResourceAsStream("capture.json")) { "capture.json missing" }
            return parse(stream.bufferedReader().use { it.readText() })
        }

        /** Parses and validates [text]; throws [IllegalArgumentException] when it is invalid. */
        fun parse(text: String): CaptureSpec {
            val spec = try {
                json.decodeFromString(serializer(), text)
            } catch (e: SerializationException) {
                throw IllegalArgumentException("capture.json: invalid JSON (${e.message})", e)
            }
            spec.validate()
            return spec
        }
    }

    private fun validate() {
        require(schemaVersion == SCHEMA_VERSION) { "capture.json: schemaVersion $schemaVersion is not supported" }
        require(sequence.isNotEmpty() && sequence.toSet().size == sequence.size) { "capture.json: sequence must list distinct views" }
        require(required.isNotEmpty() && sequence.containsAll(required)) { "capture.json: required views must be in the sequence" }
        for (view in sequence) {
            val w = requireNotNull(views[view]) { "capture.json: no window for $view" }
            require(w.yawMin < w.yawMax) { "capture.json: $view yawMin must be < yawMax" }
            require(w.maxPitchDeg > 0f && w.maxRollDeg > 0f) { "capture.json: $view pitch/roll limits must be > 0" }
            if (view.side != 0) {
                require(if (view.side > 0) w.yawMin > 0f else w.yawMax < 0f) { "capture.json: $view window is on the wrong side" }
            }
        }
        require(CaptureMode.entries.all { it in distanceMm && it in camera }) { "capture.json: distance and camera for every mode" }
        distanceMm.forEach { (mode, d) ->
            require(d.min < d.recommended && d.recommended < d.max) { "capture.json: $mode distances must be min < recommended < max" }
        }
        require(framing.minFaceHeight < framing.maxFaceHeight) { "capture.json: face height limits" }
        require(light.minLuma < light.maxLuma) { "capture.json: luma limits" }
        require(irisDiameterMm > 0f) { "capture.json: irisDiameterMm must be > 0" }
        require(motion.holdMillis > 0 && still.maxAttempts > 0) { "capture.json: hold and attempts must be > 0" }
    }
}

/** Accepted head pose for one view. */
@Serializable
data class ViewWindow(
    val yawMin: Float,
    val yawMax: Float,
    val maxPitchDeg: Float,
    val maxRollDeg: Float,
    /** Left/right lighting balance is only meaningful when both cheeks face the camera. */
    val checkLightBalance: Boolean,
    /** Blink scores are unreliable when one eye is hidden. */
    val checkEyes: Boolean,
) {
    operator fun contains(yaw: Float): Boolean = yaw in yawMin..yawMax

    val centre: Float get() = (yawMin + yawMax) / 2f
}

@Serializable
data class Framing(
    /** Forehead-to-chin landmark height as a fraction of the frame height. */
    val minFaceHeight: Float,
    val maxFaceHeight: Float,
    /** Largest distance of the face centre from the frame centre (fraction of each side). */
    val maxCentreOffset: Float,
)

@Serializable
data class DistanceLimits(
    /** Closer than this blocks the shot (strong perspective). */
    val min: Float,
    /** Closer than this only warns. */
    val recommended: Float,
    /** Farther than this blocks the shot (too few pixels on the nose). */
    val max: Float,
)

@Serializable
data class LightLimits(
    val minLuma: Float,
    val maxLuma: Float,
    /** |left − right| / (left + right) of the face's mean luma. */
    val maxImbalance: Float,
)

/** Upper limits of MediaPipe blendshape scores (0–1). */
@Serializable
data class ExpressionLimits(
    val maxSmile: Float,
    val maxJawOpen: Float,
    val maxBlink: Float,
)

@Serializable
data class MotionLimits(
    /** Head turning faster than this is "moving" and restarts the hold. */
    val maxYawSpeedDegPerS: Float,
    /** The pose must stay inside the window, with no blocking issue, this long before a shot. */
    val holdMillis: Long,
    /** Weight of the newest sample in the yaw-speed average. */
    val speedSmoothing: Float,
)

/**
 * Face Landmarker cannot find a face in full profile (the owner's sample photos: no detection at
 * any crop or scale); live tracking may hold it a little longer. When tracking is lost after the
 * head had already turned at least [lostAfterYawDeg] towards a profile target, the subject is
 * taken to be in profile: they are asked to hold still and the shot fires after [holdMillis].
 * The still is then accepted only if no face turned less than the profile window is found in it.
 */
@Serializable
data class ProfileFallback(
    val lostAfterYawDeg: Float,
    /** Tracking must have been lost no longer than this ago for the fallback to start. */
    val lostWithinMillis: Long,
    val holdMillis: Long,
)

@Serializable
data class StillLimits(
    /** Extra yaw tolerance when the still is verified (the head may drift during the shot). */
    val yawSlackDeg: Float,
    /** Minimum sharpness (see [ImageQuality.sharpness]) of the face crop in the still. */
    val minSharpness: Float,
    /** Shots per view before the sharpest pose-correct one is accepted anyway. */
    val maxAttempts: Int,
    /** Long side of the image the still is analysed at (pixels). */
    val analysisLongSide: Int,
    /** Width the face crop is resampled to before measuring sharpness / light. */
    val cropSampleWidth: Int,
)

@Serializable
data class CameraSettings(
    val lens: Lens,
    /** Requested zoom ratio, clamped to what the camera supports. */
    val zoomRatio: Float,
)

@Serializable
enum class Lens { FRONT, BACK }

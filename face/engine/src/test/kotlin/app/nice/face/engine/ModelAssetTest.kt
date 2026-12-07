package app.nice.face.engine

import app.nice.face.engine.still.StudioAnalyzer
import java.io.File
import java.security.MessageDigest
import kotlin.test.Test
import kotlin.test.assertEquals

/** The bundled MediaPipe models must be exactly the verified upstream files. */
class ModelAssetTest {
    @Test
    fun modelChecksumMatches() {
        val model = File("src/main/assets/${FaceTrackerConfig().modelAssetPath}")
        val sha256 = MessageDigest.getInstance("SHA-256").digest(model.readBytes())
            .joinToString("") { "%02x".format(it) }
        assertEquals(MODEL_SHA256, sha256)
    }

    @Test
    fun segmenterChecksumMatches() {
        val model = File("src/main/assets/${StudioAnalyzer.SEGMENTER_ASSET}")
        val sha256 = MessageDigest.getInstance("SHA-256").digest(model.readBytes())
            .joinToString("") { "%02x".format(it) }
        assertEquals(SEGMENTER_SHA256, sha256)
    }

    private companion object {
        /** face_landmarker.task, float16, version 1 (MediaPipe model card, Apache 2.0). */
        const val MODEL_SHA256 = "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff"

        /**
         * selfie_segmenter.tflite, float16 square 256×256 (selfiesegmentation_mlkit 2021-01-19),
         * from storage.googleapis.com/mediapipe-models/image_segmenter. Licence: to be verified on
         * the model card before release (not reachable from Iran; PROGRESS.md).
         */
        const val SEGMENTER_SHA256 = "191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b"
    }
}

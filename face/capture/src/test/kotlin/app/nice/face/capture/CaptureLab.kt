package app.nice.face.capture

import java.io.File
import javax.imageio.ImageIO
import kotlin.math.hypot
import kotlin.test.Test

/**
 * Off-device check of the capture rules on real photos (never committed). Skipped unless run with
 * `-PniceLab=<dir>`, where `<dir>` holds landmark files written by `tools/lab/capture_landmarks.py`
 * (`<name>.txt`, `<name>.blend.txt`) and, optionally, `photos.txt` with the photo folder and the
 * camera's 35 mm-equivalent focal length (`<folder>|<f35>`) for sharpness, light and distance.
 * Photos without a landmark file (no face found) are listed too.
 */
class CaptureLab {
    @Test
    fun report() {
        val dir = System.getProperty("nice.lab")?.let(::File) ?: return
        val photos = File(dir, "photos.txt").takeIf { it.exists() }?.readText()?.trim()?.split('|')
        val photoDir = photos?.getOrNull(0)?.let(::File)
        val f35 = photos?.getOrNull(1)?.toFloatOrNull()
        val names = (photoDir?.listFiles { f -> f.extension.equals("jpg", true) }?.map { it.nameWithoutExtension } ?: emptyList()) +
            (dir.listFiles { f -> f.name.endsWith(".txt") && !f.name.endsWith(".blend.txt") && f.name != "photos.txt" }?.map { it.nameWithoutExtension } ?: emptyList())
        println("name                    view            yaw  pitch  roll  faceH  cx    cy    iris   dist   luma  imbal  sharp  smile  jaw   blink  issues(helper, own view)")
        for (name in names.distinct().sorted()) {
            val lm = File(dir, "$name.txt")
            if (!lm.exists()) {
                println("%-23s (no face detected)".format(name))
                continue
            }
            val lines = lm.readLines()
            val (w, h) = lines.first().split(' ').map { it.toInt() }
            val points = lines.drop(1).flatMap { l -> l.split(' ').map { it.toFloat() } }.toFloatArray()
            val face = FaceMeasurer.measure(points, w, h, mirrored = false) ?: continue
            val blend = File(dir, "$name.blend.txt").takeIf { it.exists() }?.readLines()
                ?.associate { l -> l.substringBefore(' ') to l.substringAfter(' ').toFloat() }
            val expression = blend?.let(Expression::from)
            val image = photoDir?.let { File(it, "$name.jpg") }?.takeIf { it.exists() }?.let(ImageIO::read)
            val stats = image?.let {
                val px = it.getRGB(0, 0, it.width, it.height, null, 0, it.width)
                ImageQuality.sampleLuma(px, it.width, it.height, face.box, spec.still.cropSampleWidth)?.analyze()
            }
            // 35 mm equivalent: the full-frame diagonal (43.27 mm) maps to the image diagonal.
            val focalPx = f35?.let { it / 43.27f * hypot(w.toFloat(), h.toFloat()) }
            val distance = if (focalPx != null && face.irisDiameterPx != null) {
                DistanceEstimator.distanceMm(face.irisDiameterPx!!, focalPx, spec.irisDiameterMm)
            } else {
                null
            }
            val view = ViewClassifier.classify(spec, face)
            val issues = QualityRules.evaluate(
                spec, CaptureMode.HELPER, spec.window(view ?: CaptureView.FRONT),
                FrameSample(0, face, stats, expression, distance),
            )
            println(
                "%-23s %-14s %5.1f %6.1f %5.1f  %4.2f  %4.2f  %4.2f  %5.0f  %5.0f  %5.0f  %5.2f  %5.0f  %5.2f  %4.2f  %5.2f  %s".format(
                    name, view ?: "-", face.yaw, face.pitch, face.roll, face.box.height, face.box.centreX, face.box.centreY,
                    face.irisDiameterPx ?: 0f, distance ?: 0f, stats?.meanLuma ?: 0f, stats?.imbalance ?: 0f, stats?.sharpness ?: 0f,
                    expression?.smile ?: 0f, expression?.jawOpen ?: 0f,
                    expression?.let { maxOf(it.blinkLeft, it.blinkRight) } ?: 0f, issues,
                ),
            )
        }
    }
}

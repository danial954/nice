package app.nice.feature.studio

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import app.nice.core.testing.NiceScreenshot
import app.nice.core.testing.captureNiceScreen
import app.nice.face.engine.still.StillGeometry
import app.nice.face.engine.still.StillTemplateEditor
import app.nice.face.engine.still.StudioViewKind
import app.nice.face.geometry.CanonicalFaceMesh
import app.nice.face.geometry.Vec2
import app.nice.face.geometry.profile.ProfileLandmarks
import app.nice.face.geometry.profile.ProfilePoint
import app.nice.face.geometry.profile.ProfileTrace
import app.nice.face.geometry.template.NoseTemplate
import app.nice.procedures.api.ParameterValues
import app.nice.procedures.api.ProcedureConfig
import app.nice.procedures.api.ProcedureSelection
import app.nice.procedures.rhinoplasty.Rhinoplasty
import kotlin.math.max
import kotlin.math.min
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Studio states with synthetic stills (no real faces in the repository): a shaded canonical face
 * mesh for the front view and a drawn profile for the profile view, edited by the real
 * rhinoplasty through the real template method ([StillTemplateEditor], the engine's template
 * asset).
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [NiceScreenshot.SDK], qualifiers = NiceScreenshot.PHONE_RTL)
class StudioScreenshotTest {
    private val views = listOf(StudioViewKind.FRONT, StudioViewKind.OBLIQUE, StudioViewKind.PROFILE)

    @Test
    fun analysing() = captureNiceScreen("studio_analysing") {
        Studio(StudioUiState(loading = false, views = views, selected = StudioViewKind.PROFILE, photo = PhotoUi.Analysing))
    }

    @Test
    fun profileEdited() = captureNiceScreen("studio_profile") {
        Studio(ready(StudioViewKind.PROFILE, NoseStyle.SEMI_FANCY))
    }

    @Test
    fun profileFineTune() = captureNiceScreen("studio_profile_fine_tune") {
        val values = values(NoseStyle.FANCY).with(Rhinoplasty.DORSAL_HUMP, 4f)
        Studio(ready(StudioViewKind.PROFILE, NoseStyle.FANCY, values).copy(custom = true, fineTuneOpen = true))
    }

    @Test
    fun noseLibrary() = captureNiceScreen("studio_library") {
        Studio(ready(StudioViewKind.PROFILE, NoseStyle.NATURAL).copy(libraryMode = true, ai = AiUi.Failed(AiProblem.NO_KEY)))
    }

    @Test
    fun noseLibraryResultOnATurnedHead() = captureNiceScreen("studio_library_turned") {
        Studio(ready(StudioViewKind.PROFILE, NoseStyle.NATURAL).copy(libraryMode = true, headTurned = true, ai = AiUi.Done))
    }

    @Test
    fun frontEdited() = captureNiceScreen("studio_front") {
        Studio(ready(StudioViewKind.FRONT, NoseStyle.FANCY))
    }

    @Test
    fun frontWithDebugPoints() = captureNiceScreen("studio_front_debug", listOf(true)) {
        Studio(ready(StudioViewKind.FRONT, NoseStyle.NATURAL), debug = true)
    }

    /** Original (start) and edited (end) side by side, large: proves the warp is drawn. */
    @Test
    fun warpBeforeAfter() = captureNiceScreen("studio_warp_before_after", listOf(true)) {
        val profile = ready(StudioViewKind.PROFILE, NoseStyle.FANCY).photo as PhotoUi.Ready
        val front = ready(StudioViewKind.FRONT, NoseStyle.FANCY).photo as PhotoUi.Ready
        Column(Modifier.fillMaxSize()) {
            for (photo in listOf(profile, front)) {
                Row(Modifier.weight(1f)) {
                    for (original in listOf(true, false)) {
                        WarpedPhoto(
                            bitmap = photo.bitmap,
                            mesh = photo.mesh,
                            patch = photo.patch,
                            showOriginal = original,
                            modifier = Modifier.weight(1f).fillMaxSize(),
                        )
                    }
                }
            }
        }
    }

    @Test
    fun noProfile() = captureNiceScreen("studio_no_profile") {
        Studio(
            StudioUiState(
                loading = false, views = views, selected = StudioViewKind.PROFILE,
                photo = PhotoUi.Failed(profileStill, PhotoProblem.NO_PROFILE),
            ),
        )
    }

    @Test
    fun noCaptureSet() = captureNiceScreen("studio_no_set") {
        Studio(StudioUiState(loading = false))
    }

    @Composable
    private fun Studio(state: StudioUiState, debug: Boolean = false) {
        StudioScreen(
            state = state,
            parameters = rhinoplasty.parameters,
            presets = rhinoplasty.presets,
            actions = StudioActions(),
            showDebug = debug,
        )
    }

    private fun values(style: NoseStyle): ParameterValues = rhinoplasty.presets.getValue(style.preset)

    private fun ready(kind: StudioViewKind, style: NoseStyle, values: ParameterValues = values(style)): StudioUiState {
        val (bitmap, geometry) = if (kind == StudioViewKind.PROFILE) profileStill to profileGeometry else frontStill to frontGeometry
        val argb = IntArray(bitmap.width * bitmap.height).also { bitmap.getPixels(it, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height) }
        val relight = checkNotNull(editor.prepare(geometry, argb)) { "template fit failed on the synthetic $kind still" }
        val edited = checkNotNull(
            editor.edit(relight, geometry, listOf(ProcedureSelection(rhinoplasty.id, values))) { r ->
                IntArray(r.width * r.height).also { bitmap.getPixels(it, 0, r.width, r.left, r.top, r.width, r.height) }
            },
        )
        val patch = PhotoPatch(Bitmap.createBitmap(edited.pixels, edited.width, edited.height, Bitmap.Config.ARGB_8888), edited.left, edited.top)
        val points = geometry.profile?.points?.values?.toList()
            ?: geometry.landmarks!!.let { lm -> List(lm.size / 3) { Vec2(lm[it * 3], lm[it * 3 + 1]) } }
        return StudioUiState(
            loading = false, views = views, selected = kind, style = style, values = values,
            photo = PhotoUi.Ready(
                bitmap, mesh = null, points, analysisMillis = 850, focus = geometry.focusBox(),
                patch = patch, templateMillis = 640, editMillis = 210,
            ),
        )
    }

    private companion object {
        /** The real rhinoplasty configuration, read from its module's assets. */
        val rhinoplasty = Rhinoplasty(
            ProcedureConfig.parse(
                java.io.File("../../procedures/rhinoplasty/src/main/assets/${Rhinoplasty.CONFIG_ASSET}").readText(),
                Rhinoplasty.ID,
            ),
        )

        val editor: StillTemplateEditor by lazy {
            val template = java.io.File("../../face/engine/src/main/assets/${NoseTemplate.ASSET}").inputStream().use { NoseTemplate.read(it) }
            StillTemplateEditor(template, listOf(rhinoplasty))
        }

        const val W = 900
        const val H = 1200
        const val WALL = 0xFFE8E4DC.toInt()
        const val SKIN = 0xFFD2A088.toInt()
        const val HAIR = 0xFF3A2E2A.toInt()

        /** Canonical face mesh (cm) projected orthographically, 38 px per cm, un-mirrored. */
        val frontGeometry: StillGeometry by lazy {
            val scale = 38f
            val v = CanonicalFaceMesh.vertices
            val points = FloatArray(478 * 3)
            for (i in 0 until CanonicalFaceMesh.VERTEX_COUNT) {
                points[i * 3] = W / 2f + v[i * 3] * scale
                points[i * 3 + 1] = H * 0.45f - v[i * 3 + 1] * scale
                points[i * 3 + 2] = -v[i * 3 + 2] * scale
            }
            // Iris points (468–477) at the eye centres.
            for (i in 468 until 478) {
                val eye = if (i < 473) 159 else 386
                points[i * 3] = points[eye * 3]; points[i * 3 + 1] = points[eye * 3 + 1]; points[i * 3 + 2] = points[eye * 3 + 2]
            }
            StillGeometry(StudioViewKind.FRONT, W, H, points, null)
        }

        /** The mesh triangles, shaded by their facing (Lambert), back to front. */
        val frontStill: Bitmap by lazy {
            val bmp = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888)
            val c = Canvas(bmp)
            c.drawColor(WALL)
            val lm = frontGeometry.landmarks!!
            val t = CanonicalFaceMesh.triangles
            val paint = Paint(Paint.ANTI_ALIAS_FLAG)
            val order = (0 until t.size / 3).sortedByDescending { k -> (0..2).sumOf { lm[t[k * 3 + it] * 3 + 2].toDouble() } }
            for (k in order) {
                val a = t[k * 3]; val b = t[k * 3 + 1]; val d = t[k * 3 + 2]
                val ux = lm[b * 3] - lm[a * 3]; val uy = lm[b * 3 + 1] - lm[a * 3 + 1]; val uz = lm[b * 3 + 2] - lm[a * 3 + 2]
                val vx = lm[d * 3] - lm[a * 3]; val vy = lm[d * 3 + 1] - lm[a * 3 + 1]; val vz = lm[d * 3 + 2] - lm[a * 3 + 2]
                val nx = uy * vz - uz * vy; val ny = uz * vx - ux * vz; val nz = ux * vy - uy * vx
                val len = kotlin.math.sqrt(nx * nx + ny * ny + nz * nz).coerceAtLeast(1e-6f)
                val light = (0.35f + 0.65f * kotlin.math.abs(nz) / len - 0.15f * (ny / len)).coerceIn(0.25f, 1f)
                paint.color = shade(SKIN, light)
                c.drawPath(Path().apply {
                    moveTo(lm[a * 3], lm[a * 3 + 1]); lineTo(lm[b * 3], lm[b * 3 + 1]); lineTo(lm[d * 3], lm[d * 3 + 1]); close()
                }, paint)
            }
            bmp
        }

        /** A head in profile facing +x (the marking tool's schematic, ×4), nose clear of the edge. */
        private val profileAnchors = listOf(
            118f to 6f, 136f to 50f, 138f to 72f, 132f to 92f, 149f to 119f, 171f to 141f, 163f to 152f,
            146f to 158f, 151f to 176f, 148f to 186f, 149f to 196f, 138f to 208f, 146f to 228f, 129f to 246f,
            100f to 254f, 92f to 300f, 55f to 300f, 48f to 230f, 36f to 170f, 34f to 110f, 44f to 55f, 70f to 18f,
        )
        private const val PS = 4f
        private const val PX = 80f
        private const val PY = 100f
        private fun p(x: Float, y: Float) = Vec2(PX + x * PS, PY + y * PS)

        val profileGeometry: StillGeometry by lazy {
            val points = mapOf(
                ProfilePoint.GLABELLA to p(138f, 72f), ProfilePoint.NASION to p(132f, 92f), ProfilePoint.HUMP to p(149f, 119f),
                ProfilePoint.PRONASALE to p(171f, 141f), ProfilePoint.COLUMELLA to p(163f, 152f), ProfilePoint.SUBNASALE to p(146f, 158f),
                ProfilePoint.LABRALE_SUPERIUS to p(151f, 176f), ProfilePoint.POGONION to p(146f, 228f), ProfilePoint.MENTON to p(129f, 246f),
            )
            val landmarks = ProfileLandmarks(points, facing = 1f)
            // The drawn outline, densely sampled: it is both the closed contour and the face chain.
            val outline = profileOutline()
            val xs = FloatArray(outline.size) { outline[it].x }
            val ys = FloatArray(outline.size) { outline[it].y }
            StillGeometry(StudioViewKind.PROFILE, W, H, null, landmarks, ProfileTrace(landmarks, xs, ys, xs, ys))
        }

        /** The Catmull–Rom outline of [profileAnchors], ~1 px apart. */
        private fun profileOutline(): List<Vec2> {
            val pts = profileAnchors.map { (x, y) -> p(x, y) }
            val out = ArrayList<Vec2>()
            for (i in pts.indices) {
                val p0 = pts[(i - 1 + pts.size) % pts.size]; val p1 = pts[i]; val p2 = pts[(i + 1) % pts.size]; val p3 = pts[(i + 2) % pts.size]
                val c1 = Vec2(p1.x + (p2.x - p0.x) / 6f, p1.y + (p2.y - p0.y) / 6f)
                val c2 = Vec2(p2.x - (p3.x - p1.x) / 6f, p2.y - (p3.y - p1.y) / 6f)
                val steps = max(2, p1.distanceTo(p2).toInt())
                for (k in 0 until steps) {
                    val t = k.toFloat() / steps
                    val u = 1 - t
                    out += Vec2(
                        u * u * u * p1.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p2.x,
                        u * u * u * p1.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p2.y,
                    )
                }
            }
            return out
        }

        val profileStill: Bitmap by lazy {
            val bmp = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888)
            val c = Canvas(bmp)
            c.drawColor(WALL)
            val path = Path()
            val pts = profileAnchors.map { (x, y) -> p(x, y) }
            // Closed Catmull–Rom through the anchors.
            for (i in pts.indices) {
                val p0 = pts[(i - 1 + pts.size) % pts.size]; val p1 = pts[i]; val p2 = pts[(i + 1) % pts.size]; val p3 = pts[(i + 2) % pts.size]
                if (i == 0) path.moveTo(p1.x, p1.y)
                path.cubicTo(p1.x + (p2.x - p0.x) / 6f, p1.y + (p2.y - p0.y) / 6f, p2.x - (p3.x - p1.x) / 6f, p2.y - (p3.y - p1.y) / 6f, p2.x, p2.y)
            }
            path.close()
            c.drawPath(path, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = SKIN })
            // Hair and an eye, so the head reads as one.
            c.save()
            c.clipPath(path)
            c.drawCircle(p(70f, 60f).x, p(70f, 60f).y, 70f * PS, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = HAIR })
            c.restore()
            c.drawCircle(p(122f, 100f).x, p(122f, 100f).y, 2.2f * PS, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = HAIR })
            bmp
        }

        fun shade(color: Int, light: Float): Int {
            fun ch(shift: Int) = (min(255f, max(0f, ((color shr shift) and 0xFF) * light))).toInt()
            return (0xFF shl 24) or (ch(16) shl 16) or (ch(8) shl 8) or ch(0)
        }
    }
}

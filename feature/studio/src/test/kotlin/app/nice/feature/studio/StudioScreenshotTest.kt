package app.nice.feature.studio

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.core.testing.NiceScreenshot
import app.nice.core.testing.captureNiceScreen
import app.nice.face.engine.EngineDelegate
import app.nice.face.engine.EngineStats
import app.nice.face.engine.FaceFrame
import app.nice.face.engine.FaceTrackerConfig
import app.nice.procedures.api.PresetLevel
import app.nice.procedures.api.ProcedureConfig
import app.nice.procedures.rhinoplasty.Rhinoplasty
import kotlin.math.cos
import kotlin.math.sin
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Studio states with a stand-in camera image and a synthetic face (no camera in tests). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [NiceScreenshot.SDK], qualifiers = NiceScreenshot.PHONE_RTL)
class StudioScreenshotTest {
    private val dark = listOf(true) // The camera screen is always dark.

    @Test
    fun permission() = captureNiceScreen("studio_permission", dark) { Studio(CameraPermission.NotRequested) }

    @Test
    fun permissionDenied() = captureNiceScreen("studio_permission_denied", dark) { Studio(CameraPermission.PermanentlyDenied) }

    @Test
    fun liveWithFace() = captureNiceScreen("studio_live_face", dark) { Studio(CameraPermission.Granted, face = syntheticFace()) }

    @Test
    fun liveNoFace() = captureNiceScreen("studio_live_no_face", dark) { Studio(CameraPermission.Granted) }

    @Test
    fun liveTurnedAway() = captureNiceScreen("studio_live_turned_away", dark) {
        Studio(CameraPermission.Granted, face = syntheticFace(), turnedAway = true)
    }

    @Test
    fun liveWithSliders() = captureNiceScreen("studio_live_sliders", dark) {
        Studio(CameraPermission.Granted, face = syntheticFace(), panelExpanded = true, landmarks = false)
    }

    /** The debug engine sheet's content (the modal sheet itself needs a window). */
    @Test
    fun engineDebugOptions() = captureNiceScreen("studio_engine_debug", dark) {
        Box(
            Modifier
                .fillMaxSize()
                .background(NiceTheme.colors.surface)
                .padding(NiceTheme.spacing.screenPadding),
        ) {
            EngineDebugOptions(FaceTrackerConfig(), onChange = {}, StudioDebugOptions(), onViewOptionsChange = {})
        }
    }

    @androidx.compose.runtime.Composable
    private fun Studio(
        permission: CameraPermission,
        face: FaceFrame? = null,
        turnedAway: Boolean = false,
        panelExpanded: Boolean = false,
        landmarks: Boolean = true,
    ) {
        StudioScreen(
            permission = permission,
            cameraError = false,
            hasFace = face != null,
            turnedAway = turnedAway,
            frame = { face },
            stats = { STATS },
            renderStats = { RenderStats(renderFps = 30f, meshPoints = 2913, deformMillis = 2.4f, yawDegrees = 12f) },
            highlight = NOSE,
            showDebugOverlay = true,
            engineConfig = FaceTrackerConfig(),
            onEngineConfigChange = {},
            debugOptions = StudioDebugOptions(landmarks = landmarks),
            onDebugOptionsChange = {},
            panel = { modifier ->
                ParameterPanel(
                    title = procedureText(rhinoplasty.nameKey),
                    parameters = rhinoplasty.parameters,
                    presets = rhinoplasty.presets,
                    values = rhinoplasty.presets.getValue(PresetLevel.MODERATE),
                    expanded = panelExpanded,
                    onExpandedChange = {},
                    onValueChange = { _, _ -> },
                    onReset = {},
                    modifier = modifier,
                )
            },
            onBack = {},
            onRequestPermission = {},
            onOpenSettings = {},
            cameraContent = {
                Box(
                    Modifier
                        .fillMaxSize()
                        .background(Brush.verticalGradient(listOf(Color(0xFF3A3130), Color(0xFF15161A)))),
                )
            },
        )
    }

    /** Concentric ovals of points plus a vertical nose line, on a 480×640 frame. */
    private fun syntheticFace(): FaceFrame {
        val points = FloatArray(MESH * 3)
        var i = 0
        val rings = 14
        val perRing = (MESH - NOSE.size) / rings
        for (ring in 1..rings) {
            val r = ring / rings.toFloat()
            repeat(perRing) { k ->
                if (i in NOSE) i++
                val a = 2 * Math.PI * k / perRing
                points[i * 3] = 240f + (130f * r * cos(a)).toFloat()
                points[i * 3 + 1] = 330f + (175f * r * sin(a)).toFloat()
                i++
            }
        }
        NOSE.sorted().forEachIndexed { n, index ->
            points[index * 3] = 240f + ((n % 5) - 2) * 9f
            points[index * 3 + 1] = 250f + n * 5f
        }
        return FaceFrame(points, 480, 640, null, 0L)
    }

    private companion object {
        /** The real rhinoplasty configuration, read from its module's assets. */
        val rhinoplasty = Rhinoplasty(
            ProcedureConfig.parse(
                java.io.File("../../procedures/rhinoplasty/src/main/assets/${Rhinoplasty.CONFIG_ASSET}").readText(),
                Rhinoplasty.ID,
            ),
        )

        val STATS = EngineStats(
            cameraFps = 30.0f,
            cameraFpsRange = 24..30,
            detectionFps = 22.4f,
            detectionMillis = 31.8f,
            prepMillis = 1.4f,
            idleMillis = 12.6f,
            delegate = EngineDelegate.GPU,
            frameWidth = 480,
            frameHeight = 640,
        )
        const val MESH = 478
        val NOSE = setOf(168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 98, 97, 64, 48, 115, 220, 45, 326, 327, 294, 278, 344, 440, 275)
    }
}

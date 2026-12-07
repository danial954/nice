package app.nice.feature.capture

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import app.nice.core.data.capture.ShotRecord
import app.nice.core.data.capture.ShotSource
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.core.testing.NiceScreenshot
import app.nice.core.testing.captureNiceScreen
import app.nice.face.capture.CaptureIssue
import app.nice.face.capture.CaptureMode
import app.nice.face.capture.CaptureSpec
import app.nice.face.capture.CaptureView
import app.nice.face.capture.RetryReason
import app.nice.face.capture.SweepPhase
import app.nice.face.capture.SweepStatus
import app.nice.face.capture.TurnDirection
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Capture screens with a stand-in camera image (no camera in tests). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [NiceScreenshot.SDK], qualifiers = NiceScreenshot.PHONE_RTL)
class CaptureScreenshotTest {
    private val spec = CaptureSpec.default()
    private val dark = listOf(true) // The camera is always dark.

    @Test
    fun intro() = captureNiceScreen("capture_intro") { CaptureIntroScreen(onBack = {}, onMode = {}, onGallery = {}) }

    @Test
    fun cameraSearching() = captureNiceScreen("capture_camera_searching", dark) {
        Camera(SweepStatus(CaptureView.FRONT, SweepPhase.SEARCHING, issues = listOf(CaptureIssue.NO_FACE)))
    }

    @Test
    fun cameraHoldingFront() = captureNiceScreen("capture_camera_holding", dark) {
        Camera(SweepStatus(CaptureView.FRONT, SweepPhase.HOLDING, holdProgress = 0.6f))
    }

    @Test
    fun cameraBlockingIssue() = captureNiceScreen("capture_camera_issue", dark) {
        Camera(SweepStatus(CaptureView.FRONT, SweepPhase.HOLDING, issues = listOf(CaptureIssue.UNEVEN_LIGHT)))
    }

    @Test
    fun cameraTurningAlone() = captureNiceScreen("capture_camera_turning_alone", dark) {
        Camera(
            SweepStatus(
                CaptureView.OBLIQUE_RIGHT, SweepPhase.TURNING, turn = TurnDirection.SUBJECT_LEFT,
                issues = listOf(CaptureIssue.PERSPECTIVE), completed = listOf(CaptureView.FRONT),
            ),
            mode = CaptureMode.ALONE,
        )
    }

    @Test
    fun cameraBlindProfile() = captureNiceScreen("capture_camera_profile", dark) {
        Camera(
            SweepStatus(
                CaptureView.PROFILE_RIGHT, SweepPhase.HOLDING, holdProgress = 0.4f, blindProfile = true,
                completed = listOf(CaptureView.FRONT, CaptureView.OBLIQUE_RIGHT),
            ),
        )
    }

    @Test
    fun cameraRetry() = captureNiceScreen("capture_camera_retry", dark) {
        Camera(
            SweepStatus(CaptureView.OBLIQUE_LEFT, SweepPhase.HOLDING, holdProgress = 0.1f, completed = spec.sequence.take(3)),
            retry = RetryReason.BLUR,
        )
    }

    @Test
    fun reviewPartial() = captureNiceScreen("capture_review_partial") {
        Review(
            CaptureUiState(
                stage = CaptureStage.REVIEW,
                views = spec.sequence,
                required = spec.required,
                shots = mapOf(
                    shot(CaptureView.FRONT),
                    shot(CaptureView.OBLIQUE_RIGHT, lowQuality = true),
                    shot(CaptureView.OBLIQUE_LEFT, source = ShotSource.GALLERY, verified = false),
                ),
                importMismatch = CaptureView.OBLIQUE_LEFT,
            ),
        )
    }

    @Test
    fun reviewComplete() = captureNiceScreen("capture_review_saved") {
        Review(
            CaptureUiState(
                stage = CaptureStage.REVIEW,
                views = spec.sequence,
                required = spec.required,
                shots = spec.sequence.associate { shot(it, verified = !it.isProfile) },
                saved = true,
            ),
        )
    }

    private fun shot(
        view: CaptureView,
        source: ShotSource = ShotSource.CAMERA,
        lowQuality: Boolean = false,
        verified: Boolean = true,
    ) = view to ShotUi(view, null, ShotRecord(view.name, "x.jpg", source, poseVerified = verified, lowQuality = lowQuality))

    @Composable
    private fun Camera(status: SweepStatus, mode: CaptureMode = CaptureMode.HELPER, retry: RetryReason? = null) {
        CaptureCameraScreen(
            mode = mode,
            views = spec.sequence,
            status = status,
            retry = retry,
            readout = LiveReadout(distanceMm = 940f, sharpness = 180f, luma = 132f, yaw = 2f),
            showDebugOverlay = true,
            flashes = 0,
            onClose = {},
            cameraContent = {
                Box(
                    Modifier
                        .fillMaxSize()
                        .background(Brush.verticalGradient(listOf(NiceTheme.colors.surfaceElevated, NiceTheme.colors.background))),
                )
            },
        )
    }

    @Composable
    private fun Review(state: CaptureUiState) {
        CaptureReviewScreen(
            state = state,
            thumbnail = { null },
            onBack = {},
            onRetake = {},
            onGallery = {},
            onDismissMismatch = {},
            onContinue = {},
            onRestart = {},
        )
    }
}

package app.nice.feature.capture.navigation

import androidx.navigation.NavController
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavOptionsBuilder
import androidx.navigation.compose.composable
import app.nice.feature.capture.CaptureRoute
import kotlinx.serialization.Serializable

@Serializable
data object CaptureDestination

fun NavController.navigateToCapture(builder: NavOptionsBuilder.() -> Unit = {}) = navigate(CaptureDestination) {
    launchSingleTop = true
    builder()
}

/**
 * Guided capture (phase B): intro → guided camera sweep → review.
 *
 * @param onFinished the set is saved; the photo studio opens it next.
 * @param showDebugOverlay distance / sharpness read-out on the camera (debug builds).
 */
fun NavGraphBuilder.captureScreen(
    onBack: () -> Unit,
    onFinished: () -> Unit,
    showDebugOverlay: Boolean,
) {
    composable<CaptureDestination> {
        CaptureRoute(onBack = onBack, onFinished = onFinished, showDebugOverlay = showDebugOverlay)
    }
}

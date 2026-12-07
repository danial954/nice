package app.nice.feature.studio.navigation

import androidx.navigation.NavController
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavOptionsBuilder
import androidx.navigation.compose.composable
import app.nice.feature.studio.StudioRoute
import kotlinx.serialization.Serializable

@Serializable
data object StudioDestination

fun NavController.navigateToStudio(builder: NavOptionsBuilder.() -> Unit = {}) = navigate(StudioDestination) {
    launchSingleTop = true
    builder()
}

/**
 * The photo studio (phase C): opens the latest capture set.
 *
 * @param onRetake opens guided capture.
 * @param showDebug detected points and analysis numbers (debug builds).
 */
fun NavGraphBuilder.studioScreen(
    onBack: () -> Unit,
    onRetake: () -> Unit,
    showDebug: Boolean,
) {
    composable<StudioDestination> {
        StudioRoute(onBack = onBack, onRetake = onRetake, showDebug = showDebug)
    }
}

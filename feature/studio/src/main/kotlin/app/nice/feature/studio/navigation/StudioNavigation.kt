package app.nice.feature.studio.navigation

import androidx.navigation.NavController
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import app.nice.feature.studio.StudioRoute
import kotlinx.serialization.Serializable

@Serializable
data object StudioDestination

fun NavController.navigateToStudio() = navigate(StudioDestination) { launchSingleTop = true }

/**
 * @param showDebugOverlay fps / detection time / delegate overlay (debug builds).
 */
fun NavGraphBuilder.studioScreen(
    onBack: () -> Unit,
    showDebugOverlay: Boolean,
) {
    composable<StudioDestination> {
        StudioRoute(onBack = onBack, showDebugOverlay = showDebugOverlay)
    }
}

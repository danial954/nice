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
 * @param highlight landmark indices of the active procedure region, drawn brighter.
 * @param showDebugOverlay fps / detection time / delegate overlay (debug builds).
 */
fun NavGraphBuilder.studioScreen(
    onBack: () -> Unit,
    highlight: Set<Int>,
    showDebugOverlay: Boolean,
) {
    composable<StudioDestination> {
        StudioRoute(onBack = onBack, highlight = highlight, showDebugOverlay = showDebugOverlay)
    }
}

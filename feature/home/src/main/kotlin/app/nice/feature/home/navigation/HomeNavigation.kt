package app.nice.feature.home.navigation

import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import app.nice.feature.home.HomeScreen
import kotlinx.serialization.Serializable

@Serializable
data object HomeDestination

fun NavGraphBuilder.homeScreen(
    onOpenSettings: () -> Unit,
) {
    composable<HomeDestination> {
        HomeScreen(onOpenSettings = onOpenSettings)
    }
}

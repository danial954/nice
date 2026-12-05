package app.nice.feature.home.navigation

import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import app.nice.feature.home.HomeScreen
import kotlinx.serialization.Serializable

@Serializable
data object HomeDestination

fun NavGraphBuilder.homeScreen(
    onOpenClinics: () -> Unit,
    onOpenStudio: () -> Unit,
) {
    composable<HomeDestination> {
        HomeScreen(onOpenClinics = onOpenClinics, onOpenStudio = onOpenStudio)
    }
}

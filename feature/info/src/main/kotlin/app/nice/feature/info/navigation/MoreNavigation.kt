package app.nice.feature.info.navigation

import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import app.nice.feature.info.MoreScreen
import kotlinx.serialization.Serializable

@Serializable
data object MoreDestination

fun NavGraphBuilder.moreScreen() {
    composable<MoreDestination> {
        MoreScreen()
    }
}

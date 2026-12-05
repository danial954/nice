package app.nice.feature.settings.navigation

import androidx.navigation.NavController
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import app.nice.feature.settings.SettingsRoute
import app.nice.feature.settings.gallery.DesignGalleryScreen
import kotlinx.serialization.Serializable

@Serializable
data object SettingsDestination

@Serializable
data object DesignGalleryDestination

fun NavController.navigateToSettings() = navigate(SettingsDestination) { launchSingleTop = true }

fun NavController.navigateToDesignGallery() = navigate(DesignGalleryDestination) { launchSingleTop = true }

fun NavGraphBuilder.settingsScreens(
    appVersion: String,
    showDesignGallery: Boolean,
    onBack: () -> Unit,
    onOpenDesignGallery: () -> Unit,
) {
    composable<SettingsDestination> {
        SettingsRoute(
            appVersion = appVersion,
            showDesignGallery = showDesignGallery,
            onBack = onBack,
            onOpenDesignGallery = onOpenDesignGallery,
        )
    }
    if (showDesignGallery) {
        composable<DesignGalleryDestination> {
            DesignGalleryScreen(onBack = onBack)
        }
    }
}

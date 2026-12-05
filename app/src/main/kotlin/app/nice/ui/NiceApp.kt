package app.nice.ui

import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.rememberNavController
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.feature.home.navigation.HomeDestination
import app.nice.feature.home.navigation.homeScreen
import app.nice.feature.settings.navigation.navigateToDesignGallery
import app.nice.feature.settings.navigation.navigateToSettings
import app.nice.feature.settings.navigation.settingsScreens

/** Root composable: one NavHost wiring every feature module together. */
@Composable
fun NiceApp(
    appVersion: String,
    showDesignGallery: Boolean,
) {
    val navController = rememberNavController()
    val motion = NiceTheme.motion
    val slideFraction = SLIDE_DISTANCE_DIVISOR

    Box(
        Modifier
            .fillMaxSize()
            .background(NiceTheme.colors.background),
    ) {
        NavHost(
            navController = navController,
            startDestination = HomeDestination,
            enterTransition = {
                fadeIn(motion.standardTween(motion.screenTransitionMillis)) +
                    slideIntoContainer(
                        towards = AnimatedContentTransitionScope.SlideDirection.Start,
                        animationSpec = motion.standardSpring(),
                        initialOffset = { it / slideFraction },
                    )
            },
            exitTransition = { fadeOut(motion.standardTween(motion.fadeMillis)) },
            popEnterTransition = { fadeIn(motion.standardTween(motion.screenTransitionMillis)) },
            popExitTransition = {
                fadeOut(motion.standardTween(motion.fadeMillis)) +
                    slideOutOfContainer(
                        towards = AnimatedContentTransitionScope.SlideDirection.End,
                        animationSpec = motion.standardSpring(),
                        targetOffset = { it / slideFraction },
                    )
            },
        ) {
            homeScreen(onOpenSettings = navController::navigateToSettings)
            settingsScreens(
                appVersion = appVersion,
                showDesignGallery = showDesignGallery,
                onBack = { navController.popBackStack() },
                onOpenDesignGallery = navController::navigateToDesignGallery,
            )
        }
    }
}

/** Screens slide in by 1/8 of the width: a calm hint of direction, not a full push. */
private const val SLIDE_DISTANCE_DIVISOR = 8

package app.nice.ui

import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavDestination
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavDestination.Companion.hierarchy
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import app.nice.core.designsystem.component.NiceBottomBar
import app.nice.core.designsystem.component.NiceNavItem
import app.nice.core.designsystem.theme.NiceMotion
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.feature.capture.navigation.CaptureDestination
import app.nice.feature.capture.navigation.captureScreen
import app.nice.feature.capture.navigation.navigateToCapture
import app.nice.feature.clinics.navigation.clinicsScreen
import app.nice.feature.home.navigation.HomeDestination
import app.nice.feature.home.navigation.homeScreen
import app.nice.feature.info.navigation.moreScreen
import app.nice.feature.settings.navigation.navigateToDesignGallery
import app.nice.feature.settings.navigation.settingsScreens
import app.nice.feature.studio.navigation.StudioDestination
import app.nice.feature.studio.navigation.navigateToStudio
import app.nice.feature.studio.navigation.studioScreen

/**
 * Root composable: one NavHost wiring every feature module together, with the bottom
 * navigation bar shown on the top-level screens (home, clinics, settings, more).
 */
@Composable
fun NiceApp(
    appVersion: String,
    showDesignGallery: Boolean,
    showEngineDebug: Boolean = false,
    navController: NavHostController = rememberNavController(),
) {
    val motion = NiceTheme.motion
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentTab = backStackEntry?.destination?.topLevelDestination()

    Column(
        Modifier
            .fillMaxSize()
            .background(NiceTheme.colors.background),
    ) {
        Box(
            Modifier
                .fillMaxWidth()
                .weight(1f)
                // The bottom bar already pads for the system navigation bar.
                .then(if (currentTab != null) Modifier.consumeWindowInsets(WindowInsets.navigationBars) else Modifier),
        ) {
            NavHost(
                navController = navController,
                startDestination = HomeDestination,
                enterTransition = { if (isTabSwitch()) tabEnter(motion) else pushEnter(motion) },
                exitTransition = { fadeOut(motion.standardTween(motion.fadeMillis)) },
                popEnterTransition = { fadeIn(motion.standardTween(motion.screenTransitionMillis)) },
                popExitTransition = { if (isTabSwitch()) fadeOut(motion.standardTween(motion.fadeMillis)) else popExit(motion) },
            ) {
                homeScreen(
                    onOpenClinics = { navController.navigateToTopLevel(TopLevelDestination.Clinics) },
                    // v2: the CTA starts guided capture; its "continue" opens the photo studio.
                    onOpenStudio = { navController.navigateToCapture() },
                )
                captureScreen(
                    onBack = { navController.popBackStack() },
                    // The studio replaces capture: back from the studio returns home.
                    onFinished = { navController.navigateToStudio { popUpTo(CaptureDestination) { inclusive = true } } },
                    showDebugOverlay = showEngineDebug,
                )
                studioScreen(
                    onBack = { navController.popBackStack() },
                    onRetake = { navController.navigateToCapture { popUpTo(StudioDestination) { inclusive = true } } },
                    showDebug = showEngineDebug,
                )
                clinicsScreen()
                settingsScreens(
                    appVersion = appVersion,
                    showDesignGallery = showDesignGallery,
                    onBack = { navController.popBackStack() },
                    onOpenDesignGallery = navController::navigateToDesignGallery,
                )
                moreScreen()
            }
        }
        if (currentTab != null) {
            val tabs = TopLevelDestination.entries
            NiceBottomBar(
                items = tabs.map { NiceNavItem(it.icon, stringResource(it.label)) },
                selectedIndex = tabs.indexOf(currentTab),
                onSelect = { navController.navigateToTopLevel(tabs[it]) },
            )
        }
    }
}

/** Tab switch: keep one back stack per tab; re-selecting a tab does not stack copies. */
private fun NavHostController.navigateToTopLevel(destination: TopLevelDestination) {
    navigate(destination.route) {
        popUpTo(graph.findStartDestination().id) { saveState = true }
        launchSingleTop = true
        restoreState = true
    }
}

private fun NavDestination.topLevelDestination(): TopLevelDestination? =
    TopLevelDestination.entries.firstOrNull { tab -> hierarchy.any { it.hasRoute(tab.routeClass) } }

private fun AnimatedContentTransitionScope<NavBackStackEntry>.isTabSwitch(): Boolean =
    initialState.destination.topLevelDestination() != null && targetState.destination.topLevelDestination() != null

/** Between tabs: a calm cross-fade, no direction. */
private fun tabEnter(motion: NiceMotion): EnterTransition = fadeIn(motion.standardTween(motion.screenTransitionMillis))

/** Into an inner screen: fade plus a slight slide (1/8 of the width) in the reading direction. */
private fun AnimatedContentTransitionScope<NavBackStackEntry>.pushEnter(motion: NiceMotion): EnterTransition =
    fadeIn(motion.standardTween(motion.screenTransitionMillis)) +
        slideIntoContainer(
            towards = AnimatedContentTransitionScope.SlideDirection.Start,
            animationSpec = motion.standardSpring(),
            initialOffset = { it / SLIDE_DISTANCE_DIVISOR },
        )

private fun AnimatedContentTransitionScope<NavBackStackEntry>.popExit(motion: NiceMotion): ExitTransition =
    fadeOut(motion.standardTween(motion.fadeMillis)) +
        slideOutOfContainer(
            towards = AnimatedContentTransitionScope.SlideDirection.End,
            animationSpec = motion.standardSpring(),
            targetOffset = { it / SLIDE_DISTANCE_DIVISOR },
        )

/** Screens slide in by 1/8 of the width: a calm hint of direction, not a full push. */
private const val SLIDE_DISTANCE_DIVISOR = 8

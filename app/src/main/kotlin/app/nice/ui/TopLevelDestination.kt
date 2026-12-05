package app.nice.ui

import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import app.nice.R
import app.nice.feature.clinics.navigation.ClinicsDestination
import app.nice.feature.home.navigation.HomeDestination
import app.nice.feature.info.navigation.MoreDestination
import app.nice.feature.settings.navigation.SettingsDestination
import kotlin.reflect.KClass
import app.nice.core.designsystem.R as DsR

/** The destinations of the bottom navigation bar, in bar order (start → end). */
enum class TopLevelDestination(
    val route: Any,
    val routeClass: KClass<*>,
    @DrawableRes val icon: Int,
    @StringRes val label: Int,
) {
    Home(HomeDestination, HomeDestination::class, DsR.drawable.ic_nice_home, R.string.nav_home),
    Clinics(ClinicsDestination, ClinicsDestination::class, DsR.drawable.ic_nice_clinic, R.string.nav_clinics),
    Settings(SettingsDestination, SettingsDestination::class, DsR.drawable.ic_nice_settings, R.string.nav_settings),
    More(MoreDestination, MoreDestination::class, DsR.drawable.ic_nice_more, R.string.nav_more),
}

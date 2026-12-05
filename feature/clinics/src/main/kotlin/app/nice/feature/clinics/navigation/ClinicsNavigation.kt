package app.nice.feature.clinics.navigation

import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import app.nice.feature.clinics.ClinicsScreen
import kotlinx.serialization.Serializable

@Serializable
data object ClinicsDestination

fun NavGraphBuilder.clinicsScreen() {
    composable<ClinicsDestination> {
        ClinicsScreen()
    }
}

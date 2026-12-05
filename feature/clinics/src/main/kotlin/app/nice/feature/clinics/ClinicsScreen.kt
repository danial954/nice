package app.nice.feature.clinics

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import app.nice.core.designsystem.component.NiceEmptyState
import app.nice.core.designsystem.component.NiceTopBar
import app.nice.core.designsystem.component.niceBackdrop
import app.nice.core.designsystem.preview.NicePreviews
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.core.designsystem.R as DsR

/** Clinics tab. Phase 1: a designed "coming soon" state; the catalogue and contact form arrive in phase 8. */
@Composable
internal fun ClinicsScreen(modifier: Modifier = Modifier) {
    Column(
        modifier
            .fillMaxSize()
            .niceBackdrop(),
    ) {
        NiceTopBar(title = stringResource(R.string.clinics_title), onBack = null)
        Box(
            Modifier
                .fillMaxWidth()
                .weight(1f)
                .padding(bottom = NiceTheme.spacing.topBarHeight),
            contentAlignment = Alignment.Center,
        ) {
            NiceEmptyState(
                icon = DsR.drawable.ic_nice_clinic,
                title = stringResource(R.string.clinics_coming_soon_title),
                body = stringResource(R.string.clinics_coming_soon_body),
            )
        }
    }
}

@NicePreviews
@Composable
private fun ClinicsScreenPreview() {
    NiceTheme(darkTheme = isSystemInDarkTheme()) {
        ClinicsScreen()
    }
}

package app.nice.feature.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.nice.core.common.model.ThemeMode
import app.nice.core.designsystem.component.NiceCard
import app.nice.core.designsystem.component.NiceTopBar
import app.nice.core.designsystem.component.PresetSegmentedControl
import app.nice.core.designsystem.component.SectionHeader
import app.nice.core.designsystem.preview.NicePreviews
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.core.designsystem.theme.withUiDigits
import app.nice.core.designsystem.R as DsR

@Composable
internal fun SettingsRoute(
    appVersion: String,
    showDesignGallery: Boolean,
    onBack: () -> Unit,
    onOpenDesignGallery: () -> Unit,
    viewModel: SettingsViewModel = hiltViewModel(),
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    SettingsScreen(
        uiState = uiState,
        appVersion = appVersion,
        showDesignGallery = showDesignGallery,
        onBack = onBack,
        onThemeModeSelected = viewModel::onThemeModeSelected,
        onOpenDesignGallery = onOpenDesignGallery,
    )
}

@Composable
internal fun SettingsScreen(
    uiState: SettingsUiState,
    appVersion: String,
    showDesignGallery: Boolean,
    onBack: () -> Unit,
    onThemeModeSelected: (ThemeMode) -> Unit,
    onOpenDesignGallery: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val spacing = NiceTheme.spacing
    val colors = NiceTheme.colors
    Column(
        modifier
            .fillMaxSize()
            .background(colors.background),
    ) {
        NiceTopBar(title = stringResource(R.string.settings_title), onBack = onBack)
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(
                start = spacing.screenPadding,
                end = spacing.screenPadding,
                top = spacing.s,
                bottom = spacing.xl,
            ),
            verticalArrangement = Arrangement.spacedBy(spacing.s),
        ) {
            item { SectionHeader(stringResource(R.string.settings_section_appearance)) }
            item {
                val labels = ThemeOptions.map { stringResource(it.labelRes()) }
                PresetSegmentedControl(
                    options = labels,
                    selectedIndex = ThemeOptions.indexOf(uiState.themeMode),
                    onSelect = { onThemeModeSelected(ThemeOptions[it]) },
                )
            }
            item { SectionHeader(stringResource(R.string.settings_section_about), Modifier.padding(top = spacing.m)) }
            item {
                NiceCard(Modifier.fillMaxWidth()) {
                    Text(
                        text = stringResource(R.string.settings_version, appVersion).withUiDigits(),
                        style = NiceTheme.typography.bodyStrong,
                        color = colors.textPrimary,
                    )
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(spacing.s),
                        verticalAlignment = Alignment.Top,
                    ) {
                        Icon(
                            painter = painterResource(DsR.drawable.ic_nice_lock),
                            contentDescription = null,
                            tint = colors.textSecondary,
                            modifier = Modifier.size(spacing.iconSizeSmall),
                        )
                        Text(
                            text = stringResource(R.string.settings_privacy_promise),
                            style = NiceTheme.typography.caption,
                            color = colors.textSecondary,
                        )
                    }
                }
            }
            if (showDesignGallery) {
                item { SectionHeader(stringResource(R.string.settings_section_developer), Modifier.padding(top = spacing.m)) }
                item {
                    NiceCard(Modifier.fillMaxWidth(), onClick = onOpenDesignGallery) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(spacing.xs)) {
                                Text(
                                    stringResource(R.string.settings_design_gallery),
                                    style = NiceTheme.typography.bodyStrong,
                                    color = colors.textPrimary,
                                )
                                Text(
                                    stringResource(R.string.settings_design_gallery_body),
                                    style = NiceTheme.typography.caption,
                                    color = colors.textSecondary,
                                )
                            }
                            Icon(
                                painter = painterResource(DsR.drawable.ic_nice_chevron),
                                contentDescription = null,
                                tint = colors.textSecondary,
                                modifier = Modifier.size(spacing.iconSize),
                            )
                        }
                    }
                }
            }
            item { androidx.compose.foundation.layout.Spacer(Modifier.navigationBarsPadding()) }
        }
    }
}

private fun ThemeMode.labelRes(): Int = when (this) {
    ThemeMode.SYSTEM -> R.string.settings_theme_system
    ThemeMode.DARK -> R.string.settings_theme_dark
    ThemeMode.LIGHT -> R.string.settings_theme_light
}

@NicePreviews
@Composable
private fun SettingsScreenPreview() {
    NiceTheme(darkTheme = isSystemInDarkTheme()) {
        SettingsScreen(
            uiState = SettingsUiState(),
            appVersion = "0.1.0",
            showDesignGallery = true,
            onBack = {},
            onThemeModeSelected = {},
            onOpenDesignGallery = {},
        )
    }
}

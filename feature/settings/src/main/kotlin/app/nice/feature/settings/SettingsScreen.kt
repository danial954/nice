package app.nice.feature.settings

import androidx.annotation.DrawableRes
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.nice.core.common.model.ThemeMode
import app.nice.core.designsystem.component.NiceButton
import app.nice.core.designsystem.component.NiceButtonStyle
import app.nice.core.designsystem.component.NiceCard
import app.nice.core.designsystem.component.NiceTopBar
import app.nice.core.designsystem.component.PresetSegmentedControl
import app.nice.core.designsystem.component.SectionHeader
import app.nice.core.designsystem.component.niceBackdrop
import app.nice.core.designsystem.preview.NicePreviews
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.core.designsystem.theme.withReadoutDigits
import app.nice.core.designsystem.R as DsR

@Composable
internal fun SettingsRoute(
    appVersion: String,
    showDesignGallery: Boolean,
    onOpenDesignGallery: () -> Unit,
    viewModel: SettingsViewModel = hiltViewModel(),
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    SettingsScreen(
        uiState = uiState,
        appVersion = appVersion,
        showDesignGallery = showDesignGallery,
        onThemeModeSelected = viewModel::onThemeModeSelected,
        onOpenDesignGallery = onOpenDesignGallery,
        onSaveApiKey = viewModel::onSaveApiKey,
    )
}

@Composable
internal fun SettingsScreen(
    uiState: SettingsUiState,
    appVersion: String,
    showDesignGallery: Boolean,
    onThemeModeSelected: (ThemeMode) -> Unit,
    onOpenDesignGallery: () -> Unit,
    modifier: Modifier = Modifier,
    onSaveApiKey: (String) -> Unit = {},
) {
    val spacing = NiceTheme.spacing
    Column(
        modifier
            .fillMaxSize()
            .niceBackdrop(),
    ) {
        // Settings is a top-level tab: centred title, no back button.
        NiceTopBar(title = stringResource(R.string.settings_title), onBack = null)
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(
                start = spacing.screenPadding,
                end = spacing.screenPadding,
                top = spacing.s,
                bottom = spacing.xl,
            ),
            verticalArrangement = Arrangement.spacedBy(spacing.s + spacing.xs),
        ) {
            item {
                NiceCard(Modifier.fillMaxWidth()) {
                    SettingsRow(
                        icon = DsR.drawable.ic_nice_palette,
                        title = stringResource(R.string.settings_appearance_title),
                        body = stringResource(R.string.settings_appearance_body),
                    )
                    val labels = ThemeOptions.map { stringResource(it.labelRes()) }
                    PresetSegmentedControl(
                        options = labels,
                        selectedIndex = ThemeOptions.indexOf(uiState.themeMode),
                        onSelect = { onThemeModeSelected(ThemeOptions[it]) },
                        modifier = Modifier.padding(top = spacing.s),
                    )
                }
            }
            item { ApiKeyCard(uiState.hasApiKey, onSaveApiKey) }
            item {
                NiceCard(Modifier.fillMaxWidth()) {
                    SettingsRow(
                        icon = DsR.drawable.ic_nice_lock,
                        title = stringResource(R.string.settings_privacy_title),
                        body = stringResource(R.string.settings_privacy_promise),
                    )
                }
            }
            if (showDesignGallery) {
                item {
                    SectionHeader(
                        stringResource(R.string.settings_section_developer),
                        Modifier.padding(top = spacing.s),
                    )
                }
                item {
                    NiceCard(Modifier.fillMaxWidth(), onClick = onOpenDesignGallery) {
                        SettingsRow(
                            icon = DsR.drawable.ic_nice_tune,
                            title = stringResource(R.string.settings_design_gallery),
                            body = stringResource(R.string.settings_design_gallery_body),
                            showChevron = true,
                        )
                    }
                }
            }
            item { VersionCard(appVersion, Modifier.padding(top = spacing.s)) }
            item { Spacer(Modifier.navigationBarsPadding()) }
        }
    }
}

/** Where the user pastes the key of the image service (stored on this phone only). */
@Composable
private fun ApiKeyCard(hasKey: Boolean, onSave: (String) -> Unit) {
    val spacing = NiceTheme.spacing
    val colors = NiceTheme.colors
    var typed by remember { mutableStateOf("") }
    NiceCard(Modifier.fillMaxWidth()) {
        Column(verticalArrangement = Arrangement.spacedBy(spacing.s)) {
            SettingsRow(
                icon = DsR.drawable.ic_nice_tune,
                title = stringResource(R.string.settings_ai_title),
                body = stringResource(if (hasKey) R.string.settings_ai_stored else R.string.settings_ai_body),
            )
            OutlinedTextField(
                value = typed,
                onValueChange = { typed = it },
                label = { Text(stringResource(R.string.settings_ai_field)) },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
                textStyle = NiceTheme.typography.readout,
                modifier = Modifier.fillMaxWidth(),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(spacing.s)) {
                NiceButton(
                    text = stringResource(R.string.settings_ai_save),
                    onClick = {
                        onSave(typed)
                        typed = ""
                    },
                    enabled = typed.isNotBlank(),
                    compact = true,
                )
                if (hasKey) {
                    NiceButton(
                        text = stringResource(R.string.settings_ai_remove),
                        onClick = { onSave("") },
                        style = NiceButtonStyle.Ghost,
                        compact = true,
                    )
                }
            }
        }
    }
}

/** Settings list row: outline icon at the start, title + description, optional chevron. */
@Composable
private fun SettingsRow(
    @DrawableRes icon: Int,
    title: String,
    body: String,
    showChevron: Boolean = false,
) {
    val spacing = NiceTheme.spacing
    val colors = NiceTheme.colors
    Row(
        horizontalArrangement = Arrangement.spacedBy(spacing.m),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            painter = painterResource(icon),
            contentDescription = null,
            tint = colors.primary,
            modifier = Modifier.size(spacing.iconSize),
        )
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(spacing.xxs)) {
            Text(title, style = NiceTheme.typography.bodyStrong, color = colors.textPrimary)
            Text(body, style = NiceTheme.typography.caption, color = colors.textSecondary)
        }
        if (showChevron) {
            Icon(
                painter = painterResource(DsR.drawable.ic_nice_chevron),
                contentDescription = null,
                tint = colors.textSecondary,
                modifier = Modifier.size(spacing.iconSize),
            )
        }
    }
}

/** Version card at the bottom, as in the design: label, then the version as a Latin read-out. */
@Composable
private fun VersionCard(appVersion: String, modifier: Modifier = Modifier) {
    val colors = NiceTheme.colors
    NiceCard(modifier.fillMaxWidth(), elevated = true) {
        Column(
            Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(NiceTheme.spacing.xxs),
        ) {
            Text(
                text = stringResource(R.string.settings_version_label),
                style = NiceTheme.typography.caption,
                color = colors.textSecondary,
            )
            Text(
                text = appVersion.withReadoutDigits(),
                style = NiceTheme.typography.readout,
                color = colors.textPrimary,
            )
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
            onThemeModeSelected = {},
            onOpenDesignGallery = {},
        )
    }
}

package app.nice.feature.settings.gallery

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import app.nice.core.common.text.DigitShaper
import app.nice.core.designsystem.component.DisclaimerBanner
import app.nice.core.designsystem.component.NiceBottomSheet
import app.nice.core.designsystem.component.NiceButton
import app.nice.core.designsystem.component.NiceButtonStyle
import app.nice.core.designsystem.component.NiceCard
import app.nice.core.designsystem.component.NiceSlider
import app.nice.core.designsystem.component.NiceTopBar
import app.nice.core.designsystem.component.PresetSegmentedControl
import app.nice.core.designsystem.component.SectionHeader
import app.nice.core.designsystem.component.StatusPill
import app.nice.core.designsystem.theme.NiceColors
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.feature.settings.R
import app.nice.core.designsystem.R as DsR

/**
 * Debug-only gallery of every design-system token and component, so dark and light themes
 * can be reviewed on a real phone. Not reachable in release builds.
 */
@Composable
internal fun DesignGalleryScreen(onBack: () -> Unit) {
    val spacing = NiceTheme.spacing
    var showSheet by rememberSaveable { mutableStateOf(false) }
    Column(
        Modifier
            .fillMaxSize()
            .background(NiceTheme.colors.background),
    ) {
        NiceTopBar(title = stringResource(R.string.gallery_title), onBack = onBack)
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(
                start = spacing.screenPadding,
                end = spacing.screenPadding,
                top = spacing.s,
                bottom = spacing.xl,
            ),
            verticalArrangement = Arrangement.spacedBy(spacing.m),
        ) {
            item { SectionHeader(stringResource(R.string.gallery_section_colors)) }
            item { ColorSwatches(NiceTheme.colors) }
            item { SectionHeader(stringResource(R.string.gallery_section_type)) }
            item { TypeScale() }
            item { SectionHeader(stringResource(R.string.gallery_section_components)) }
            item { ComponentSamples(onOpenSheet = { showSheet = true }) }
            item { Spacer(Modifier.navigationBarsPadding()) }
        }
    }
    if (showSheet) {
        NiceBottomSheet(
            onDismissRequest = { showSheet = false },
            title = stringResource(R.string.gallery_sheet_title),
        ) {
            SliderSample()
            NiceButton(
                text = stringResource(R.string.gallery_button_primary),
                onClick = { showSheet = false },
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ColorSwatches(colors: NiceColors) {
    val swatches = listOf(
        "background" to colors.background,
        "surface" to colors.surface,
        "surfaceElevated" to colors.surfaceElevated,
        "primary" to colors.primary,
        "onPrimary" to colors.onPrimary,
        "measure" to colors.measure,
        "textPrimary" to colors.textPrimary,
        "textSecondary" to colors.textSecondary,
        "outline" to colors.outline,
        "success" to colors.success,
        "warning" to colors.warning,
        "error" to colors.error,
    )
    val spacing = NiceTheme.spacing
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(spacing.s),
        verticalArrangement = Arrangement.spacedBy(spacing.s),
    ) {
        swatches.forEach { (name, color) -> Swatch(name, color) }
    }
}

@Composable
private fun Swatch(name: String, color: Color) {
    val spacing = NiceTheme.spacing
    Column(
        Modifier.width(spacing.xxl + spacing.xl + spacing.s),
        verticalArrangement = Arrangement.spacedBy(spacing.xs),
    ) {
        Spacer(
            Modifier
                .fillMaxWidth()
                .height(spacing.xxl)
                .clip(NiceTheme.shapes.small)
                .background(color)
                .border(spacing.hairline, NiceTheme.colors.outline, NiceTheme.shapes.small),
        )
        // Token names are developer-facing identifiers, shown only in this debug screen.
        Text(name, style = NiceTheme.typography.caption.copy(fontFamily = NiceTheme.typography.readout.fontFamily), color = NiceTheme.colors.textSecondary)
    }
}

@Composable
private fun TypeScale() {
    val t = NiceTheme.typography
    val c = NiceTheme.colors
    NiceCard(Modifier.fillMaxWidth()) {
        Text(stringResource(R.string.gallery_type_display), style = t.display, color = c.textPrimary)
        Text(stringResource(R.string.gallery_type_title), style = t.title, color = c.textPrimary)
        Text(stringResource(R.string.gallery_type_body), style = t.body, color = c.textPrimary)
        Text(stringResource(R.string.gallery_type_label), style = t.label, color = c.textPrimary)
        Text(stringResource(R.string.gallery_type_caption), style = t.caption, color = c.textSecondary)
        Text(stringResource(R.string.gallery_type_readout), style = t.readoutLarge, color = c.textPrimary)
        Text(stringResource(DsR.string.brand_wordmark), style = t.wordmark, color = c.textPrimary)
    }
}

@Composable
private fun SliderSample() {
    var value by rememberSaveable { mutableFloatStateOf(2f) }
    val number = DigitShaper.formatDecimal(value.toDouble(), 1, NiceTheme.numerals.readout)
    NiceSlider(
        label = stringResource(R.string.gallery_slider_label),
        value = value,
        onValueChange = { value = it },
        valueRange = 0f..4f,
        valueText = stringResource(R.string.gallery_slider_value, number),
        detents = listOf(1f, 2f, 3.5f),
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ComponentSamples(onOpenSheet: () -> Unit) {
    val spacing = NiceTheme.spacing
    var preset by rememberSaveable { mutableIntStateOf(1) }
    Column(verticalArrangement = Arrangement.spacedBy(spacing.m)) {
        NiceButton(stringResource(R.string.gallery_button_primary), {}, Modifier.fillMaxWidth())
        NiceButton(
            stringResource(R.string.gallery_button_secondary),
            {},
            Modifier.fillMaxWidth(),
            style = NiceButtonStyle.Secondary,
            leadingIcon = DsR.drawable.ic_nice_tune,
        )
        NiceButton(stringResource(R.string.gallery_button_ghost), {}, Modifier.fillMaxWidth(), style = NiceButtonStyle.Ghost)
        PresetSegmentedControl(
            options = listOf(
                stringResource(R.string.gallery_preset_natural),
                stringResource(R.string.gallery_preset_moderate),
                stringResource(R.string.gallery_preset_pronounced),
            ),
            selectedIndex = preset,
            onSelect = { preset = it },
        )
        SliderSample()
        DisclaimerBanner(stringResource(R.string.gallery_disclaimer))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(spacing.s)) {
            StatusPill(stringResource(R.string.gallery_pill_licensed), highlighted = true)
            StatusPill(stringResource(R.string.gallery_pill_soon))
        }
        Row(Modifier.padding(top = spacing.xs)) {
            NiceButton(
                stringResource(R.string.gallery_open_sheet),
                onOpenSheet,
                Modifier.fillMaxWidth(),
                style = NiceButtonStyle.Secondary,
            )
        }
        Spacer(Modifier.size(spacing.xs))
    }
}

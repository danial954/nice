package app.nice.feature.studio

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import app.nice.core.designsystem.component.NiceButton
import app.nice.core.designsystem.component.NiceButtonStyle
import app.nice.core.designsystem.component.NiceIconButton
import app.nice.core.designsystem.component.NiceSlider
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.core.designsystem.theme.withReadoutDigits
import app.nice.procedures.api.ParameterSpec
import app.nice.procedures.api.ParameterUnit
import app.nice.procedures.api.ParameterValues
import app.nice.procedures.api.PresetLevel
import app.nice.core.designsystem.R as DsR

/**
 * Phase 3: one raw slider per procedure parameter (limits from the procedure JSON, preset values
 * as detents), over the bottom of the camera. Collapsed it is a single "adjust" button so the
 * face stays visible. Phase 4 replaces it with presets and the fine-tune sheet.
 */
@Composable
internal fun ParameterPanel(
    title: String,
    parameters: List<ParameterSpec>,
    presets: Map<PresetLevel, ParameterValues>,
    values: ParameterValues,
    expanded: Boolean,
    onExpandedChange: (Boolean) -> Unit,
    onValueChange: (String, Float) -> Unit,
    onReset: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val spacing = NiceTheme.spacing
    if (!expanded) {
        NiceButton(
            text = stringResource(R.string.studio_adjust),
            onClick = { onExpandedChange(true) },
            modifier = modifier.padding(spacing.m),
            style = NiceButtonStyle.Secondary,
            leadingIcon = DsR.drawable.ic_nice_tune,
            compact = true,
        )
        return
    }
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(spacing.s)
            .clip(NiceTheme.shapes.card)
            .background(NiceTheme.colors.surface.copy(alpha = NiceTheme.alpha.overlayPanel))
            .padding(horizontal = spacing.m, vertical = spacing.s),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                text = title,
                style = NiceTheme.typography.bodyStrong,
                color = NiceTheme.colors.textPrimary,
                modifier = Modifier.weight(1f),
            )
            NiceButton(
                text = stringResource(R.string.studio_reset),
                onClick = onReset,
                style = NiceButtonStyle.Ghost,
                compact = true,
            )
            NiceIconButton(
                icon = DsR.drawable.ic_nice_close,
                contentDescription = stringResource(DsR.string.ds_cd_close),
                onClick = { onExpandedChange(false) },
            )
        }
        Column(
            modifier = Modifier
                .heightIn(max = spacing.studioPanelMaxHeight)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(spacing.s),
        ) {
            for (spec in parameters) {
                val value = values.getOrDefault(spec)
                NiceSlider(
                    label = procedureText(spec.labelKey),
                    value = value,
                    onValueChange = { onValueChange(spec.id, it) },
                    valueRange = spec.min..spec.max,
                    valueText = valueText(spec.unit, value).withReadoutDigits(),
                    detents = presets.values.mapNotNull { it[spec.id] }.distinct(),
                )
            }
        }
    }
}

@Composable
private fun valueText(unit: ParameterUnit, value: Float): String = when (unit) {
    ParameterUnit.MILLIMETER -> stringResource(R.string.studio_value_mm, value)
    ParameterUnit.DEGREE -> stringResource(R.string.studio_value_degree, value)
    ParameterUnit.PERCENT -> stringResource(R.string.studio_value_percent, value)
}

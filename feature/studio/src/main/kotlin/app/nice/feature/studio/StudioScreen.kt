package app.nice.feature.studio

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import app.nice.core.designsystem.component.DisclaimerBanner
import app.nice.core.designsystem.component.NiceButton
import app.nice.core.designsystem.component.NiceButtonStyle
import app.nice.core.designsystem.component.NiceEmptyState
import app.nice.core.designsystem.component.NiceSlider
import app.nice.core.designsystem.component.NiceTopBar
import app.nice.core.designsystem.component.PresetSegmentedControl
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.core.designsystem.theme.withReadoutDigits
import app.nice.face.engine.still.StudioViewKind
import app.nice.procedures.api.ParameterSpec
import app.nice.procedures.api.ParameterUnit
import app.nice.procedures.api.ParameterValues
import app.nice.procedures.api.PresetLevel
import app.nice.core.designsystem.R as DsR

/** Everything the studio screen can do; [StudioRoute] binds it to the ViewModel. */
internal class StudioActions(
    val onBack: () -> Unit = {},
    val onRetake: () -> Unit = {},
    val onSelectView: (StudioViewKind) -> Unit = {},
    val onStyle: (NoseStyle) -> Unit = {},
    val onIntensity: (Float) -> Unit = {},
    val onParameter: (String, Float) -> Unit = { _, _ -> },
    val onResetFineTune: () -> Unit = {},
    val onToggleFineTune: () -> Unit = {},
    val onGender: (NoseGender) -> Unit = {},
    val onForm: (NoseForm) -> Unit = {},
    val onGenerate: () -> Unit = {},
    val onShowPreview: (Boolean) -> Unit = {},
    val onConsent: (Boolean) -> Unit = {},
)

/**
 * The photo studio: the still with the edit (press and hold for the original), the view
 * selector, nose style + intensity, and the collapsible fine-tune sliders. No measurement
 * numbers until the accuracy lab meets its thresholds (PROGRESS.md, phase C).
 */
@Composable
internal fun StudioScreen(
    state: StudioUiState,
    parameters: List<ParameterSpec>,
    presets: Map<PresetLevel, ParameterValues>,
    actions: StudioActions,
    showDebug: Boolean,
) {
    val colors = NiceTheme.colors
    var showPoints by remember { mutableStateOf(false) }
    Column(
        Modifier
            .fillMaxSize()
            .background(colors.background)
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        NiceTopBar(
            title = stringResource(R.string.studio_title),
            onBack = actions.onBack,
            actions = {
                if (showDebug && state.photo is PhotoUi.Ready) {
                    NiceButton(
                        text = stringResource(R.string.studio_debug_points),
                        onClick = { showPoints = !showPoints },
                        style = NiceButtonStyle.Ghost,
                        compact = true,
                    )
                }
            },
        )
        if (!state.loading && !state.hasSet) {
            NoSet(actions.onRetake, Modifier.weight(1f))
        } else {
            Studio(state, parameters, presets, actions, showDebug, showPoints)
        }
    }
}

@Composable
private fun ColumnScope.Studio(
    state: StudioUiState,
    parameters: List<ParameterSpec>,
    presets: Map<PresetLevel, ParameterValues>,
    actions: StudioActions,
    showDebug: Boolean,
    showPoints: Boolean,
) {
    val spacing = NiceTheme.spacing
    PhotoArea(
        photo = state.photo,
        showPoints = showDebug && showPoints,
        onRetake = actions.onRetake,
        modifier = Modifier
            .weight(1f)
            .fillMaxWidth(),
    )
    if (showDebug) DebugLine(state.photo)
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = spacing.screenPadding, vertical = spacing.s),
        verticalArrangement = Arrangement.spacedBy(spacing.s),
    ) {
        if (state.views.size > 1) {
            PresetSegmentedControl(
                options = state.views.map { stringResource(it.label()) },
                selectedIndex = state.views.indexOf(state.selected).coerceAtLeast(0),
                onSelect = { actions.onSelectView(state.views[it]) },
            )
        }
        if (state.libraryMode) LibraryControls(state, actions) else Controls(state, parameters, presets, actions)
        DisclaimerBanner(text = stringResource(R.string.studio_disclaimer))
    }
    if (state.askConsent) ConsentDialog(actions.onConsent)
}

/** The nose library: which nose, and the button that makes the preview photorealistic. */
@Composable
private fun LibraryControls(state: StudioUiState, actions: StudioActions) {
    val spacing = NiceTheme.spacing
    val colors = NiceTheme.colors
    val genders = NoseGender.entries
    val forms = NoseForm.entries
    PresetSegmentedControl(
        options = genders.map { stringResource(it.label()) },
        selectedIndex = genders.indexOf(state.gender),
        onSelect = { actions.onGender(genders[it]) },
    )
    PresetSegmentedControl(
        options = forms.map { stringResource(it.label()) },
        selectedIndex = forms.indexOf(state.form),
        onSelect = { actions.onForm(forms[it]) },
    )
    val ai = state.ai
    if (state.headTurned) {
        Text(
            text = stringResource(R.string.studio_head_turned),
            style = NiceTheme.typography.caption,
            color = colors.warning,
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth(),
        )
    }
    if (ai == AiUi.Done) {
        PresetSegmentedControl(
            options = listOf(stringResource(R.string.studio_show_ai), stringResource(R.string.studio_show_preview)),
            selectedIndex = if (state.showPreview) 1 else 0,
            onSelect = { actions.onShowPreview(it == 1) },
        )
    }
    if (ai == AiUi.Working) {
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(spacing.s, Alignment.CenterHorizontally),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CircularProgressIndicator(Modifier.size(spacing.iconSize), color = colors.primary)
            Text(stringResource(R.string.studio_ai_working), style = NiceTheme.typography.caption, color = colors.textPrimary)
        }
    } else {
        NiceButton(
            text = stringResource(if (ai == AiUi.Done) R.string.studio_ai_again else R.string.studio_ai_generate),
            onClick = actions.onGenerate,
            modifier = Modifier.fillMaxWidth(),
        )
    }
    Text(
        text = stringResource(
            when (ai) {
                AiUi.Done -> R.string.studio_ai_done
                is AiUi.Failed -> ai.problem.message()
                else -> R.string.studio_ai_preview
            },
        ),
        style = NiceTheme.typography.caption,
        color = if (ai is AiUi.Failed) colors.warning else colors.textSecondary,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun ConsentDialog(onConsent: (Boolean) -> Unit) {
    AlertDialog(
        onDismissRequest = { onConsent(false) },
        title = { Text(stringResource(R.string.studio_consent_title), style = NiceTheme.typography.titleStrong) },
        text = { Text(stringResource(R.string.studio_consent_body), style = NiceTheme.typography.body) },
        confirmButton = {
            NiceButton(text = stringResource(R.string.studio_consent_accept), onClick = { onConsent(true) }, compact = true)
        },
        dismissButton = {
            NiceButton(
                text = stringResource(R.string.studio_consent_cancel),
                onClick = { onConsent(false) },
                style = NiceButtonStyle.Ghost,
                compact = true,
            )
        },
        containerColor = NiceTheme.colors.surfaceElevated,
        titleContentColor = NiceTheme.colors.textPrimary,
        textContentColor = NiceTheme.colors.textSecondary,
    )
}

private fun NoseGender.label(): Int = when (this) {
    NoseGender.MALE -> R.string.studio_nose_male
    NoseGender.FEMALE -> R.string.studio_nose_female
}

private fun NoseForm.label(): Int = when (this) {
    NoseForm.NATURAL -> R.string.studio_style_natural
    NoseForm.FANCY -> R.string.studio_style_fancy
}

private fun AiProblem.message(): Int = when (this) {
    AiProblem.NO_KEY -> R.string.studio_ai_no_key
    AiProblem.KEY -> R.string.studio_ai_bad_key
    AiProblem.QUOTA -> R.string.studio_ai_quota
    AiProblem.NETWORK -> R.string.studio_ai_network
    AiProblem.SERVER -> R.string.studio_ai_server
}

@Composable
private fun PhotoArea(photo: PhotoUi, showPoints: Boolean, onRetake: () -> Unit, modifier: Modifier) {
    val colors = NiceTheme.colors
    val spacing = NiceTheme.spacing
    var holding by remember { mutableStateOf(false) }
    Box(modifier.background(colors.surface), contentAlignment = Alignment.Center) {
        when (photo) {
            PhotoUi.None -> Unit
            PhotoUi.Analysing -> {
                ScanOverlay(Modifier.fillMaxSize())
                Caption(stringResource(R.string.studio_analysing), Modifier.align(Alignment.BottomCenter))
            }
            is PhotoUi.Ready -> {
                WarpedPhoto(
                    bitmap = photo.bitmap,
                    mesh = photo.mesh,
                    patch = photo.patch,
                    showOriginal = holding,
                    points = if (showPoints) photo.points else emptyList(),
                    focus = photo.focus,
                    modifier = Modifier
                        .fillMaxSize()
                        .pointerInput(Unit) {
                            detectTapGestures(onPress = {
                                holding = true
                                tryAwaitRelease()
                                holding = false
                            })
                        },
                )
                Caption(
                    stringResource(if (holding) R.string.studio_original else R.string.studio_hold_hint),
                    Modifier.align(Alignment.BottomCenter),
                )
            }
            is PhotoUi.Failed -> {
                photo.bitmap?.let {
                    WarpedPhoto(it, mesh = null, showOriginal = true, modifier = Modifier.fillMaxSize().alpha(NiceTheme.alpha.dimmedPhoto))
                }
                Column(
                    Modifier
                        .padding(spacing.l)
                        .clip(NiceTheme.shapes.card)
                        .background(colors.surfaceElevated)
                        .padding(spacing.m),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(spacing.s),
                ) {
                    Text(
                        text = stringResource(photo.problem.message()),
                        style = NiceTheme.typography.body,
                        color = colors.textPrimary,
                        textAlign = TextAlign.Center,
                    )
                    NiceButton(
                        text = stringResource(R.string.studio_retake),
                        onClick = onRetake,
                        style = NiceButtonStyle.Secondary,
                        leadingIcon = DsR.drawable.ic_nice_camera,
                        compact = true,
                    )
                }
            }
        }
    }
}

@Composable
private fun Caption(text: String, modifier: Modifier) {
    val spacing = NiceTheme.spacing
    Text(
        text = text,
        style = NiceTheme.typography.caption,
        color = NiceTheme.colors.textPrimary,
        modifier = modifier
            .padding(spacing.s)
            .clip(NiceTheme.shapes.pill)
            .background(NiceTheme.colors.surface.copy(alpha = NiceTheme.alpha.overlayPanel))
            .padding(horizontal = spacing.m, vertical = spacing.xs),
    )
}

@Composable
private fun Controls(
    state: StudioUiState,
    parameters: List<ParameterSpec>,
    presets: Map<PresetLevel, ParameterValues>,
    actions: StudioActions,
) {
    val spacing = NiceTheme.spacing
    val styles = NoseStyle.entries
    PresetSegmentedControl(
        options = styles.map { stringResource(it.label()) },
        selectedIndex = styles.indexOf(state.style),
        onSelect = { actions.onStyle(styles[it]) },
    )
    NiceSlider(
        label = stringResource(R.string.studio_intensity),
        value = state.intensity * PERCENT,
        onValueChange = { actions.onIntensity(it / PERCENT) },
        valueRange = 0f..PERCENT,
        valueText = stringResource(R.string.studio_value_percent, state.intensity * PERCENT).withReadoutDigits(),
    )
    Row(verticalAlignment = Alignment.CenterVertically) {
        NiceButton(
            text = stringResource(if (state.custom) R.string.studio_fine_tune_custom else R.string.studio_fine_tune),
            onClick = actions.onToggleFineTune,
            style = NiceButtonStyle.Ghost,
            leadingIcon = DsR.drawable.ic_nice_tune,
            compact = true,
            modifier = Modifier.weight(1f),
        )
        if (state.fineTuneOpen && state.custom) {
            NiceButton(
                text = stringResource(R.string.studio_reset_fine_tune),
                onClick = actions.onResetFineTune,
                style = NiceButtonStyle.Ghost,
                compact = true,
            )
        }
    }
    if (state.fineTuneOpen) {
        Column(
            Modifier
                .heightIn(max = spacing.studioPanelMaxHeight)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(spacing.s),
        ) {
            if (state.selected == StudioViewKind.PROFILE) {
                Text(
                    text = stringResource(R.string.studio_front_only_note),
                    style = NiceTheme.typography.caption,
                    color = NiceTheme.colors.textSecondary,
                )
            }
            for (spec in parameters) {
                val value = state.values.getOrDefault(spec)
                NiceSlider(
                    label = procedureText(spec.labelKey),
                    value = value,
                    onValueChange = { actions.onParameter(spec.id, it) },
                    valueRange = spec.min..spec.max,
                    valueText = valueText(spec.unit, value).withReadoutDigits(),
                    detents = presets.values.mapNotNull { it[spec.id] }.distinct(),
                )
            }
        }
    }
}

@Composable
private fun NoSet(onCapture: () -> Unit, modifier: Modifier) {
    Column(
        modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(NiceTheme.spacing.l, Alignment.CenterVertically),
    ) {
        NiceEmptyState(
            icon = DsR.drawable.ic_nice_camera,
            title = stringResource(R.string.studio_no_set_title),
            body = stringResource(R.string.studio_no_set_body),
        )
        NiceButton(text = stringResource(R.string.studio_no_set_cta), onClick = onCapture, leadingIcon = DsR.drawable.ic_nice_camera)
    }
}

@Composable
private fun DebugLine(photo: PhotoUi) {
    val text = when (photo) {
        is PhotoUi.Ready -> if (photo.templateMillis != null) {
            stringResource(
                R.string.studio_debug_template,
                photo.bitmap.width,
                photo.bitmap.height,
                photo.analysisMillis,
                photo.points.size,
                photo.templateMillis,
                photo.editMillis,
            )
        } else {
            stringResource(
                R.string.studio_debug_info,
                photo.bitmap.width,
                photo.bitmap.height,
                photo.analysisMillis,
                photo.points.size,
                photo.mesh?.foldScale ?: 1f,
            )
        }
        else -> return
    }
    Text(
        text = text.withReadoutDigits(),
        // The read-out style always lays out left-to-right (Latin units, numbers).
        style = NiceTheme.typography.readout,
        color = NiceTheme.colors.textSecondary,
        modifier = Modifier.padding(horizontal = NiceTheme.spacing.screenPadding),
    )
}

private fun StudioViewKind.label(): Int = when (this) {
    StudioViewKind.FRONT -> R.string.studio_view_front
    StudioViewKind.OBLIQUE -> R.string.studio_view_oblique
    StudioViewKind.PROFILE -> R.string.studio_view_profile
}

private fun NoseStyle.label(): Int = when (this) {
    NoseStyle.NATURAL -> R.string.studio_style_natural
    NoseStyle.SEMI_FANCY -> R.string.studio_style_semi_fancy
    NoseStyle.FANCY -> R.string.studio_style_fancy
}

private fun PhotoProblem.message(): Int = when (this) {
    PhotoProblem.NO_FACE -> R.string.studio_problem_no_face
    PhotoProblem.NO_PROFILE -> R.string.studio_problem_no_profile
    PhotoProblem.UNREADABLE -> R.string.studio_problem_unreadable
}

@Composable
private fun valueText(unit: ParameterUnit, value: Float): String = when (unit) {
    ParameterUnit.MILLIMETER -> stringResource(R.string.studio_value_mm, value)
    ParameterUnit.DEGREE -> stringResource(R.string.studio_value_degree, value)
    ParameterUnit.PERCENT -> stringResource(R.string.studio_value_percent, value)
}

private const val PERCENT = 100f

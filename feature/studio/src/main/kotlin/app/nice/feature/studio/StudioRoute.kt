package app.nice.feature.studio

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle

/**
 * The photo studio for the latest capture set.
 *
 * @param onRetake opens guided capture (no set yet, or a still that could not be analysed).
 * @param showDebug detected points, analysis time and image size (debug builds).
 */
@Composable
internal fun StudioRoute(onBack: () -> Unit, onRetake: () -> Unit, showDebug: Boolean) {
    val viewModel: StudioViewModel = hiltViewModel()
    val state by viewModel.state.collectAsStateWithLifecycle()
    StudioScreen(
        state = state,
        parameters = viewModel.procedure.parameters,
        presets = viewModel.procedure.presets,
        actions = StudioActions(
            onBack = onBack,
            onRetake = onRetake,
            onSelectView = viewModel::onSelectView,
            onStyle = viewModel::onStyle,
            onIntensity = viewModel::onIntensity,
            onParameter = viewModel::onParameter,
            onResetFineTune = viewModel::onResetFineTune,
            onToggleFineTune = viewModel::onToggleFineTune,
            onGender = viewModel::onGender,
            onForm = viewModel::onForm,
            onGenerate = viewModel::onGenerate,
            onShowPreview = viewModel::onShowPreview,
            onConsent = viewModel::onConsent,
        ),
        showDebug = showDebug,
    )
}

package app.nice.feature.studio

import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import app.nice.core.designsystem.component.PresetSegmentedControl
import app.nice.core.designsystem.component.SectionHeader
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.face.engine.AnalysisSize
import app.nice.face.engine.BusyFramePolicy
import app.nice.face.engine.DelegatePolicy
import app.nice.face.engine.FaceTrackerConfig

/**
 * Debug builds only: switches the engine settings that decide live performance, so one APK can
 * compare them on a phone. Every change takes effect at once (the camera re-binds when needed).
 */
@Composable
internal fun EngineDebugOptions(
    config: FaceTrackerConfig,
    onChange: (FaceTrackerConfig) -> Unit,
    viewOptions: StudioDebugOptions,
    onViewOptionsChange: (StudioDebugOptions) -> Unit,
    modifier: Modifier = Modifier,
) {
    val auto = stringResource(R.string.studio_debug_auto)
    val on = stringResource(R.string.studio_debug_on)
    val off = stringResource(R.string.studio_debug_off)
    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(NiceTheme.spacing.s),
    ) {
        SectionHeader(stringResource(R.string.studio_debug_view_section), emphasized = true)
        Choice(
            label = R.string.studio_debug_renderer,
            options = RendererMode.entries,
            selected = viewOptions.renderer,
            text = {
                stringResource(if (it == RendererMode.GL) R.string.studio_debug_renderer_gl else R.string.studio_debug_renderer_preview)
            },
        ) { onViewOptionsChange(viewOptions.copy(renderer = it)) }
        Choice(
            label = R.string.studio_debug_wireframe,
            options = listOf(false, true),
            selected = viewOptions.wireframe,
            text = { if (it) on else off },
        ) { onViewOptionsChange(viewOptions.copy(wireframe = it)) }
        Choice(
            label = R.string.studio_debug_landmarks,
            options = listOf(false, true),
            selected = viewOptions.landmarks,
            text = { if (it) on else off },
        ) { onViewOptionsChange(viewOptions.copy(landmarks = it)) }
        Choice(
            label = R.string.studio_debug_rotation,
            options = ROTATIONS,
            selected = viewOptions.extraRotationDegrees,
            text = { stringResource(R.string.studio_debug_yaw, it.toFloat()) },
        ) { onViewOptionsChange(viewOptions.copy(extraRotationDegrees = it)) }
        Choice(
            label = R.string.studio_debug_flip,
            options = listOf(false, true),
            selected = viewOptions.extraFlip,
            text = { if (it) on else off },
        ) { onViewOptionsChange(viewOptions.copy(extraFlip = it)) }
        SectionHeader(stringResource(R.string.studio_debug_engine_section), emphasized = true)
        Choice(
            label = R.string.studio_debug_delegate,
            options = DelegatePolicy.entries,
            selected = config.delegatePolicy,
            text = { if (it == DelegatePolicy.AUTO) auto else it.delegates.single().name },
        ) { onChange(config.copy(delegatePolicy = it)) }
        Choice(
            label = R.string.studio_debug_analysis,
            options = AnalysisSize.entries.reversed(),
            selected = config.analysisSize,
            text = { stringResource(R.string.studio_debug_size, it.width, it.height) },
        ) { onChange(config.copy(analysisSize = it)) }
        Choice(
            label = R.string.studio_debug_camera_fps,
            options = listOf(CAMERA_FPS, null),
            selected = config.targetCameraFps,
            text = { it?.toString() ?: auto },
        ) { onChange(config.copy(targetCameraFps = it)) }
        Choice(
            label = R.string.studio_debug_busy,
            options = BusyFramePolicy.entries,
            selected = config.busyFrames,
            text = {
                stringResource(
                    if (it == BusyFramePolicy.DROP) R.string.studio_debug_busy_drop else R.string.studio_debug_busy_wait,
                )
            },
        ) { onChange(config.copy(busyFrames = it)) }
        Choice(
            label = R.string.studio_debug_transform,
            options = listOf(true, false),
            selected = config.outputTransform,
            text = { if (it) on else off },
        ) { onChange(config.copy(outputTransform = it)) }
        Choice(
            label = R.string.studio_debug_blendshapes,
            options = listOf(false, true),
            selected = config.outputBlendshapes,
            text = { if (it) on else off },
        ) { onChange(config.copy(outputBlendshapes = it)) }
    }
}

@Composable
private fun <T> Choice(
    @StringRes label: Int,
    options: List<T>,
    selected: T,
    text: @Composable (T) -> String,
    onSelect: (T) -> Unit,
) {
    SectionHeader(stringResource(label))
    PresetSegmentedControl(
        options = options.map { text(it) },
        selectedIndex = options.indexOf(selected).coerceAtLeast(0),
        onSelect = { onSelect(options[it]) },
    )
}

/** The camera frame-rate target offered besides the camera's default. */
private const val CAMERA_FPS = 30

/** Extra image rotations offered for phones that report their orientation oddly. */
private val ROTATIONS = listOf(0, 90, 180, 270)

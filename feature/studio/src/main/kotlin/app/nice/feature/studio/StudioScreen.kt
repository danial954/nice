package app.nice.feature.studio

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.Preview
import androidx.camera.view.PreviewView
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.nice.core.designsystem.component.ImmersiveMode
import app.nice.core.designsystem.component.NiceBottomSheet
import app.nice.core.designsystem.component.NiceButton
import app.nice.core.designsystem.component.NiceEmptyState
import app.nice.core.designsystem.component.NiceIconButton
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.core.designsystem.theme.withReadoutDigits
import app.nice.face.engine.EngineStats
import app.nice.face.engine.FaceFrame
import app.nice.face.engine.FaceTracker
import app.nice.face.engine.FaceTrackerConfig
import app.nice.face.engine.LiveCamera
import app.nice.face.engine.deform.LiveDeformer
import app.nice.face.engine.render.LiveFaceView
import app.nice.core.designsystem.R as DsR

/** Camera permission as the studio sees it. */
internal enum class CameraPermission { Granted, NotRequested, Denied, PermanentlyDenied }

/**
 * Live studio. Phase 3: the front camera drawn through the deformed face mesh (GL), raw sliders
 * for the procedure's parameters, a hint when no face is visible or the head is turned too far,
 * and in debug builds a read-out that opens the engine sheet. Immersive, always dark, keeps the
 * screen on.
 */
@Composable
internal fun StudioRoute(
    onBack: () -> Unit,
    showDebugOverlay: Boolean,
    viewModel: StudioViewModel = hiltViewModel(),
) {
    val context = LocalContext.current
    var permission by remember { mutableStateOf(context.cameraPermission(asked = false)) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        permission = context.cameraPermission(asked = true)
    }
    // Back from the system settings: pick up a permission granted there.
    LifecycleResumeEffect(Unit) {
        if (context.hasCameraPermission()) permission = CameraPermission.Granted
        onPauseOrDispose {}
    }
    val frame = viewModel.frames.collectAsStateWithLifecycle()
    val stats = viewModel.stats.collectAsStateWithLifecycle()
    val cameraError by viewModel.cameraError.collectAsStateWithLifecycle()
    val engineConfig by viewModel.engineConfig.collectAsStateWithLifecycle()
    val debugOptions by viewModel.debugOptions.collectAsStateWithLifecycle()
    val values by viewModel.values.collectAsStateWithLifecycle()
    val turnedAway by viewModel.deformer.turnedAway.collectAsStateWithLifecycle()
    // Recompose only when a face appears or disappears, not on every frame.
    val hasFace by remember { derivedStateOf { frame.value != null } }
    var liveView by remember { mutableStateOf<LiveFaceView?>(null) }
    val procedure = viewModel.procedure

    StudioScreen(
        permission = permission,
        cameraError = cameraError,
        hasFace = hasFace,
        turnedAway = turnedAway,
        frame = { frame.value },
        stats = { stats.value },
        renderStats = {
            RenderStats(
                renderFps = liveView?.renderFps ?: 0f,
                meshPoints = viewModel.deformer.pointCount,
                deformMillis = viewModel.deformer.lastMillis,
                yawDegrees = viewModel.deformer.latest?.yawDegrees,
            )
        },
        highlight = procedure.region.landmarkIndices,
        showDebugOverlay = showDebugOverlay,
        engineConfig = engineConfig,
        onEngineConfigChange = viewModel::onEngineConfigChange,
        debugOptions = debugOptions,
        onDebugOptionsChange = viewModel::onDebugOptionsChange,
        panel = { modifier ->
            var expanded by rememberSaveable { mutableStateOf(false) }
            ParameterPanel(
                title = procedureText(procedure.nameKey),
                parameters = procedure.parameters,
                presets = procedure.presets,
                values = values,
                expanded = expanded,
                onExpandedChange = { expanded = it },
                onValueChange = viewModel::onValueChange,
                onReset = viewModel::onReset,
                modifier = modifier,
            )
        },
        onBack = onBack,
        onRequestPermission = { launcher.launch(Manifest.permission.CAMERA) },
        onOpenSettings = { context.openAppSettings() },
        cameraContent = {
            CameraContent(
                tracker = viewModel.tracker,
                deformer = viewModel.deformer,
                config = engineConfig,
                debugOptions = debugOptions,
                onLiveView = { liveView = it },
                onError = viewModel::onCameraError,
            )
        },
    )
}

@Composable
internal fun StudioScreen(
    permission: CameraPermission,
    cameraError: Boolean,
    hasFace: Boolean,
    turnedAway: Boolean,
    frame: () -> FaceFrame?,
    stats: () -> EngineStats,
    renderStats: () -> RenderStats,
    highlight: Set<Int>,
    showDebugOverlay: Boolean,
    engineConfig: FaceTrackerConfig,
    onEngineConfigChange: (FaceTrackerConfig) -> Unit,
    debugOptions: StudioDebugOptions,
    onDebugOptionsChange: (StudioDebugOptions) -> Unit,
    panel: @Composable (Modifier) -> Unit,
    onBack: () -> Unit,
    onRequestPermission: () -> Unit,
    onOpenSettings: () -> Unit,
    cameraContent: @Composable () -> Unit,
) {
    var showEngineSheet by remember { mutableStateOf(false) }
    NiceTheme(darkTheme = true) {
        ImmersiveMode()
        Box(
            Modifier
                .fillMaxSize()
                .background(NiceTheme.colors.background),
        ) {
            when {
                permission != CameraPermission.Granted -> PermissionContent(permission, onRequestPermission, onOpenSettings)
                cameraError -> CenteredState {
                    NiceEmptyState(
                        icon = DsR.drawable.ic_nice_camera,
                        title = stringResource(R.string.studio_camera_error_title),
                        body = stringResource(R.string.studio_camera_error_body),
                    )
                }
                else -> {
                    cameraContent()
                    if (showDebugOverlay && debugOptions.landmarks) LandmarkOverlay(frame, highlight, Modifier.fillMaxSize())
                    Hint(
                        text = stringResource(if (!hasFace) R.string.studio_hint_face else R.string.studio_hint_turn),
                        visible = !hasFace || turnedAway,
                        modifier = Modifier.align(Alignment.TopCenter),
                    )
                    Column(
                        Modifier
                            .align(Alignment.BottomCenter)
                            .safeDrawingPadding(),
                    ) {
                        if (showDebugOverlay) {
                            DebugPanel(stats, renderStats, onClick = { showEngineSheet = true })
                        }
                        panel(Modifier.align(Alignment.End))
                    }
                }
            }
            BackButton(onBack, Modifier.align(Alignment.TopStart))
        }
        if (showEngineSheet) {
            NiceBottomSheet(
                onDismissRequest = { showEngineSheet = false },
                title = stringResource(R.string.studio_debug_sheet_title),
            ) {
                EngineDebugOptions(engineConfig, onEngineConfigChange, debugOptions, onDebugOptionsChange)
            }
        }
    }
}

/**
 * The camera: drawn through the deformed mesh ([LiveFaceView]) or, as a debug fallback, a plain
 * [PreviewView]. The camera is re-bound when the view or a camera setting changes.
 */
@Composable
private fun CameraContent(
    tracker: FaceTracker,
    deformer: LiveDeformer,
    config: FaceTrackerConfig,
    debugOptions: StudioDebugOptions,
    onLiveView: (LiveFaceView?) -> Unit,
    onError: () -> Unit,
) {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val wireframeColor = NiceTheme.colors.measure.toArgb()
    if (debugOptions.renderer == RendererMode.GL) {
        val view = remember { LiveFaceView(context) { deformer.latest } }
        DisposableEffect(view) {
            onLiveView(view)
            onDispose { onLiveView(null) }
        }
        BindCamera(owner, view, tracker, config, onError)
        AndroidView(
            factory = { view },
            modifier = Modifier.fillMaxSize(),
            update = {
                it.showWireframe = debugOptions.wireframe
                it.wireframeColor = wireframeColor
                it.setOrientationOverride(debugOptions.extraRotationDegrees, debugOptions.extraFlip)
            },
        )
    } else {
        val view = remember {
            PreviewView(context).apply {
                scaleType = PreviewView.ScaleType.FILL_CENTER
                implementationMode = PreviewView.ImplementationMode.COMPATIBLE
                keepScreenOn = true
            }
        }
        BindCamera(owner, view.surfaceProvider, tracker, config, onError)
        AndroidView(factory = { view }, modifier = Modifier.fillMaxSize())
    }
}

@Composable
private fun BindCamera(
    owner: LifecycleOwner,
    surfaceProvider: Preview.SurfaceProvider,
    tracker: FaceTracker,
    config: FaceTrackerConfig,
    onError: () -> Unit,
) {
    val context = LocalContext.current
    DisposableEffect(owner, surfaceProvider, config.analysisSize, config.targetCameraFps) {
        val camera = LiveCamera(context, config)
        camera.bind(owner, surfaceProvider, analyzer = tracker, frameListener = tracker) { onError() }
        onDispose { camera.release() }
    }
}

@Composable
private fun PermissionContent(
    permission: CameraPermission,
    onRequestPermission: () -> Unit,
    onOpenSettings: () -> Unit,
) {
    val spacing = NiceTheme.spacing
    CenteredState {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(spacing.l),
        ) {
            NiceEmptyState(
                icon = DsR.drawable.ic_nice_camera,
                title = stringResource(R.string.studio_permission_title),
                body = stringResource(
                    if (permission == CameraPermission.PermanentlyDenied) {
                        R.string.studio_permission_denied_body
                    } else {
                        R.string.studio_permission_body
                    },
                ),
            )
            if (permission == CameraPermission.PermanentlyDenied) {
                NiceButton(stringResource(R.string.studio_permission_settings), onOpenSettings)
            } else {
                NiceButton(stringResource(R.string.studio_permission_allow), onRequestPermission)
            }
        }
    }
}

@Composable
private fun CenteredState(content: @Composable () -> Unit) {
    Box(
        Modifier
            .fillMaxSize()
            .safeDrawingPadding()
            .padding(horizontal = NiceTheme.spacing.screenPadding),
        contentAlignment = Alignment.Center,
    ) { content() }
}

@Composable
private fun BackButton(onBack: () -> Unit, modifier: Modifier = Modifier) {
    val spacing = NiceTheme.spacing
    NiceIconButton(
        icon = DsR.drawable.ic_nice_back,
        contentDescription = stringResource(DsR.string.ds_cd_back),
        onClick = onBack,
        modifier = modifier
            .safeDrawingPadding()
            .padding(spacing.s)
            .clip(NiceTheme.shapes.pill)
            .background(NiceTheme.colors.scrim),
    )
}

@Composable
private fun Hint(text: String, visible: Boolean, modifier: Modifier = Modifier) {
    val motion = NiceTheme.motion
    val spacing = NiceTheme.spacing
    AnimatedVisibility(
        visible = visible,
        enter = fadeIn(motion.standardTween(motion.fadeMillis)),
        exit = fadeOut(motion.standardTween(motion.fadeMillis)),
        modifier = modifier
            .safeDrawingPadding()
            .padding(top = spacing.s + spacing.minTouchTarget + spacing.s),
    ) {
        Text(
            text = text,
            style = NiceTheme.typography.label,
            color = NiceTheme.colors.textPrimary,
            modifier = Modifier
                .clip(NiceTheme.shapes.pill)
                .background(NiceTheme.colors.scrim)
                .padding(horizontal = spacing.m, vertical = spacing.s),
        )
    }
}

/**
 * Debug builds only: camera and detection rates, detection / idle / preparation times, the active
 * delegate, frame size and the camera's frame-rate range. Tapping it opens the engine sheet.
 */
@Composable
private fun DebugPanel(
    stats: () -> EngineStats,
    renderStats: () -> RenderStats,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val spacing = NiceTheme.spacing
    val current = stats()
    val delegate = current.delegate
    val text = if (delegate == null) {
        stringResource(R.string.studio_debug_loading)
    } else {
        val range = current.cameraFpsRange
        stringResource(
            R.string.studio_debug_rates,
            current.cameraFps,
            current.detectionFps,
            delegate.name,
            current.frameWidth,
            current.frameHeight,
        ) + "\n" + stringResource(
            R.string.studio_debug_times,
            current.detectionMillis,
            current.idleMillis,
            current.prepMillis,
            if (range == null) {
                stringResource(R.string.studio_debug_auto)
            } else {
                stringResource(R.string.studio_debug_range, range.first, range.last)
            },
        ) + "\n" + renderLine(renderStats())
    }
    Text(
        text = text.withReadoutDigits(),
        style = NiceTheme.typography.readout,
        color = NiceTheme.colors.measure,
        modifier = modifier
            .safeDrawingPadding()
            .padding(spacing.m)
            .clip(NiceTheme.shapes.small)
            .background(NiceTheme.colors.scrim)
            .clickable(onClick = onClick)
            .padding(horizontal = spacing.s + spacing.xs, vertical = spacing.xs),
    )
}

@Composable
private fun renderLine(stats: RenderStats): String = stringResource(
    R.string.studio_debug_render,
    stats.renderFps,
    stats.meshPoints,
    stats.deformMillis,
    stats.yawDegrees?.let { stringResource(R.string.studio_debug_yaw, it) } ?: stringResource(R.string.studio_debug_none),
)

private fun Context.hasCameraPermission(): Boolean =
    ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

private fun Context.cameraPermission(asked: Boolean): CameraPermission = when {
    hasCameraPermission() -> CameraPermission.Granted
    !asked -> CameraPermission.NotRequested
    findActivity()?.shouldShowRequestPermissionRationale(Manifest.permission.CAMERA) == true -> CameraPermission.Denied
    else -> CameraPermission.PermanentlyDenied
}

private fun Context.openAppSettings() {
    startActivity(
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
    )
}

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

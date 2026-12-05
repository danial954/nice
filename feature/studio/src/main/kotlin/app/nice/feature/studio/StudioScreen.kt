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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.hilt.navigation.compose.hiltViewModel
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
import app.nice.core.designsystem.R as DsR

/** Camera permission as the studio sees it. */
internal enum class CameraPermission { Granted, NotRequested, Denied, PermanentlyDenied }

/**
 * Live studio. Phase 2: front camera with the dense landmark field, the procedure region
 * highlighted, a gentle hint when no face is visible and a debug overlay (fps, detection time,
 * delegate) that opens the debug engine sheet. The camera screen is immersive, always dark and
 * keeps the screen on.
 */
@Composable
internal fun StudioRoute(
    onBack: () -> Unit,
    highlight: Set<Int>,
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
    // Recompose only when a face appears or disappears, not on every frame.
    val hasFace by remember { derivedStateOf { frame.value != null } }

    StudioScreen(
        permission = permission,
        cameraError = cameraError,
        hasFace = hasFace,
        frame = { frame.value },
        stats = { stats.value },
        highlight = highlight,
        showDebugOverlay = showDebugOverlay,
        engineConfig = engineConfig,
        onEngineConfigChange = viewModel::onEngineConfigChange,
        onBack = onBack,
        onRequestPermission = { launcher.launch(Manifest.permission.CAMERA) },
        onOpenSettings = { context.openAppSettings() },
        cameraContent = {
            CameraPreview(
                tracker = viewModel.tracker,
                config = engineConfig,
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
    frame: () -> FaceFrame?,
    stats: () -> EngineStats,
    highlight: Set<Int>,
    showDebugOverlay: Boolean,
    engineConfig: FaceTrackerConfig,
    onEngineConfigChange: (FaceTrackerConfig) -> Unit,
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
                    LandmarkOverlay(frame, highlight, Modifier.fillMaxSize())
                    FaceHint(visible = !hasFace, Modifier.align(Alignment.TopCenter))
                    if (showDebugOverlay) {
                        DebugPanel(stats, onClick = { showEngineSheet = true }, Modifier.align(Alignment.BottomStart))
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
                EngineDebugOptions(engineConfig, onEngineConfigChange)
            }
        }
    }
}

/**
 * The live camera feed. The screen stays on while it is visible; the camera is re-bound when a
 * camera setting (analysis size, frame-rate target) changes.
 */
@Composable
private fun CameraPreview(
    tracker: FaceTracker,
    config: FaceTrackerConfig,
    onError: () -> Unit,
) {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val previewView = remember {
        PreviewView(context).apply {
            scaleType = PreviewView.ScaleType.FILL_CENTER
            implementationMode = PreviewView.ImplementationMode.COMPATIBLE
            keepScreenOn = true
        }
    }
    DisposableEffect(owner, previewView, config.analysisSize, config.targetCameraFps) {
        val camera = LiveCamera(context, config)
        camera.bind(owner, previewView, analyzer = tracker, frameListener = tracker) { onError() }
        onDispose { camera.release() }
    }
    AndroidView(factory = { previewView }, modifier = Modifier.fillMaxSize())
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
private fun FaceHint(visible: Boolean, modifier: Modifier = Modifier) {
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
            text = stringResource(R.string.studio_hint_face),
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
private fun DebugPanel(stats: () -> EngineStats, onClick: () -> Unit, modifier: Modifier = Modifier) {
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
        )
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

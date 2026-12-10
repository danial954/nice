package app.nice.feature.capture

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.integerResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.nice.core.designsystem.component.ImmersiveMode
import app.nice.core.designsystem.component.NiceButton
import app.nice.core.designsystem.component.NiceEmptyState
import app.nice.core.designsystem.component.NiceIconButton
import app.nice.core.designsystem.component.rememberNiceHaptics
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.face.capture.CaptureMode
import app.nice.face.capture.CaptureView
import app.nice.face.engine.CaptureCamera
import app.nice.face.engine.FaceTracker
import app.nice.face.engine.StillAnalyzer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import app.nice.core.designsystem.R as DsR

/** Guided capture: intro → camera sweep → review, in one destination. */
@Composable
internal fun CaptureRoute(
    onBack: () -> Unit,
    onFinished: () -> Unit,
    showDebugOverlay: Boolean,
    viewModel: CaptureViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var pendingMode by remember { mutableStateOf<CaptureMode?>(null) }
    var pendingRetake by remember { mutableStateOf<CaptureView?>(null) }
    var permission by remember { mutableStateOf(context.cameraPermission(asked = false)) }
    val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        permission = context.cameraPermission(asked = true)
    }
    LifecycleResumeEffect(Unit) {
        if (context.hasCameraPermission()) permission = CameraPermission.Granted
        onPauseOrDispose {}
    }
    // Start the requested sweep once the permission is there.
    LaunchedEffect(permission, pendingMode, pendingRetake) {
        if (permission != CameraPermission.Granted) return@LaunchedEffect
        pendingMode?.let { viewModel.onStartSweep(it) }
        pendingRetake?.let { viewModel.onRetake(it) }
        pendingMode = null
        pendingRetake = null
    }
    val askingPermission = (pendingMode != null || pendingRetake != null) && permission != CameraPermission.Granted
    fun withCamera(mode: CaptureMode? = null, retake: CaptureView? = null) {
        pendingMode = mode
        pendingRetake = retake
        if (!context.hasCameraPermission() && permission == CameraPermission.NotRequested) {
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    var galleryView by remember { mutableStateOf<CaptureView?>(null) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
        val view = galleryView
        if (uri != null && view != null) viewModel.onGalleryPicked(view, uri)
        galleryView = null
    }
    fun pickFor(view: CaptureView) {
        galleryView = view
        picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
    }

    when {
        askingPermission -> {
            BackHandler { pendingMode = null; pendingRetake = null }
            PermissionContent(
                permission = permission,
                onRequest = { permissionLauncher.launch(Manifest.permission.CAMERA) },
                onOpenSettings = { context.openAppSettings() },
                onBack = { pendingMode = null; pendingRetake = null },
            )
        }
        state.stage == CaptureStage.INTRO -> CaptureIntroScreen(
            onBack = onBack,
            onMode = { withCamera(mode = it) },
            onGallery = viewModel::onStartGallery,
        )
        state.stage == CaptureStage.CAMERA -> {
            BackHandler(onBack = viewModel::onCloseCamera)
            CameraStage(state, viewModel, showDebugOverlay)
        }
        else -> {
            BackHandler(onBack = viewModel::onBackToIntro)
            val thumbLongSide = integerResource(R.integer.capture_thumb_long_side)
            CaptureReviewScreen(
                state = state,
                thumbnail = { shot -> rememberThumbnail(shot, thumbLongSide) },
                onBack = viewModel::onBackToIntro,
                onRetake = { withCamera(retake = it) },
                onGallery = ::pickFor,
                onDismissMismatch = viewModel::onDismissMismatch,
                onContinue = {
                    viewModel.onContinue()
                    onFinished()
                },
                onRestart = viewModel::onRestart,
            )
        }
    }
}

@Composable
private fun CameraStage(state: CaptureUiState, viewModel: CaptureViewModel, showDebugOverlay: Boolean) {
    val context = LocalContext.current
    val haptics = rememberNiceHaptics()
    val toneVolume = integerResource(R.integer.capture_tone_volume)
    val sound = remember { CaptureSound(context, toneVolume) }
    var flashes by remember { mutableIntStateOf(0) }
    val latestState by rememberUpdatedState(state)
    DisposableEffect(Unit) {
        val activity = context.findActivity()
        val previous = activity?.requestedOrientation
        activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        onDispose {
            if (activity != null && previous != null) activity.requestedOrientation = previous
            sound.close()
        }
    }
    LaunchedEffect(Unit) {
        viewModel.cues.collect { cue ->
            when (cue) {
                is CaptureCue.Step -> sound.say(context.getString(cue.instruction))
                CaptureCue.InWindow -> {
                    haptics.tick()
                    if (latestState.mode == CaptureMode.HELPER) sound.inWindow()
                }
                CaptureCue.Shutter -> {
                    flashes++
                    haptics.confirm()
                }
                CaptureCue.Accepted -> sound.accepted()
                CaptureCue.Done -> sound.say(context.getString(R.string.capture_do_done))
            }
        }
    }
    NiceTheme(darkTheme = true) {
        ImmersiveMode()
        if (state.cameraError) {
            CenteredState {
                NiceEmptyState(
                    icon = DsR.drawable.ic_nice_camera,
                    title = stringResource(R.string.capture_camera_error_title),
                    body = stringResource(R.string.capture_camera_error_body),
                )
            }
            return@NiceTheme
        }
        CaptureCameraScreen(
            mode = state.mode ?: CaptureMode.HELPER,
            views = state.sweepViews,
            status = state.sweep,
            retry = state.retry,
            readout = state.readout,
            showDebugOverlay = showDebugOverlay,
            flashes = flashes,
            onClose = viewModel::onCloseCamera,
            onManualShot = viewModel::onManualShot,
            cameraContent = {
                val camera = viewModel.camera
                val tracker = viewModel.tracker
                if (camera != null && tracker != null) CameraPreview(camera, tracker, viewModel::onCameraError)
            },
        )
    }
}

@Composable
private fun CameraPreview(camera: CaptureCamera, tracker: FaceTracker, onError: () -> Unit) {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val view = remember {
        PreviewView(context).apply {
            scaleType = PreviewView.ScaleType.FILL_CENTER
            implementationMode = PreviewView.ImplementationMode.COMPATIBLE
            keepScreenOn = true
        }
    }
    DisposableEffect(camera, owner) {
        camera.bind(owner, view.surfaceProvider, analyzer = tracker, frameListener = tracker) { onError() }
        onDispose { camera.release() }
    }
    AndroidView(factory = { view }, modifier = Modifier.fillMaxSize())
}

/** The still decoded upright and small, off the main thread; null while loading. */
@Composable
private fun rememberThumbnail(shot: ShotUi, longSide: Int): ImageBitmap? {
    val file = shot.file ?: return null
    val image by produceState<ImageBitmap?>(null, file) {
        value = withContext(Dispatchers.IO) { StillAnalyzer.decodeUpright(file, longSide)?.asImageBitmap() }
    }
    return image
}

@Composable
private fun PermissionContent(
    permission: CameraPermission,
    onRequest: () -> Unit,
    onOpenSettings: () -> Unit,
    onBack: () -> Unit,
) {
    val spacing = NiceTheme.spacing
    Box(Modifier.fillMaxSize().background(NiceTheme.colors.background)) {
        CenteredState {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(spacing.l)) {
                val denied = permission == CameraPermission.PermanentlyDenied
                NiceEmptyState(
                    icon = DsR.drawable.ic_nice_camera,
                    title = stringResource(R.string.capture_permission_title),
                    body = stringResource(if (denied) R.string.capture_permission_denied_body else R.string.capture_permission_body),
                )
                if (denied) {
                    NiceButton(stringResource(R.string.capture_permission_settings), onOpenSettings)
                } else {
                    NiceButton(stringResource(R.string.capture_permission_allow), onRequest)
                }
            }
        }
        NiceIconButton(
            icon = DsR.drawable.ic_nice_back,
            contentDescription = stringResource(DsR.string.ds_cd_back),
            onClick = onBack,
            modifier = Modifier.safeDrawingPadding().padding(spacing.s),
        )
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

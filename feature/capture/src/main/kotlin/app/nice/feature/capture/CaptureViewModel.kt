package app.nice.feature.capture

import android.content.Context
import android.net.Uri
import android.os.SystemClock
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.nice.core.data.capture.CaptureSetRecord
import app.nice.core.data.capture.CaptureStore
import app.nice.core.data.capture.ShotRecord
import app.nice.core.data.capture.ShotSource
import app.nice.face.capture.CaptureMode
import app.nice.face.capture.CaptureSpec
import app.nice.face.capture.CaptureView
import app.nice.face.capture.DistanceEstimator
import app.nice.face.capture.Expression
import app.nice.face.capture.FaceMeasurer
import app.nice.face.capture.FaceObservation
import app.nice.face.capture.FrameSample
import app.nice.face.capture.Lens
import app.nice.face.capture.NormBox
import app.nice.face.capture.StillResult
import app.nice.face.capture.SweepController
import app.nice.face.capture.SweepPhase
import app.nice.face.capture.SweepStatus
import app.nice.face.capture.ViewClassifier
import app.nice.face.engine.CaptureCamera
import app.nice.face.engine.FaceFrame
import app.nice.face.engine.FaceTracker
import app.nice.face.engine.FaceTrackerConfig
import app.nice.face.engine.StillAnalysis
import app.nice.face.engine.StillAnalyzer
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import java.io.File
import javax.inject.Inject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * Guided capture (phase B). Owns the face tracker, the capture camera and the
 * [SweepController] while the camera stage is open; takes and verifies the stills; keeps the
 * set in [CaptureStore] (app-private storage).
 */
@HiltViewModel
internal class CaptureViewModel @Inject constructor(
    @ApplicationContext private val context: Context,
    private val store: CaptureStore,
) : ViewModel() {
    val spec: CaptureSpec = CaptureSpec.default()

    private val _state = MutableStateFlow(CaptureUiState(views = spec.sequence, required = spec.required))
    val state: StateFlow<CaptureUiState> = _state.asStateFlow()

    private val _cues = MutableSharedFlow<CaptureCue>(extraBufferCapacity = CUE_BUFFER)
    val cues: SharedFlow<CaptureCue> = _cues.asSharedFlow()

    private val stillAnalyzer = StillAnalyzer(context)

    /** StillAnalyzer is not thread-safe: camera stills and gallery imports take turns. */
    private val analyzerLock = Mutex()
    private var setId: String? = null
    private var createdAt = 0L

    /** Live parts, only while the camera stage is open. */
    internal var tracker: FaceTracker? = null
        private set
    internal var camera: CaptureCamera? = null
        private set
    private var controller: SweepController? = null
    private var loop: Job? = null
    private var lastBox: NormBox? = null
    private var lastDistance: Float? = null
    private var nextStillId = 0L
    private val pending = HashMap<Long, File>()

    init {
        // Small directory listing + one JSON file: done before the screen can create a new set,
        // so the clean-up can never race with it.
        store.deleteUnfinished()
        store.latest()?.let(::restore)
    }

    /** Reopens the last saved set in the review, so stills survive leaving the screen. */
    private fun restore(record: CaptureSetRecord) {
        val shots = record.shots.mapNotNull { shot ->
            val view = CaptureView.entries.firstOrNull { it.name == shot.view } ?: return@mapNotNull null
            val file = store.file(record.id, shot).takeIf { it.exists() } ?: return@mapNotNull null
            view to ShotUi(view, file, shot)
        }.toMap()
        if (shots.isEmpty()) return
        setId = record.id
        createdAt = record.createdAtMillis
        _state.update {
            it.copy(
                stage = CaptureStage.REVIEW,
                mode = CaptureMode.entries.firstOrNull { m -> m.name == record.mode },
                shots = shots,
            )
        }
    }

    /** Starts a full sweep in [mode]. */
    fun onStartSweep(mode: CaptureMode) = startCamera(mode, spec.sequence)

    /** Retakes one view with the camera (in the set's mode, helper mode for gallery sets). */
    fun onRetake(view: CaptureView) = startCamera(_state.value.mode ?: CaptureMode.HELPER, listOf(view))

    /** Opens the review without a sweep, to fill the views from the gallery. */
    fun onStartGallery() {
        ensureSet()
        _state.update { it.copy(stage = CaptureStage.REVIEW) }
    }

    private fun startCamera(mode: CaptureMode, views: List<CaptureView>) {
        stopCamera()
        ensureSet()
        val settings = spec.camera.getValue(mode)
        val config = FaceTrackerConfig(
            outputTransform = false,
            outputBlendshapes = true,
            mirrorX = settings.lens == Lens.FRONT,
            faceStatsWidth = spec.still.cropSampleWidth,
        )
        val newTracker = FaceTracker(context, config)
        tracker = newTracker
        camera = CaptureCamera(context, settings.lens, settings.zoomRatio, config)
        val sweep = SweepController(spec, mode, views)
        controller = sweep
        lastBox = null
        lastDistance = null
        _state.update {
            it.copy(
                stage = CaptureStage.CAMERA, mode = mode, sweepViews = views, sweep = null, retry = null,
                cameraError = false,
            )
        }
        views.firstOrNull()?.let { _cues.tryEmit(CaptureCue.Step(stepInstruction(it, mode, previousSide = 0))) }
        loop = viewModelScope.launch {
            var lastFrame: FaceFrame? = null
            var previous: SweepStatus? = null
            while (isActive) {
                val frame = newTracker.frames.value
                // New detections drive the sweep; without a face, time alone does (profile hold).
                if (frame == null || frame !== lastFrame) {
                    lastFrame = frame
                    val status = sweep.onFrame(sample(frame))
                    onStatus(previous, status, mode)
                    previous = status
                }
                delay(TICK_MILLIS)
            }
        }
    }

    private fun sample(frame: FaceFrame?): FrameSample {
        val now = SystemClock.uptimeMillis()
        val face = frame?.let { FaceMeasurer.measure(it.points, it.imageWidth, it.imageHeight, it.mirrored) }
        val distance = face?.irisDiameterPx?.let { iris ->
            camera?.focalLengthPx(face.imageWidth, face.imageHeight)?.let { f -> DistanceEstimator.distanceMm(iris, f, spec.irisDiameterMm) }
        }
        if (face != null) {
            // In still coordinates: stills are never mirrored.
            lastBox = if (frame?.mirrored == true) face.box.let { NormBox(1f - it.right, it.top, 1f - it.left, it.bottom) } else face.box
            lastDistance = distance
        }
        _state.update {
            it.copy(readout = LiveReadout(distance, frame?.faceStats?.sharpness, frame?.faceStats?.meanLuma, face?.yaw))
        }
        return FrameSample(now, face, frame?.faceStats, frame?.blendshapes?.let(Expression::from), distance)
    }

    private fun onStatus(previous: SweepStatus?, status: SweepStatus, mode: CaptureMode) {
        _state.update { it.copy(sweep = status) }
        val enteredWindow = status.phase == SweepPhase.HOLDING && status.issues.none { it.blocking } &&
            (previous?.phase == SweepPhase.TURNING || previous?.phase == SweepPhase.SEARCHING)
        if (enteredWindow) _cues.tryEmit(CaptureCue.InWindow)
        val view = status.trigger ?: return
        _cues.tryEmit(CaptureCue.Shutter)
        viewModelScope.launch { shoot(view, status.blindProfile, mode) }
    }

    private suspend fun shoot(view: CaptureView, blind: Boolean, mode: CaptureMode) {
        val sweep = controller ?: return
        val cam = camera ?: return
        val id = setId ?: return
        val file = store.newShotFile(id)
        val saved = cam.takePicture(file)
        if (saved == null || controller !== sweep) {
            sweep.onStillFailed()
            file.delete()
            return
        }
        // A blind profile's head is roughly where the face was last tracked, a little wider.
        val fallback = lastBox?.expanded(if (blind) BLIND_BOX_MARGIN else 0f)
        val analysis = withContext(Dispatchers.Default) {
            analyzerLock.withLock { stillAnalyzer.analyze(saved, spec.still.analysisLongSide, spec.still.cropSampleWidth, fallback) }
        }
        if (controller !== sweep) {
            saved.delete()
            return
        }
        val stillId = ++nextStillId
        pending[stillId] = saved
        val decision = sweep.onStill(StillResult(stillId, analysis?.face, analysis?.stats))
        decision.discard.forEach { pending.remove(it)?.delete() }
        val accepted = decision.accepted
        if (accepted == null) {
            _state.update { it.copy(retry = decision.retry) }
            return
        }
        val acceptedFile = pending.remove(accepted.id) ?: return
        val record = ShotRecord(
            view = view.name,
            file = acceptedFile.name,
            source = ShotSource.CAMERA,
            yaw = accepted.face?.yaw,
            pitch = accepted.face?.pitch,
            roll = accepted.face?.roll,
            distanceMm = lastDistance,
            sharpness = accepted.sharpness,
            poseVerified = accepted.poseVerified,
            lowQuality = accepted.lowQuality,
        )
        replaceShot(ShotUi(view, acceptedFile, record))
        _state.update { it.copy(retry = null) }
        _cues.tryEmit(CaptureCue.Accepted)
        val next = sweep.target
        if (next == null) {
            _cues.tryEmit(CaptureCue.Done)
            persist()
            stopCamera()
            _state.update { it.copy(stage = CaptureStage.REVIEW, sweep = null) }
        } else {
            _cues.tryEmit(CaptureCue.Step(stepInstruction(next, mode, previousSide = view.side)))
        }
    }

    /** The manual shutter (profile views): take the picture now and keep it. */
    fun onManualShot() {
        val status = controller?.shootNow() ?: return
        val mode = _state.value.mode ?: CaptureMode.HELPER
        onStatus(null, status, mode)
    }

    /** The camera could not be opened. */
    fun onCameraError() {
        _state.update { it.copy(cameraError = true) }
    }

    /** Leaves the camera: back to the review if the set has stills, else to the intro. */
    fun onCloseCamera() {
        stopCamera()
        persist()
        _state.update { it.copy(stage = if (it.shots.isEmpty()) CaptureStage.INTRO else CaptureStage.REVIEW, sweep = null) }
    }

    /** A gallery photo picked for [view]: copied into the set, checked, kept with a lower-accuracy label. */
    fun onGalleryPicked(view: CaptureView, uri: Uri) {
        val id = ensureSet()
        _state.update { it.copy(importing = true, importMismatch = null) }
        viewModelScope.launch {
            val file = store.newShotFile(id)
            val analysis: StillAnalysis? = withContext(Dispatchers.IO) {
                val copied = runCatching {
                    context.contentResolver.openInputStream(uri)?.use { input -> file.outputStream().use { input.copyTo(it) } }
                }.getOrNull() != null
                if (copied) analyzerLock.withLock { stillAnalyzer.analyze(file, spec.still.analysisLongSide, spec.still.cropSampleWidth) } else null
            }
            if (analysis == null) {
                file.delete()
                _state.update { it.copy(importing = false) }
                return@launch
            }
            val face: FaceObservation? = analysis.face
            val matches = ViewClassifier.matches(spec, view, face)
            val record = ShotRecord(
                view = view.name,
                file = file.name,
                source = ShotSource.GALLERY,
                yaw = face?.yaw,
                pitch = face?.pitch,
                roll = face?.roll,
                sharpness = analysis.stats?.sharpness,
                poseVerified = face != null && matches,
            )
            replaceShot(ShotUi(view, file, record))
            _state.update {
                it.copy(
                    importing = false,
                    importMismatch = if (matches) null else view,
                )
            }
            persist()
        }
    }

    fun onDismissMismatch() {
        _state.update { it.copy(importMismatch = null) }
    }

    /** Keeps the set; the photo studio opens it next. */
    fun onContinue() {
        persist()
    }

    /** Discards this set and starts over. */
    fun onRestart() {
        stopCamera()
        setId?.let { id -> viewModelScope.launch(Dispatchers.IO) { store.delete(id) } }
        setId = null
        _state.value = CaptureUiState(views = spec.sequence, required = spec.required)
    }

    /** Back from the review returns to the intro without losing the set. */
    fun onBackToIntro() {
        _state.update { it.copy(stage = CaptureStage.INTRO) }
    }

    /** Puts [shot] into the set; the still it replaces is deleted. */
    private fun replaceShot(shot: ShotUi) {
        val old = _state.value.shots[shot.view]?.file
        _state.update { it.copy(shots = it.shots + (shot.view to shot)) }
        if (old != null && old != shot.file) old.delete()
    }

    private fun ensureSet(): String = setId ?: store.newSet().also {
        setId = it
        createdAt = System.currentTimeMillis()
    }

    private fun persist() {
        val id = setId ?: return
        val s = _state.value
        if (s.shots.isEmpty()) return
        val record = CaptureSetRecord(
            id = id,
            createdAtMillis = createdAt,
            mode = s.mode?.name ?: GALLERY_MODE,
            shots = s.shots.values.map { it.record },
        )
        // Synchronous (one small JSON file): a launched save could be cancelled when the screen
        // closes right after "continue". No pruning: a gallery import may be writing a still.
        runCatching { store.save(record, prune = false) }
    }

    private fun stopCamera() {
        loop?.cancel()
        loop = null
        controller = null
        tracker?.close()
        tracker = null
        // The camera itself is unbound by the screen that bound it (main thread).
        camera = null
        pending.values.forEach { it.delete() }
        pending.clear()
    }

    override fun onCleared() {
        stopCamera()
        // Never close the detector under a running analysis (native crash); leak it instead.
        if (analyzerLock.tryLock()) {
            stillAnalyzer.close()
            analyzerLock.unlock()
        }
    }

    private companion object {
        const val TICK_MILLIS = 33L
        const val CUE_BUFFER = 8
        const val BLIND_BOX_MARGIN = 0.15f
        const val GALLERY_MODE = "GALLERY"
    }
}

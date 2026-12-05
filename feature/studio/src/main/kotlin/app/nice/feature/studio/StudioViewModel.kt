package app.nice.feature.studio

import android.content.Context
import androidx.lifecycle.ViewModel
import app.nice.face.engine.EngineStats
import app.nice.face.engine.FaceFrame
import app.nice.face.engine.FaceTracker
import app.nice.face.engine.FaceTrackerConfig
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** Owns the face tracker for the lifetime of the studio screen. */
@HiltViewModel
class StudioViewModel @Inject constructor(
    @ApplicationContext context: Context,
) : ViewModel() {
    private val _engineConfig = MutableStateFlow(FaceTrackerConfig())

    /** Tracker and camera settings; changed only from the debug engine sheet. */
    val engineConfig: StateFlow<FaceTrackerConfig> = _engineConfig.asStateFlow()

    internal val tracker = FaceTracker(context, _engineConfig.value)

    val frames: StateFlow<FaceFrame?> = tracker.frames
    val stats: StateFlow<EngineStats> = tracker.stats

    private val _cameraError = MutableStateFlow(false)
    val cameraError: StateFlow<Boolean> = _cameraError.asStateFlow()

    fun onCameraError() {
        _cameraError.value = true
    }

    fun onEngineConfigChange(config: FaceTrackerConfig) {
        _engineConfig.value = config
        tracker.reconfigure(config)
    }

    override fun onCleared() {
        tracker.close()
    }
}

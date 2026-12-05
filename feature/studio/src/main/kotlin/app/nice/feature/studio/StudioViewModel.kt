package app.nice.feature.studio

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.nice.face.engine.EngineStats
import app.nice.face.engine.FaceFrame
import app.nice.face.engine.FaceTracker
import app.nice.face.engine.FaceTrackerConfig
import app.nice.face.engine.deform.LiveDeformer
import app.nice.procedures.api.ParameterValues
import app.nice.procedures.api.PresetLevel
import app.nice.procedures.api.Procedure
import app.nice.procedures.api.ProcedureRegistry
import app.nice.procedures.api.ProcedureSelection
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * Owns the face tracker and the live deformation for the lifetime of the studio screen.
 *
 * Phase 3: the studio edits the first registered procedure (the MVP has only rhinoplasty) and
 * starts at its "moderate" preset so the change is visible at once.
 */
@HiltViewModel
class StudioViewModel @Inject constructor(
    @ApplicationContext context: Context,
    registry: ProcedureRegistry,
) : ViewModel() {
    private val _engineConfig = MutableStateFlow(FaceTrackerConfig())

    /** Tracker and camera settings; changed only from the debug engine sheet. */
    val engineConfig: StateFlow<FaceTrackerConfig> = _engineConfig.asStateFlow()

    internal val tracker = FaceTracker(context, _engineConfig.value)

    val frames: StateFlow<FaceFrame?> = tracker.frames
    val stats: StateFlow<EngineStats> = tracker.stats

    /** The procedure being edited. */
    val procedure: Procedure = registry.all.first()

    internal val deformer = LiveDeformer(registry.all, tracker.frames, viewModelScope)

    private val _values = MutableStateFlow(
        procedure.presets[PresetLevel.MODERATE] ?: ParameterValues.EMPTY.clampedTo(procedure.parameters),
    )

    /** Current parameter values of [procedure]. */
    val values: StateFlow<ParameterValues> = _values.asStateFlow()

    private val _debugOptions = MutableStateFlow(StudioDebugOptions())
    internal val debugOptions: StateFlow<StudioDebugOptions> = _debugOptions.asStateFlow()

    private val _cameraError = MutableStateFlow(false)
    val cameraError: StateFlow<Boolean> = _cameraError.asStateFlow()

    init {
        viewModelScope.launch {
            _values.collect { deformer.setSelections(listOf(ProcedureSelection(procedure.id, it))) }
        }
    }

    fun onValueChange(parameterId: String, value: Float) {
        val spec = procedure.parameters.firstOrNull { it.id == parameterId } ?: return
        _values.update { it.with(parameterId, spec.clamp(value)) }
    }

    /** Every parameter back to its default (no change). */
    fun onReset() {
        _values.value = ParameterValues.EMPTY.clampedTo(procedure.parameters)
    }

    fun onCameraError() {
        _cameraError.value = true
    }

    fun onEngineConfigChange(config: FaceTrackerConfig) {
        _engineConfig.value = config
        tracker.reconfigure(config)
    }

    internal fun onDebugOptionsChange(options: StudioDebugOptions) {
        _debugOptions.value = options
    }

    override fun onCleared() {
        tracker.close()
    }
}

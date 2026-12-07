package app.nice.feature.studio

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.nice.core.data.capture.CaptureStore
import app.nice.face.capture.CaptureView
import app.nice.face.engine.still.StillGeometry
import app.nice.face.engine.still.StillWarpBuilder
import app.nice.face.engine.still.StudioAnalyzer
import app.nice.face.engine.still.StudioPhoto
import app.nice.face.engine.still.StudioViewKind
import app.nice.face.geometry.Vec2
import app.nice.procedures.api.ParameterValues
import app.nice.procedures.api.Procedure
import app.nice.procedures.api.ProcedureRegistry
import app.nice.procedures.api.ProcedureSelection
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import javax.inject.Inject
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * The photo studio (phase C1): opens the latest capture set, analyses each view's still once
 * (full-resolution landmarks; profile points from the person outline) and shows the warp of the
 * current style / intensity / fine-tune values. Geometry only — the realism layer (phase D)
 * comes later behind `RealismEngine`.
 */
@HiltViewModel
internal class StudioViewModel @Inject constructor(
    @ApplicationContext context: Context,
    private val store: CaptureStore,
    registry: ProcedureRegistry,
) : ViewModel() {
    /** The MVP edits one procedure (rhinoplasty). */
    val procedure: Procedure = registry.all.first()

    private val analyzer = StudioAnalyzer(context)
    private val builder = StillWarpBuilder(registry.all)

    /** Analyzer and builder are not thread-safe: one job at a time. */
    private val work = Mutex()
    private val files = HashMap<StudioViewKind, File>()
    private val photos = ConcurrentHashMap<StudioViewKind, StudioPhoto>()
    private val unreadable = ConcurrentHashMap.newKeySet<StudioViewKind>()
    private var job: Job? = null

    private val _state = MutableStateFlow(StudioUiState(values = valuesFor(NoseStyle.NATURAL, 1f)))
    val state: StateFlow<StudioUiState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            val set = withContext(Dispatchers.IO) { store.latest() }
            if (set != null) {
                for (kind in StudioViewKind.entries) {
                    val shot = SHOTS.getValue(kind).firstNotNullOfOrNull { set.shot(it.name) } ?: continue
                    files[kind] = store.file(set.id, shot)
                }
            }
            val views = StudioViewKind.entries.filter { it in files }
            _state.update { it.copy(loading = false, views = views) }
            // Rhinoplasty is mostly a profile story: start there when the set has one.
            (views.firstOrNull { it == StudioViewKind.PROFILE } ?: views.firstOrNull())?.let(::onSelectView)
        }
    }

    fun onSelectView(kind: StudioViewKind) {
        if (kind !in files) return
        _state.update { it.copy(selected = kind) }
        refresh()
    }

    fun onStyle(style: NoseStyle) {
        _state.update { it.copy(style = style, custom = false, values = valuesFor(style, it.intensity)) }
        refresh()
    }

    fun onIntensity(intensity: Float) {
        val i = intensity.coerceIn(0f, 1f)
        _state.update { it.copy(intensity = i, custom = false, values = valuesFor(it.style, i)) }
        refresh()
    }

    fun onParameter(id: String, value: Float) {
        val spec = procedure.parameters.firstOrNull { it.id == id } ?: return
        _state.update { it.copy(custom = true, values = it.values.with(id, spec.clamp(value))) }
        refresh()
    }

    /** Fine-tune back to the chosen style and intensity. */
    fun onResetFineTune() = onIntensity(_state.value.intensity)

    fun onToggleFineTune() {
        _state.update { it.copy(fineTuneOpen = !it.fineTuneOpen) }
    }

    /** Analyses the selected still if needed, then builds its warp for the current values. */
    private fun refresh() {
        val kind = _state.value.selected ?: return
        val file = files[kind] ?: return
        val values = _state.value.values
        job?.cancel()
        job = viewModelScope.launch {
            if (photos[kind] == null && kind !in unreadable) _state.update { it.copy(photo = PhotoUi.Analysing) }
            val result = withContext(Dispatchers.Default) {
                work.withLock {
                    // Cached inside the lock: a cancelled job still keeps its finished analysis.
                    val photo = photos[kind] ?: if (kind in unreadable) {
                        null
                    } else {
                        analyzer.analyze(file, kind, LONG_SIDE, MAX_PROFILE_CROP).also { p ->
                            if (p != null) photos[kind] = p else unreadable += kind
                        }
                    }
                    photo?.let { p ->
                        p to if (p.geometry.editable) builder.build(p.geometry, listOf(ProcedureSelection(procedure.id, values))) else null
                    }
                }
            }
            val ui = when {
                result == null -> PhotoUi.Failed(null, PhotoProblem.UNREADABLE)
                !result.first.geometry.editable -> PhotoUi.Failed(
                    result.first.bitmap,
                    if (kind == StudioViewKind.PROFILE) PhotoProblem.NO_PROFILE else PhotoProblem.NO_FACE,
                )
                else -> PhotoUi.Ready(
                    bitmap = result.first.bitmap,
                    mesh = result.second?.takeIf { it.deformed },
                    points = debugPoints(result.first.geometry),
                    analysisMillis = result.first.analysisMillis,
                    focus = result.first.geometry.focusBox(),
                )
            }
            _state.update { if (it.selected == kind) it.copy(photo = ui) else it }
        }
    }

    private fun valuesFor(style: NoseStyle, intensity: Float): ParameterValues {
        val preset = procedure.presets[style.preset] ?: ParameterValues.EMPTY
        return ParameterValues(
            procedure.parameters.associate { spec ->
                val target = preset[spec.id] ?: spec.default
                spec.id to spec.clamp(spec.default + (target - spec.default) * intensity)
            },
        )
    }

    override fun onCleared() {
        job?.cancel()
        // A running analysis holds the lock; close the models after it.
        CLEANUP_SCOPE.launch { work.withLock { analyzer.close() } }
    }

    private companion object {
        /** Long side the stills are analysed and shown at. */
        const val LONG_SIDE = 2048

        /** Head crops above this size are analysed scaled down. */
        const val MAX_PROFILE_CROP = 1280

        /** Capture stills per studio view, in order of preference. */
        val SHOTS = mapOf(
            StudioViewKind.FRONT to listOf(CaptureView.FRONT),
            StudioViewKind.OBLIQUE to listOf(CaptureView.OBLIQUE_RIGHT, CaptureView.OBLIQUE_LEFT),
            StudioViewKind.PROFILE to listOf(CaptureView.PROFILE_RIGHT, CaptureView.PROFILE_LEFT),
        )

        val CLEANUP_SCOPE = CoroutineScope(SupervisorJob() + Dispatchers.Default)

        fun debugPoints(g: StillGeometry): List<Vec2> =
            g.profile?.points?.values?.toList()
                ?: g.landmarks?.let { lm -> List(lm.size / 3) { Vec2(lm[it * 3], lm[it * 3 + 1]) } }
                ?: emptyList()
    }
}

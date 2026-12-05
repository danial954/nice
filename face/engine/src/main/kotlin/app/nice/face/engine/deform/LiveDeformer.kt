package app.nice.face.engine.deform

import app.nice.face.engine.FaceFrame
import app.nice.procedures.api.Procedure
import app.nice.procedures.api.ProcedureSelection
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.launch

/**
 * Keeps [latest] — the mesh the renderer draws — up to date: recomputed on a background thread
 * for every new face frame and every parameter change, never on the render thread.
 */
class LiveDeformer(
    procedures: Collection<Procedure>,
    frames: StateFlow<FaceFrame?>,
    scope: CoroutineScope,
    config: DeformationConfig = DeformationConfig(),
) {
    private val engine = DeformationEngine(procedures, config)
    private val _selections = MutableStateFlow<List<ProcedureSelection>>(emptyList())
    private val _turnedAway = MutableStateFlow(false)

    /** The procedures and values applied now. */
    val selections: StateFlow<List<ProcedureSelection>> = _selections.asStateFlow()

    /** True while the head is turned so far that the edit is faded (show a hint). */
    val turnedAway: StateFlow<Boolean> = _turnedAway.asStateFlow()

    /** The newest mesh, or null without a face. Read from any thread. */
    @Volatile var latest: MeshFrame? = null
        private set

    /** Time of the last deformation (debug read-out). */
    @Volatile var lastMillis: Float = 0f
        private set

    /** Mesh points (landmarks + subdivision), for the debug read-out. */
    val pointCount: Int get() = engine.topology.pointCount

    init {
        scope.launch(Dispatchers.Default) {
            combine(frames, _selections) { frame, selections -> frame to selections }
                .conflate()
                .collectLatest { (frame, selections) ->
                    val start = System.nanoTime()
                    val mesh = frame?.let { engine.deform(it, selections) }
                    lastMillis = (System.nanoTime() - start) / NANOS_PER_MILLI
                    latest = mesh
                    _turnedAway.value = mesh != null && mesh.effect < 1f
                }
        }
    }

    fun setSelections(selections: List<ProcedureSelection>) {
        _selections.value = selections
    }

    private companion object {
        const val NANOS_PER_MILLI = 1_000_000f
    }
}

package app.nice.feature.studio

import android.content.Context
import android.graphics.Bitmap
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import android.util.Log
import app.nice.core.data.ai.ImageEditError
import app.nice.core.data.ai.ImageEditResult
import app.nice.core.data.ai.ImageEditor
import app.nice.core.data.capture.CaptureStore
import app.nice.core.data.prefs.UserPreferencesRepository
import app.nice.face.engine.still.LibraryEdit
import app.nice.face.engine.still.NoseLibraryEditor
import app.nice.face.capture.CaptureView
import app.nice.face.engine.still.StillGeometry
import app.nice.face.engine.still.StillTemplateEditor
import app.nice.face.engine.still.StillWarpBuilder
import app.nice.face.engine.still.StudioAnalyzer
import app.nice.face.engine.still.StudioPhoto
import app.nice.face.engine.still.StudioViewKind
import app.nice.face.geometry.Vec2
import app.nice.face.geometry.template.NoseRelight
import app.nice.face.geometry.template.NoseTemplate
import app.nice.face.geometry.warp.WarpMesh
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
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * The photo studio (phases C1–C2): opens the latest capture set, analyses each view's still once
 * (full-resolution landmarks; profile points and outline from the person mask), fits the nose
 * template to it once, and shows the nose re-drawn for the current style / intensity / fine-tune
 * values (template shape + re-shading, [StillTemplateEditor]). If the template cannot be fitted,
 * the grid warp of phase C1 is shown instead.
 *
 * Front and profile use the 3D nose library ([NoseLibraryEditor]): an instant on-device preview,
 * and on request — after consent, with the user's own API key — a photorealistic version from the
 * hosted image model.
 */
@HiltViewModel
internal class StudioViewModel @Inject constructor(
    @ApplicationContext context: Context,
    private val store: CaptureStore,
    registry: ProcedureRegistry,
    private val preferences: UserPreferencesRepository,
    private val imageEditor: ImageEditor,
) : ViewModel() {
    /** The MVP edits one procedure (rhinoplasty). */
    val procedure: Procedure = registry.all.first()

    private val analyzer = StudioAnalyzer(context)
    private val builder = StillWarpBuilder(registry.all)
    private val assets = context.applicationContext.assets
    private val procedures = registry.all

    /** Loaded on first use (background thread). */
    private var editor: StillTemplateEditor? = null

    /** Analyzer and builder are not thread-safe: one job at a time. */
    private val work = Mutex()
    private val files = HashMap<StudioViewKind, File>()
    private val photos = ConcurrentHashMap<StudioViewKind, StudioPhoto>()
    private val unreadable = ConcurrentHashMap.newKeySet<StudioViewKind>()

    /** Fitted templates per view (null value: the fit failed, the grid warp is used). */
    private val relights = HashMap<StudioViewKind, Fitted>()

    /** The last edit per view, so the same values are not computed twice. */
    private val lastEdit = HashMap<StudioViewKind, Pair<ParameterValues, Edited>>()
    private var job: Job? = null
    private val library = NoseLibraryEditor(context)

    /** Recent library previews (call holding [work]); null: the photo does not allow it. */
    private val libraryEdits = LinkedHashMap<LibraryKey, LibraryEdit?>()

    /** Results of the image model, kept while the studio is open (each one costs money). */
    private val aiResults = ConcurrentHashMap<LibraryKey, Bitmap>()
    private var aiJob: Job? = null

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

    fun onGender(gender: NoseGender) {
        _state.update { it.copy(gender = gender) }
        refresh()
    }

    fun onForm(form: NoseForm) {
        _state.update { it.copy(form = form) }
        refresh()
    }

    /** Switches between the model's result and the quick preview. */
    fun onShowPreview(show: Boolean) {
        _state.update { it.copy(showPreview = show) }
        refresh(keepAi = true)
    }

    /** "Make it real": needs a key, and the user's consent the first time. */
    fun onGenerate() {
        if (aiJob?.isActive == true) return
        viewModelScope.launch {
            when {
                preferences.aiApiKey.first().isEmpty() -> _state.update { it.copy(ai = AiUi.Failed(AiProblem.NO_KEY)) }
                !preferences.aiConsent.first() -> _state.update { it.copy(askConsent = true) }
                else -> generate()
            }
        }
    }

    fun onConsent(accepted: Boolean) {
        _state.update { it.copy(askConsent = false) }
        if (!accepted) return
        viewModelScope.launch {
            preferences.setAiConsent(true)
            generate()
        }
    }

    private fun generate() {
        if (aiJob?.isActive == true) return
        val kind = _state.value.selected ?: return
        val key = LibraryKey(kind, noseId(_state.value.gender, _state.value.form))
        _state.update { it.copy(ai = AiUi.Working) }
        aiJob = viewModelScope.launch {
            val edit = withContext(Dispatchers.Default) {
                work.withLock { photos[kind]?.let { libraryEdit(key, it) } }
            }
            val outcome: AiUi = if (edit == null) {
                AiUi.Failed(AiProblem.SERVER)
            } else {
                val images = withContext(Dispatchers.Default) { library.request(edit) }
                val apiKey = preferences.aiApiKey.first()
                when (val answer = imageEditor.edit(apiKey, images.prompt, images.photo, images.mask, images.normals)) {
                    is ImageEditResult.Success -> {
                        val composed = withContext(Dispatchers.Default) { library.compose(edit, answer.image) }
                        if (composed != null) {
                            aiResults[key] = composed
                            _state.update { it.copy(showPreview = false) }
                            AiUi.Done
                        } else {
                            AiUi.Failed(AiProblem.SERVER)
                        }
                    }
                    is ImageEditResult.Failure -> {
                        Log.w(TAG, "Image service: ${answer.error} ${answer.detail}")
                        AiUi.Failed(answer.error.toProblem())
                    }
                }
            }
            // The user may have switched view or nose meanwhile: then only refresh what is shown.
            val shown = _state.value.let { s -> s.selected?.let { LibraryKey(it, noseId(s.gender, s.form)) } }
            _state.update { it.copy(ai = if (shown == key) outcome else idleAi(shown)) }
            if (shown == key && outcome == AiUi.Done) refresh(keepAi = true)
        }
    }

    private fun idleAi(key: LibraryKey?): AiUi = if (key != null && aiResults.containsKey(key)) AiUi.Done else AiUi.Idle

    /** The library preview of [photo] (call holding [work]). */
    private fun libraryEdit(key: LibraryKey, photo: StudioPhoto): LibraryEdit? {
        if (libraryEdits.containsKey(key)) return libraryEdits[key]
        val edit = runCatching { library.edit(photo, key.nose) }.onFailure { Log.w(TAG, "Library nose failed", it) }.getOrNull()
        libraryEdits[key] = edit
        // Each preview holds a full photo: keep only a few.
        while (libraryEdits.size > KEPT_PREVIEWS) libraryEdits.remove(libraryEdits.keys.first())
        return edit
    }

    fun onToggleFineTune() {
        _state.update { it.copy(fineTuneOpen = !it.fineTuneOpen) }
    }

    /**
     * Analyses the selected still and fits the template if needed, then edits it for the current
     * values. Slider moves cancel waiting jobs; a job that gets the lock takes the latest values.
     */
    private fun refresh(keepAi: Boolean = false) {
        val kind = _state.value.selected ?: return
        val file = files[kind] ?: return
        val key = LibraryKey(kind, noseId(_state.value.gender, _state.value.form))
        if (!keepAi) _state.update { it.copy(ai = if (aiJob?.isActive == true) AiUi.Working else idleAi(key)) }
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
                        val fromLibrary = if (p.geometry.editable && kind != StudioViewKind.OBLIQUE) libraryEdit(key, p) else null
                        Analysed(p, fromLibrary, if (p.geometry.editable && fromLibrary == null) edited(kind, p) else null)
                    }
                }
            }
            val ui = when {
                result == null -> PhotoUi.Failed(null, PhotoProblem.UNREADABLE)
                !result.photo.geometry.editable -> PhotoUi.Failed(
                    result.photo.bitmap,
                    if (kind == StudioViewKind.PROFILE) PhotoProblem.NO_PROFILE else PhotoProblem.NO_FACE,
                )
                else -> PhotoUi.Ready(
                    bitmap = result.photo.bitmap,
                    mesh = result.edited?.mesh?.takeIf { it.deformed },
                    points = debugPoints(result.photo.geometry),
                    analysisMillis = result.photo.analysisMillis,
                    focus = result.photo.geometry.focusBox(),
                    patch = result.library?.let { lib ->
                        val ai = aiResults[key].takeUnless { _state.value.showPreview }
                        PhotoPatch(ai ?: lib.preview, 0, 0)
                    } ?: result.edited?.patch,
                    templateMillis = result.edited?.fitMillis,
                    editMillis = result.edited?.millis ?: 0,
                )
            }
            _state.update {
                if (it.selected != kind) {
                    it
                } else {
                    it.copy(photo = ui, libraryMode = result?.library != null, headTurned = result?.library?.headTurned == true)
                }
            }
        }
    }

    /** The edit of [photo] for the latest values (call holding [work]). */
    private fun edited(kind: StudioViewKind, photo: StudioPhoto): Edited {
        val values = _state.value.values
        lastEdit[kind]?.let { (v, e) -> if (v == values) return e }
        val fitted = relights.getOrPut(kind) { fit(photo) }
        val started = System.nanoTime()
        val selections = listOf(ProcedureSelection(procedure.id, values))
        val result = fitted.relight?.let { relight ->
            val ed = editor ?: return@let null
            val patch = ed.edit(relight, photo.geometry, selections) { r ->
                IntArray(r.width * r.height).also { photo.bitmap.getPixels(it, 0, r.width, r.left, r.top, r.width, r.height) }
            }
            Edited(patch = patch?.let { PhotoPatch(Bitmap.createBitmap(it.pixels, it.width, it.height, Bitmap.Config.ARGB_8888), it.left, it.top) })
        } ?: Edited(mesh = builder.build(photo.geometry, selections))
        val done = result.copy(
            millis = (System.nanoTime() - started) / NANOS_PER_MILLI,
            fitMillis = fitted.millis.takeIf { fitted.relight != null },
        )
        lastEdit[kind] = values to done
        return done
    }

    /** Fits the nose template to [photo] (once per view). */
    private fun fit(photo: StudioPhoto): Fitted {
        val started = System.nanoTime()
        val ed = editor ?: runCatching {
            val template = assets.open(NoseTemplate.ASSET).use { NoseTemplate.read(it) }
            StillTemplateEditor(template, procedures)
        }.getOrNull()?.also { editor = it }
        val relight = ed?.let {
            val b = photo.bitmap
            val argb = IntArray(b.width * b.height).also { px -> b.getPixels(px, 0, b.width, 0, 0, b.width, b.height) }
            it.prepare(photo.geometry, argb)
        }
        return Fitted(relight, (System.nanoTime() - started) / NANOS_PER_MILLI)
    }

    private data class LibraryKey(val view: StudioViewKind, val nose: String)

    private class Analysed(val photo: StudioPhoto, val library: LibraryEdit?, val edited: Edited?)

    private class Fitted(val relight: NoseRelight?, val millis: Long)

    private data class Edited(
        val patch: PhotoPatch? = null,
        val mesh: WarpMesh? = null,
        val millis: Long = 0,
        /** Fitting the template to the still (once per view); null when it is not used. */
        val fitMillis: Long? = null,
    )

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
        const val TAG = "Studio"
        const val KEPT_PREVIEWS = 2

        fun ImageEditError.toProblem(): AiProblem = when (this) {
            ImageEditError.KEY -> AiProblem.KEY
            ImageEditError.QUOTA -> AiProblem.QUOTA
            ImageEditError.NETWORK -> AiProblem.NETWORK
            ImageEditError.SERVER -> AiProblem.SERVER
        }

        /** Long side the stills are analysed and shown at. */
        const val LONG_SIDE = 2048

        const val NANOS_PER_MILLI = 1_000_000L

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

package app.nice.feature.studio

import android.graphics.Bitmap
import app.nice.face.engine.still.StudioViewKind
import app.nice.face.geometry.Vec2
import app.nice.face.geometry.profile.PixelBox
import app.nice.face.geometry.warp.WarpMesh
import app.nice.procedures.api.ParameterValues
import app.nice.procedures.api.PresetLevel

/**
 * Nose styles (REVISION_V2 D6). Until a consulting surgeon defines style templates, a style is a
 * procedure preset, scaled by the intensity slider.
 */
internal enum class NoseStyle(val preset: PresetLevel) {
    NATURAL(PresetLevel.NATURAL),
    SEMI_FANCY(PresetLevel.MODERATE),
    FANCY(PresetLevel.PRONOUNCED),
}

internal enum class PhotoProblem { NO_FACE, NO_PROFILE, UNREADABLE }

/** Edited pixels drawn over the still at ([left], [top]) in still pixels. */
internal class PhotoPatch(val bitmap: Bitmap, val left: Int, val top: Int)

/** What the photo area shows. */
internal sealed interface PhotoUi {
    data object None : PhotoUi

    /** The still is being analysed (the scan animation runs). */
    data object Analysing : PhotoUi

    /**
     * @property patch the edited nose (template method) for the current values; null when
     *   nothing changes or the template could not be fitted.
     * @property mesh the grid warp, only when the template could not be fitted (fallback).
     * @property points detected points (debug overlay only).
     * @property focus the face region the photo area is filled with.
     * @property templateMillis fitting the template (once per still); null without a template.
     * @property editMillis the last edit.
     */
    data class Ready(
        val bitmap: Bitmap,
        val mesh: WarpMesh?,
        val points: List<Vec2>,
        val analysisMillis: Long,
        /** The face region shown (forehead to chin); null shows the whole still. */
        val focus: PixelBox? = null,
        val patch: PhotoPatch? = null,
        val templateMillis: Long? = null,
        val editMillis: Long = 0,
    ) : PhotoUi

    data class Failed(val bitmap: Bitmap?, val problem: PhotoProblem) : PhotoUi
}

internal data class StudioUiState(
    /** Reading the latest capture set. */
    val loading: Boolean = true,
    /** Views the capture set has a still for, in display order. */
    val views: List<StudioViewKind> = emptyList(),
    val selected: StudioViewKind? = null,
    val photo: PhotoUi = PhotoUi.None,
    val style: NoseStyle = NoseStyle.NATURAL,
    /** 0..1 share of the style's change. */
    val intensity: Float = 1f,
    /** The parameters, from the style and intensity unless fine-tuned ([custom]). */
    val values: ParameterValues = ParameterValues.EMPTY,
    val custom: Boolean = false,
    val fineTuneOpen: Boolean = false,
) {
    val hasSet: Boolean get() = views.isNotEmpty()
}

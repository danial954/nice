package app.nice.face.engine.still

import app.nice.face.geometry.profile.ProfilePoint
import app.nice.face.geometry.template.EditedPatch
import app.nice.face.geometry.template.FrontRelight
import app.nice.face.geometry.template.NoseComposite
import app.nice.face.geometry.template.NoseRelight
import app.nice.face.geometry.template.NoseTemplate
import app.nice.face.geometry.template.PixelWindow
import app.nice.face.geometry.template.ProfileRelight
import app.nice.face.geometry.template.RelightConfig
import app.nice.face.geometry.template.StillRect
import app.nice.procedures.api.Procedure
import app.nice.procedures.api.ProcedureSelection
import app.nice.procedures.api.TemplateDeformable

/**
 * The photo studio's template method (phase C2): the nose template is fitted to a still once
 * ([prepare]: landmarks in front / oblique views, the outline in profile; normal map and light),
 * then every set of values becomes the template's target shape (the procedures'
 * [TemplateDeformable] changes, summed) and an [EditedPatch] — the nose re-drawn with the
 * shading of its new shape ([edit]).
 *
 * Pure Kotlin; not thread-safe (one caller at a time).
 */
class StillTemplateEditor(
    private val template: NoseTemplate,
    procedures: Collection<Procedure>,
    private val config: RelightConfig = RelightConfig(),
) {
    private val deformers = procedures.filter { it is TemplateDeformable }.associate { it.id to it as TemplateDeformable }

    /**
     * Fits the template to [still] with its pixels [argb] (packed ARGB, still size). Null when the
     * still has nothing to fit to or the fit fails (the caller falls back to the grid warp).
     */
    fun prepare(still: StillGeometry, argb: IntArray): NoseRelight? = runCatching {
        when (still.kind) {
            StudioViewKind.PROFILE -> {
                val trace = still.profileTrace ?: return null
                val iN = trace.chainIndex(ProfilePoint.NASION) ?: return null
                val iS = trace.chainIndex(ProfilePoint.SUBNASALE) ?: return null
                ProfileRelight.create(
                    template, argb, still.width, still.height,
                    trace.chainX, trace.chainY, iN, iS, trace.contourX, trace.contourY, trace.landmarks.facing, config,
                )
            }
            else -> {
                val lm = still.landmarks ?: return null
                // MediaPipe's depth points away from the camera; the template's towards it.
                val towards = FloatArray(lm.size) { if (it % 3 == 2) -lm[it] else lm[it] }
                FrontRelight.create(template, argb, still.width, still.height, towards, config)
            }
        }
    }.getOrNull()

    /** The template's target shape for [selections] (template space), or null if nothing changes it. */
    fun targetShape(selections: List<ProcedureSelection>): FloatArray? {
        val base = template.vertices
        var out: FloatArray? = null
        for (s in selections) {
            val d = deformers[s.procedureId] ?: continue
            val moved = d.deformTemplate(template, s.values)
            val acc = out ?: base.copyOf().also { out = it }
            for (i in acc.indices) acc[i] += moved[i] - base[i]
        }
        return out?.takeUnless { it.contentEquals(base) }
    }

    /**
     * The edited patch for [selections] on a prepared still; [pixels] gives the still pixels of
     * a rectangle (packed ARGB, row-major). Null when nothing changes.
     */
    fun edit(
        relight: NoseRelight,
        still: StillGeometry,
        selections: List<ProcedureSelection>,
        pixels: (StillRect) -> IntArray,
    ): EditedPatch? {
        val target = targetShape(selections) ?: return null
        val edit = relight.edit(target) ?: return null
        val rect = NoseComposite.sourceRect(edit, still.width, still.height) ?: return null
        val window = PixelWindow(rect.left, rect.top, rect.width, rect.height, pixels(rect))
        return NoseComposite.apply(window, still.width, still.height, edit)
    }
}

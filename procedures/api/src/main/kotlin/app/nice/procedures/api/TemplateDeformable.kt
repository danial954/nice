package app.nice.procedures.api

import app.nice.face.geometry.template.NoseTemplate

/**
 * Optional contract for procedures that change the nose template (the photo studio's template
 * method, `:face:geometry/template`): [deformTemplate] returns the target position of every
 * template vertex for [values] (template space: x right, y down, z towards the camera, metres;
 * x, y, z per vertex). Vertices the procedure does not touch keep their position exactly.
 */
interface TemplateDeformable {
    fun deformTemplate(template: NoseTemplate, values: ParameterValues): FloatArray
}

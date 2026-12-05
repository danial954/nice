package app.nice.procedures.api

/**
 * The procedure plugin contract.
 *
 * Adding a procedure = one new module implementing this interface (registered into a Hilt
 * `Set<Procedure>` with `@IntoSet`) + one `assets/procedures/<id>.json` config file.
 * The engine, studio and compare screens never reference a concrete procedure.
 */
interface Procedure {
    val id: ProcedureId

    /** Localisation key of the procedure's display name. */
    val nameKey: String
    val category: ProcedureCategory
    val region: FaceRegion
    val parameters: List<ParameterSpec>
    val presets: Map<PresetLevel, ParameterValues>
    val requiredViews: Set<CaptureView>
    val measurements: List<MeasurementSpec>

    /** Computes face-local displacements for [values]. Must stay inside [region]. */
    fun displacements(face: FaceGeometry, values: ParameterValues): Displacements
}

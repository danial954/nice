package app.nice.procedures.api

import javax.inject.Inject

/**
 * Discovers procedures from the Hilt multibinding. Nothing in the app lists procedures by hand.
 */
class ProcedureRegistry @Inject constructor(
    procedures: Set<@JvmSuppressWildcards Procedure>,
) {
    private val byId: Map<ProcedureId, Procedure> = procedures.associateBy { it.id }

    init {
        require(byId.size == procedures.size) { "Duplicate procedure ids registered" }
    }

    /** All registered procedures, in a stable order (by id). */
    val all: List<Procedure> = byId.values.sortedBy { it.id.value }

    operator fun get(id: ProcedureId): Procedure? = byId[id]

    /** Sums the displacements of every active selection; unknown ids are ignored. */
    fun displacements(face: FaceGeometry, selections: List<ProcedureSelection>): Displacements =
        Displacements.sum(
            selections.mapNotNull { selection ->
                byId[selection.procedureId]?.displacements(face, selection.values)
            },
        )
}

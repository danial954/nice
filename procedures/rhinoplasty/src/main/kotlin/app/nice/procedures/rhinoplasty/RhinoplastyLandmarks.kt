package app.nice.procedures.rhinoplasty

/**
 * Nose landmark indices in the MediaPipe Face Landmarker mesh (478 points; 468 face + 10 iris).
 * "Left"/"right" are the subject's own sides. Indices follow the FACEMESH_NOSE contour.
 */
object RhinoplastyLandmarks {
    /** Radix / nasion: the root of the nose between the eyes. */
    val RADIX = setOf(168, 6)

    /** Dorsum: the bridge, where a dorsal hump sits. */
    val DORSUM = setOf(197, 195, 5)

    /** Tip: supra-tip, pronasale (most projected point) and infra-tip lobule. */
    val TIP = setOf(4, 1, 19)

    /** Columella down to subnasale (where the nose meets the upper lip). */
    val COLUMELLA = setOf(94, 2)

    /** Left ala (nostril wing) contour. */
    val ALA_LEFT = setOf(98, 97, 64, 48, 115, 220, 45)

    /** Right ala (nostril wing) contour. */
    val ALA_RIGHT = setOf(326, 327, 294, 278, 344, 440, 275)

    /** Every nose landmark above. */
    val ALL: Set<Int> = RADIX + DORSUM + TIP + COLUMELLA + ALA_LEFT + ALA_RIGHT

    /** Size of the Face Landmarker mesh. */
    const val MESH_SIZE = 478
}

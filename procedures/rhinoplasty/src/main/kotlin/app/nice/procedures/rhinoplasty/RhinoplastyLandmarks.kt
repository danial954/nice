package app.nice.procedures.rhinoplasty

/**
 * Nose landmark indices in the MediaPipe Face Landmarker mesh (478 points; 468 face + 10 iris).
 * "Left"/"right" are the subject's own sides (in the canonical mesh the subject's left is +x).
 * Indices follow the FACEMESH_NOSE contour.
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

    /** Right ala (nostril wing) contour, subject's right. */
    val ALA_RIGHT = setOf(98, 97, 64, 48, 115, 220, 45)

    /** Left ala (nostril wing) contour, subject's left. */
    val ALA_LEFT = setOf(326, 327, 294, 278, 344, 440, 275)

    /** Every nose landmark above. */
    val ALL: Set<Int> = RADIX + DORSUM + TIP + COLUMELLA + ALA_LEFT + ALA_RIGHT

    /** Nasion: the deepest point of the radix, start of the nasal axis. */
    const val NASION = 168

    /** Pronasale: the most projected point of the tip, end of the nasal axis. */
    const val PRONASALE = 4

    /** Subnasale: the junction of columella and upper lip; pivot of tip rotation. */
    const val SUBNASALE = 2

    /** Most lateral points of the alae (alar width). */
    const val ALA_LATERAL_RIGHT = 64
    const val ALA_LATERAL_LEFT = 294

    /** Radix on the dorsal line, just below the nasion: start of the nasal axis. */
    const val RADIX_POINT = 6

    /** Infra-tip lobule, just above the columella. */
    const val INFRATIP = 19

    /** Alar creases (alar–facial grooves), right and left; the tip rotates about their level. */
    const val ALAR_CREASE_RIGHT = 129
    const val ALAR_CREASE_LEFT = 358

    /** Lateral edges of the tip lobule (domes), right and left: tip width. */
    const val LOBULE_RIGHT = 220
    const val LOBULE_LEFT = 440

    /** Points on the dorsal ridge between radix and tip, top to bottom: where a hump sits. */
    val DORSAL_RIDGE = listOf(197, 195, 5)

    /**
     * Nasofacial line (where the nasal sidewall meets the cheek), top to bottom, as
     * (right, left) pairs: the half-width of the nasal pyramid at each height.
     */
    val NASOFACIAL = listOf(245 to 465, 114 to 343, 217 to 437, 198 to 420, 209 to 429, 129 to 358)

    /** Mid-dorsum sidewall points, right and left: dorsal width. */
    const val SIDEWALL_RIGHT = 174
    const val SIDEWALL_LEFT = 399

    /** Size of the Face Landmarker mesh. */
    const val MESH_SIZE = 478
}

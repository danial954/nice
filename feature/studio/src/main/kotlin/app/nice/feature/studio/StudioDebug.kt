package app.nice.feature.studio

/** How the camera is shown (debug builds can fall back to the plain preview). */
internal enum class RendererMode { GL, PREVIEW }

/** View-side debug options of the studio (engine options live in FaceTrackerConfig). */
internal data class StudioDebugOptions(
    val renderer: RendererMode = RendererMode.GL,
    val wireframe: Boolean = false,
    val landmarks: Boolean = false,
    /** Extra rotation / flip of the camera image, in case a phone reports its orientation oddly. */
    val extraRotationDegrees: Int = 0,
    val extraFlip: Boolean = false,
)

/** Numbers of the drawing side for the debug read-out. */
internal data class RenderStats(
    val renderFps: Float = 0f,
    val meshPoints: Int = 0,
    val deformMillis: Float = 0f,
    val yawDegrees: Float? = null,
)

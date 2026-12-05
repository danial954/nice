package app.nice.face.engine

/**
 * Entry point of the native face engine (implemented from phase 2):
 *
 * CameraX frame -> MediaPipe Face Landmarker (478 landmarks, transformation matrix, blendshapes)
 * -> One Euro smoothing -> summed procedure displacements -> OpenGL ES 3.0 mesh warp.
 *
 * The engine only moves the procedure region: no skin smoothing, no colour or lighting change.
 */
interface FaceEngine {
    /** Whether the GPU delegate is in use (false = CPU fallback). */
    val usesGpuDelegate: Boolean
}

package app.nice.face.engine.render

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.SurfaceTexture
import android.opengl.GLSurfaceView
import android.view.Surface
import androidx.camera.core.Preview
import androidx.camera.core.SurfaceRequest
import androidx.core.content.ContextCompat
import app.nice.face.engine.deform.MeshFrame

/**
 * The live studio view: the front camera drawn through the deformed face mesh with OpenGL ES 3.0.
 * Pass it to `LiveCamera.bind` as the preview's [Preview.SurfaceProvider]. It redraws on every
 * camera frame and reads the newest mesh from [meshSource] at that moment.
 *
 * The screen stays on while the view is shown. No Compose here: host it with `AndroidView`.
 */
@SuppressLint("ViewConstructor")
class LiveFaceView(
    context: Context,
    meshSource: () -> MeshFrame?,
) : GLSurfaceView(context), Preview.SurfaceProvider {

    private val mainExecutor = ContextCompat.getMainExecutor(context)
    private val renderer = FaceGlRenderer(
        meshSource = meshSource,
        onSurfaceTexture = { st -> post { onSurfaceTextureReady(st) } },
        onFrameAvailable = ::requestRender,
    )
    private var surfaceTexture: SurfaceTexture? = null
    private var request: SurfaceRequest? = null
    private var providedTo: SurfaceRequest? = null

    init {
        setEGLContextClientVersion(GL_VERSION)
        preserveEGLContextOnPause = true
        setRenderer(renderer)
        renderMode = RENDERMODE_WHEN_DIRTY
        keepScreenOn = true
    }

    /** Frames drawn per second (debug read-out). */
    val renderFps: Float get() = renderer.framesPerSecond

    /** Debug: draw the camera without the deformation. */
    var deformationEnabled: Boolean
        get() = renderer.deformationEnabled
        set(value) { renderer.deformationEnabled = value; requestRender() }

    /** Debug: draw the mesh edges. */
    var showWireframe: Boolean
        get() = renderer.showWireframe
        set(value) { renderer.showWireframe = value; requestRender() }

    /** Debug: wireframe colour (ARGB). */
    var wireframeColor: Int
        get() = renderer.wireframeColor
        set(value) { renderer.wireframeColor = value }

    /** Debug: extra rotation (multiple of 90°) and flip of the camera image, if a phone needs it. */
    fun setOrientationOverride(extraRotationDegrees: Int, extraFlip: Boolean) {
        renderer.extraRotationDegrees = extraRotationDegrees
        renderer.extraFlip = extraFlip
        requestRender()
    }

    override fun onSurfaceRequested(request: SurfaceRequest) {
        // Main thread. A newer request replaces an older one that has not been served.
        this.request?.takeIf { it !== providedTo }?.willNotProvideSurface()
        this.request = request
        request.setTransformationInfoListener(mainExecutor) { info -> renderer.rotationDegrees = info.rotationDegrees }
        serve()
    }

    private fun onSurfaceTextureReady(st: SurfaceTexture) {
        val previous = surfaceTexture
        surfaceTexture = st
        if (previous != null && previous !== st) {
            // The GL context was recreated: CameraX must send frames to the new texture.
            providedTo?.invalidate()
            providedTo = null
        }
        serve()
    }

    private fun serve() {
        val st = surfaceTexture ?: return
        val pending = request ?: return
        if (pending === providedTo) return
        val resolution = pending.resolution
        st.setDefaultBufferSize(resolution.width, resolution.height)
        renderer.bufferWidth = resolution.width
        renderer.bufferHeight = resolution.height
        val surface = Surface(st)
        providedTo = pending
        pending.provideSurface(surface, mainExecutor) { surface.release() }
    }

    override fun onDetachedFromWindow() {
        request?.takeIf { it !== providedTo }?.willNotProvideSurface()
        request = null
        providedTo = null
        queueEvent { renderer.release() }
        surfaceTexture = null
        super.onDetachedFromWindow()
    }

    private companion object {
        const val GL_VERSION = 3
    }
}

package app.nice.face.engine.render

import android.graphics.SurfaceTexture
import android.opengl.GLES11Ext
import android.opengl.GLES30
import android.opengl.GLSurfaceView
import android.util.Log
import app.nice.face.engine.RateMeter
import app.nice.face.engine.deform.MeshFrame
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.nio.ShortBuffer
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10

/**
 * Draws the camera through the deformed face mesh (GL ES 3.0, render thread only).
 *
 * Every camera frame: (1) the whole camera image as a full-screen quad, unchanged; (2) the face
 * mesh on top, vertex = displaced point, texture coordinate = original point. Where nothing moves
 * the mesh maps the image onto itself, so the two passes meet without a seam and nothing outside
 * the edit can change. Landmarks are an asynchronous input: [meshSource] returns the latest mesh,
 * and a camera frame is never held back waiting for detection.
 */
internal class FaceGlRenderer(
    private val meshSource: () -> MeshFrame?,
    private val onSurfaceTexture: (SurfaceTexture) -> Unit,
    private val onFrameAvailable: () -> Unit,
) : GLSurfaceView.Renderer {

    /** Camera buffer orientation, from CameraX's transformation info (any thread). */
    @Volatile var rotationDegrees: Int = 0
    @Volatile var bufferWidth: Int = 0
    @Volatile var bufferHeight: Int = 0

    /** Debug options. */
    @Volatile var deformationEnabled: Boolean = true
    @Volatile var showWireframe: Boolean = false
    @Volatile var extraRotationDegrees: Int = 0
    @Volatile var extraFlip: Boolean = false

    /** Frames drawn per second (debug read-out). */
    @Volatile var framesPerSecond: Float = 0f
        private set
    private val drawRate = RateMeter()

    /** Wireframe colour (ARGB), provided by the UI's theme. */
    @Volatile var wireframeColor: Int = 0

    private var texture = 0
    private var surfaceTexture: SurfaceTexture? = null
    private var imageProgram = 0
    private var lineProgram = 0
    private var viewWidth = 1f
    private var viewHeight = 1f

    private val quad: FloatBuffer = floatBuffer(
        // x, y, u, v (normalised display image; same for position and texture)
        floatArrayOf(0f, 0f, 0f, 0f, 1f, 0f, 1f, 0f, 0f, 1f, 0f, 1f, 1f, 1f, 1f, 1f),
    )
    private var meshVertices: FloatBuffer = floatBuffer(FloatArray(0))
    private var meshIndices: ShortBuffer = shortBuffer(ShortArray(0))
    private var lineIndices: ShortBuffer = shortBuffer(ShortArray(0))
    private var uploadedTriangles: ShortArray? = null

    override fun onSurfaceCreated(unused: GL10?, config: EGLConfig?) {
        imageProgram = program(IMAGE_VERTEX, IMAGE_FRAGMENT)
        lineProgram = program(IMAGE_VERTEX, LINE_FRAGMENT)
        val ids = IntArray(1)
        GLES30.glGenTextures(1, ids, 0)
        texture = ids[0]
        GLES30.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texture)
        GLES30.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES30.GL_TEXTURE_MIN_FILTER, GLES30.GL_LINEAR)
        GLES30.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES30.GL_TEXTURE_MAG_FILTER, GLES30.GL_LINEAR)
        GLES30.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES30.GL_TEXTURE_WRAP_S, GLES30.GL_CLAMP_TO_EDGE)
        GLES30.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES30.GL_TEXTURE_WRAP_T, GLES30.GL_CLAMP_TO_EDGE)
        surfaceTexture?.release()
        uploadedTriangles = null
        val st = SurfaceTexture(texture).apply { setOnFrameAvailableListener { onFrameAvailable() } }
        surfaceTexture = st
        onSurfaceTexture(st)
    }

    override fun onSurfaceChanged(unused: GL10?, width: Int, height: Int) {
        GLES30.glViewport(0, 0, width, height)
        viewWidth = width.toFloat()
        viewHeight = height.toFloat()
    }

    override fun onDrawFrame(unused: GL10?) {
        val st = surfaceTexture ?: return
        try {
            st.updateTexImage()
        } catch (e: RuntimeException) {
            Log.w(TAG, "updateTexImage failed", e) // surface abandoned while the camera restarts
            return
        }
        framesPerSecond = drawRate.tick(System.nanoTime())
        GLES30.glClearColor(0f, 0f, 0f, 1f)
        GLES30.glClear(GLES30.GL_COLOR_BUFFER_BIT)
        if (bufferWidth == 0 || bufferHeight == 0) return
        val mesh = meshSource()
        val aspect = mesh?.imageAspect ?: ImageMapping.uprightAspect(bufferWidth, bufferHeight, rotationDegrees)
        val toNdc = ImageMapping.imageToNdc(aspect, viewWidth, viewHeight)
        val toTexture = ImageMapping.imageToBuffer(rotationDegrees, mirrored = true, extraRotationDegrees, extraFlip)

        GLES30.glUseProgram(imageProgram)
        GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
        GLES30.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texture)
        GLES30.glUniform1i(GLES30.glGetUniformLocation(imageProgram, "uTexture"), 0)
        setMatrices(imageProgram, toNdc, toTexture)
        bindVertices(quad)
        GLES30.glDrawArrays(GLES30.GL_TRIANGLE_STRIP, 0, 4)

        if (mesh != null && (deformationEnabled && mesh.deformed || showWireframe)) {
            uploadMesh(mesh)
            bindVertices(meshVertices)
            if (deformationEnabled && mesh.deformed) {
                GLES30.glDrawElements(GLES30.GL_TRIANGLES, meshIndices.capacity(), GLES30.GL_UNSIGNED_SHORT, meshIndices)
            }
            if (showWireframe) {
                val c = wireframeColor
                GLES30.glUseProgram(lineProgram)
                setMatrices(lineProgram, toNdc, toTexture)
                GLES30.glUniform4f(
                    GLES30.glGetUniformLocation(lineProgram, "uColor"),
                    (c shr 16 and 0xFF) / 255f,
                    (c shr 8 and 0xFF) / 255f,
                    (c and 0xFF) / 255f,
                    (c ushr 24) / 255f,
                )
                GLES30.glEnable(GLES30.GL_BLEND)
                GLES30.glBlendFunc(GLES30.GL_SRC_ALPHA, GLES30.GL_ONE_MINUS_SRC_ALPHA)
                GLES30.glDrawElements(GLES30.GL_LINES, lineIndices.capacity(), GLES30.GL_UNSIGNED_SHORT, lineIndices)
                GLES30.glDisable(GLES30.GL_BLEND)
            }
        }
        GLES30.glDisableVertexAttribArray(0)
        GLES30.glDisableVertexAttribArray(1)
    }

    /** Releases the SurfaceTexture; call on the render thread when the view goes away. */
    fun release() {
        surfaceTexture?.release()
        surfaceTexture = null
    }

    private fun uploadMesh(mesh: MeshFrame) {
        if (meshVertices.capacity() != mesh.vertices.size) meshVertices = floatBuffer(mesh.vertices)
        else meshVertices.apply { clear(); put(mesh.vertices); position(0) }
        if (uploadedTriangles !== mesh.triangles) {
            uploadedTriangles = mesh.triangles
            meshIndices = shortBuffer(mesh.triangles)
            lineIndices = shortBuffer(edges(mesh.triangles))
        }
    }

    private fun setMatrices(program: Int, toNdc: FloatArray, toTexture: FloatArray) {
        GLES30.glUniformMatrix3fv(GLES30.glGetUniformLocation(program, "uToNdc"), 1, false, toNdc, 0)
        GLES30.glUniformMatrix3fv(GLES30.glGetUniformLocation(program, "uToTexture"), 1, false, toTexture, 0)
    }

    private fun bindVertices(buffer: FloatBuffer) {
        val stride = MeshFrame.FLOATS_PER_POINT * FLOAT_BYTES
        buffer.position(0)
        GLES30.glVertexAttribPointer(0, 2, GLES30.GL_FLOAT, false, stride, buffer)
        GLES30.glEnableVertexAttribArray(0)
        buffer.position(2)
        GLES30.glVertexAttribPointer(1, 2, GLES30.GL_FLOAT, false, stride, buffer)
        GLES30.glEnableVertexAttribArray(1)
        buffer.position(0)
    }

    private fun program(vertex: String, fragment: String): Int {
        val program = GLES30.glCreateProgram()
        GLES30.glAttachShader(program, shader(GLES30.GL_VERTEX_SHADER, vertex))
        GLES30.glAttachShader(program, shader(GLES30.GL_FRAGMENT_SHADER, fragment))
        GLES30.glLinkProgram(program)
        val status = IntArray(1)
        GLES30.glGetProgramiv(program, GLES30.GL_LINK_STATUS, status, 0)
        check(status[0] != 0) { "Program link failed: ${GLES30.glGetProgramInfoLog(program)}" }
        return program
    }

    private fun shader(type: Int, source: String): Int {
        val shader = GLES30.glCreateShader(type)
        GLES30.glShaderSource(shader, source)
        GLES30.glCompileShader(shader)
        val status = IntArray(1)
        GLES30.glGetShaderiv(shader, GLES30.GL_COMPILE_STATUS, status, 0)
        check(status[0] != 0) { "Shader compile failed: ${GLES30.glGetShaderInfoLog(shader)}" }
        return shader
    }

    companion object {
        private const val TAG = "FaceGlRenderer"
        private const val FLOAT_BYTES = 4

        private const val IMAGE_VERTEX = """#version 300 es
            uniform mat3 uToNdc;
            uniform mat3 uToTexture;
            layout(location = 0) in vec2 aPosition;
            layout(location = 1) in vec2 aImage;
            out vec2 vTexture;
            void main() {
                gl_Position = vec4((uToNdc * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
                vTexture = (uToTexture * vec3(aImage, 1.0)).xy;
            }
        """

        private const val IMAGE_FRAGMENT = """#version 300 es
            #extension GL_OES_EGL_image_external_essl3 : require
            precision highp float;
            uniform samplerExternalOES uTexture;
            in vec2 vTexture;
            out vec4 fragColor;
            void main() { fragColor = texture(uTexture, vTexture); }
        """

        /** Debug wireframe in a solid colour. */
        private const val LINE_FRAGMENT = """#version 300 es
            precision mediump float;
            uniform vec4 uColor;
            in vec2 vTexture;
            out vec4 fragColor;
            void main() { fragColor = uColor; }
        """

        /** Unique triangle edges as line pairs. */
        internal fun edges(triangles: ShortArray): ShortArray {
            val seen = HashSet<Int>()
            val out = ArrayList<Short>()
            for (t in 0 until triangles.size / 3) {
                for (k in 0 until 3) {
                    val a = triangles[t * 3 + k].toInt() and 0xFFFF
                    val b = triangles[t * 3 + (k + 1) % 3].toInt() and 0xFFFF
                    val key = minOf(a, b) * 65_536 + maxOf(a, b)
                    if (seen.add(key)) { out += a.toShort(); out += b.toShort() }
                }
            }
            return out.toShortArray()
        }

        private fun floatBuffer(data: FloatArray): FloatBuffer =
            ByteBuffer.allocateDirect(data.size * FLOAT_BYTES).order(ByteOrder.nativeOrder()).asFloatBuffer()
                .apply { put(data); position(0) }

        private fun shortBuffer(data: ShortArray): ShortBuffer =
            ByteBuffer.allocateDirect(data.size * 2).order(ByteOrder.nativeOrder()).asShortBuffer()
                .apply { put(data); position(0) }
    }
}

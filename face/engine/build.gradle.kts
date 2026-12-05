// Camera pipeline, MediaPipe, smoothing, mesh, shaders, offscreen render, export.
// Deliberately has NO Compose dependency: frames never cross into Compose.
plugins {
    id("nice.android.library")
}

android {
    namespace = "app.nice.face.engine"
}

dependencies {
    api(projects.face.geometry)
    api(projects.procedures.api)
    api(libs.androidx.camera.core)
    api(libs.androidx.camera.view)
    implementation(libs.androidx.camera.camera2)
    implementation(libs.androidx.camera.lifecycle)
    implementation(libs.mediapipe.tasks.vision)
    implementation(libs.kotlinx.coroutines.android)
}

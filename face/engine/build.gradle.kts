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
    implementation(libs.kotlinx.coroutines.android)
}

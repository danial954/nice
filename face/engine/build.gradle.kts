// Camera pipeline, MediaPipe, smoothing, mesh, shaders, offscreen render, export.
// Deliberately has NO Compose dependency: frames never cross into Compose.
plugins {
    id("nice.android.library")
}

android {
    namespace = "app.nice.face.engine"
}

dependencies {
    api(projects.face.capture)
    api(projects.face.geometry)
    api(projects.procedures.api)
    api(libs.androidx.camera.core)
    api(libs.androidx.camera.view)
    implementation(libs.androidx.camera.camera2)
    implementation(libs.androidx.camera.lifecycle)
    implementation(libs.mediapipe.tasks.vision)
    implementation(libs.kotlinx.coroutines.android)
    // Quality tests and the off-device lab run the engine with the real rhinoplasty fields.
    testImplementation(projects.procedures.rhinoplasty)
}

// Off-device lab (DeformationLab): ./gradlew :face:engine:testDebugUnitTest --tests '*DeformationLab*' -PniceLab=<dir> --rerun
tasks.withType<Test>().configureEach {
    providers.gradleProperty("niceLab").orNull?.let { systemProperty("nice.lab", it) }
    providers.gradleProperty("niceLabOnly").orNull?.let { systemProperty("nice.lab.only", it) }
    testLogging { if (providers.gradleProperty("niceLab").isPresent) showStandardStreams = true }
}

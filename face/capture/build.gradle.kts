// Guided-capture rules: view windows, quality checks, distance, the sweep state machine.
// Pure Kotlin (like :face:geometry) so it is unit-tested without Android and reusable later.
plugins {
    id("nice.jvm.library")
    id("org.jetbrains.kotlin.plugin.serialization")
}

dependencies {
    api(projects.face.geometry)
    implementation(libs.kotlinx.serialization.json)
}

// Off-device capture lab (CaptureLab): ./gradlew :face:capture:test --tests '*CaptureLab*' -PniceLab=<dir> --rerun
tasks.withType<Test>().configureEach {
    providers.gradleProperty("niceLab").orNull?.let { systemProperty("nice.lab", it) }
    testLogging { if (providers.gradleProperty("niceLab").isPresent) showStandardStreams = true }
}

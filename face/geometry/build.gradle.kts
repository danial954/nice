// Pure-Kotlin face math: vectors, face coordinate frame, falloff functions, measurements.
// No Android dependency so it can be reused by a future iOS / multiplatform shell.
plugins {
    id("nice.jvm.library")
}

// Off-device port check (ProfilePortLab): -PniceLab=<phase-c>/_lab/port (see tools/lab/README.md)
tasks.withType<Test>().configureEach {
    providers.gradleProperty("niceLab").orNull?.let { systemProperty("nice.lab", it) }
    testLogging { if (providers.gradleProperty("niceLab").isPresent) showStandardStreams = true }
}

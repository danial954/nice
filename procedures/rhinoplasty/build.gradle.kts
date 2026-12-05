// Rhinoplasty: the only procedure in the MVP (implemented in phase 3).
// Registers itself into the Hilt Set<Procedure>; limits live in assets/procedures/rhinoplasty.json.
plugins {
    id("nice.android.library")
    id("nice.android.hilt")
}

android {
    namespace = "app.nice.procedures.rhinoplasty"
}

dependencies {
    api(projects.procedures.api)
}

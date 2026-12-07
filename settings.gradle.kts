pluginManagement {
    includeBuild("build-logic")
    repositories {
        google {
            content {
                includeGroupByRegex("com\\.android.*")
                includeGroupByRegex("com\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "Nice"
enableFeaturePreview("TYPESAFE_PROJECT_ACCESSORS")

include(":app")

include(":core:common")
include(":core:config")
include(":core:data")
include(":core:designsystem")
include(":core:testing")

include(":face:engine")
include(":face:capture")
include(":face:geometry")

include(":procedures:api")
include(":procedures:rhinoplasty")

include(":feature:home")
include(":feature:onboarding")
include(":feature:capture")
include(":feature:studio")
include(":feature:compare")
include(":feature:info")
include(":feature:clinics")
include(":feature:settings")

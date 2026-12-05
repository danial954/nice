import app.nice.buildlogic.lib
import app.nice.buildlogic.libs
import com.android.build.api.dsl.CommonExtension
import com.android.build.api.variant.ApplicationAndroidComponentsExtension
import com.android.build.api.variant.HasUnitTestBuilder
import com.android.build.api.variant.LibraryAndroidComponentsExtension
import org.gradle.api.Plugin
import org.gradle.api.Project
import org.gradle.kotlin.dsl.dependencies

/**
 * Screenshot tests with Roborazzi on Robolectric (JVM, no emulator needed).
 *
 * - `./gradlew test` renders every screenshot test as a smoke test (no images written).
 * - `./gradlew recordRoborazziDebug` writes the PNGs to `build/outputs/roborazzi/`.
 *
 * Screenshot tests run on the debug variant only: the Compose test activity comes from the
 * debug-only ui-test-manifest, so release unit tests are switched off in these modules.
 */
class AndroidScreenshotConventionPlugin : Plugin<Project> {
    override fun apply(target: Project) = with(target) {
        pluginManager.apply("io.github.takahirom.roborazzi")

        extensions.getByType(CommonExtension::class.java).testOptions.unitTests.isIncludeAndroidResources = true

        extensions.findByType(LibraryAndroidComponentsExtension::class.java)?.apply {
            beforeVariants(selector().withBuildType("release")) { it.disableUnitTest() }
        }
        extensions.findByType(ApplicationAndroidComponentsExtension::class.java)?.apply {
            beforeVariants(selector().withBuildType("release")) { it.disableUnitTest() }
        }

        dependencies {
            add("testImplementation", project(":core:testing"))
            add("debugImplementation", libs.lib("androidx-compose-ui-test-manifest"))
        }
    }
}

private fun Any.disableUnitTest() {
    (this as? HasUnitTestBuilder)?.enableUnitTest = false
}

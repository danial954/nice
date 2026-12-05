# Nice — Architecture

Nice is a fully native Android app (Kotlin, Jetpack Compose, Material 3 heavily themed).
The face engine and all face math live in UI-free modules so they can later be reused by an
iOS or cross-platform shell.

## Module map

```
:app                      entry point, NavHost, DI wiring, locale, launcher icon
:core:designsystem        NiceTheme tokens (colours, type, spacing, shapes, motion, numerals),
                          bundled fonts, Nice* components, @NicePreviews
:core:common              pure Kotlin: Outcome, dispatchers qualifier, DigitShaper, ThemeMode
:core:data                repositories, DataStore (settings); Room + network from later phases
:core:testing             test-only: Roborazzi/Robolectric screenshot helpers (captureNiceScreen)
:core:config              remote config + feature flags (phase 7)
:face:geometry            pure Kotlin: Vec2/Vec3/Mat4, falloff, angles (+ measurements later)
:face:engine              camera, MediaPipe, smoothing, mesh, shaders, export (no Compose!)
:procedures:api           pure Kotlin: the Procedure plugin contract + ProcedureRegistry
:procedures:rhinoplasty   the only MVP procedure (phase 3)
:feature:home             procedure catalogue, "My looks", entries
:feature:settings         theme, about, (debug) design-system gallery
:feature:clinics          Clinics tab (placeholder until phase 8)
:feature:info             "More" tab (placeholder) and procedure info (phase 7)
:feature:onboarding|capture|studio|compare|info|clinics   placeholders, filled in phases 3–8
```

Dependency rules:

- Feature modules never depend on each other; `:app` wires them through navigation.
- `:face:geometry`, `:procedures:api` and `:core:common` are plain JVM modules (no Android).
- `:face:engine` has no Compose dependency: camera frames never cross into Compose.
- Only `:core:designsystem` knows colour values; components read `NiceTheme.colors`.

## Build logic

`build-logic/convention` contains the convention plugins every module uses:

| Plugin id | What it does |
|---|---|
| `nice.android.application` | AGP app + Kotlin, SDK levels and lint from the version catalog |
| `nice.android.application.compose` | + Compose compiler, Compose BOM, tooling |
| `nice.android.library` | AGP library + Kotlin, shared Android config |
| `nice.android.library.compose` | + Compose |
| `nice.android.feature` | library + Compose + Hilt + type-safe navigation + design system |
| `nice.android.hilt` | KSP + Hilt |
| `nice.android.screenshot` | Roborazzi + Robolectric screenshot tests (debug unit tests only) |
| `nice.jvm.library` | pure Kotlin/JVM module |

All versions live in `gradle/libs.versions.toml`. SDK levels: minSdk 26, compile/target 36.

## UI architecture

MVVM with unidirectional data flow: each screen has one `UiState`, exposed by a Hilt
`ViewModel` as a `StateFlow`, collected with `collectAsStateWithLifecycle`. Screens are split
into a stateful `XxxRoute` (gets the ViewModel) and a stateless `XxxScreen` (previewable).

Navigation uses Navigation Compose with `@Serializable` type-safe destinations. Each feature
exposes `NavGraphBuilder.xxxScreen(...)` and `NavController.navigateToXxx()`.

The app shell (`:app` → `NiceApp`) is a NavHost above a `NiceBottomBar`. The tabs are listed
once in `TopLevelDestination` (home, clinics, settings, more); the bar shows only on those
destinations, each tab keeps its own saved back stack, tab switches cross-fade and inner screens
slide in by 1/8 of the width. Top-level screens use `NiceTopBar(onBack = null)` (centred title).

### Screenshot tests

Every screen has a Roborazzi test on Robolectric (no emulator). Apply
`id("nice.android.screenshot")`, then in `src/test`:

```kotlin
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [NiceScreenshot.SDK], qualifiers = NiceScreenshot.PHONE_RTL)
class MyScreenScreenshotTest {
    @Test fun myScreen() = captureNiceScreen("my_screen") { MyScreen(/* fake state */) }
}
```

`captureNiceScreen` renders dark and light with animations off. `./gradlew test` runs them as
smoke tests; `./gradlew recordRoborazziDebug` writes `build/outputs/roborazzi/*.png`.
Screens needing a ViewModel are tested through their stateless `XxxScreen`.

### Theme

`NiceTheme { }` provides: `colors` (`NiceColors`, dark default), `typography`
(Vazirmatn for Persian, Inter for wordmark and read-outs), `spacing` (8dp grid, 20dp screen
padding, 48dp touch target), `shapes` (20dp cards, 28dp sheets, pill buttons), `motion`
(no-overshoot springs, collapses to snaps when system animations are off) and `numerals`
(Persian digits for UI text, Latin for measurement read-outs). It also maps everything onto
`MaterialTheme` so any Material component is on-brand.

Read-out and wordmark text styles force `TextDirection.Ltr`, so Latin values such as
`104.5° · 2.0 mm` keep their order inside RTL screens. The brand line art
(`ill_nice_portrait`, same artwork as the launcher icon) stands in for photography.

The UI is forced to Persian/RTL in `AppLocale` regardless of the device language
(the only shipped language in the MVP).

## Face pipeline (phases 2–3)

```
CameraX frame ─► MediaPipe Face Landmarker (478 landmarks, transform matrix, blendshapes)
              ─► One Euro filter per coordinate
              ─► Σ procedure displacements (face-local 3D frame, face-mm)
              ─► GL ES 3.0: camera OES texture drawn through the deformed triangle mesh
```

All of it runs natively in `:face:engine`; the render thread is never blocked by detection.

Implemented so far (phase 2):

- `LiveCamera` — binds the front camera: 4:3 `Preview` into a `PreviewView` (FILL_CENTER) and
  4:3 RGBA `ImageAnalysis` (`FaceTrackerConfig.analysisSize`, default 640×480, latest only) on
  its own thread. The auto-exposure frame-rate range is pinned towards
  `targetCameraFps` (30): `chooseFrameRateRange` prefers `[30,30]`, then the highest floor
  ending at 30, because indoors the camera otherwise drops to its range floor (often 15 fps)
  and takes the whole pipeline with it. A Camera2 capture callback reports every captured
  frame to a `CameraFrameListener` (the real camera fps, independent of analysis).
- `FaceTracker` (`ImageAnalysis.Analyzer`, `CameraFrameListener`, `AutoCloseable`) — upright
  RGBA frame copied into one reused bitmap → Face Landmarker LIVE_STREAM (one detection in
  flight; `DelegateSelector` benchmarks GPU/CPU and switches on throttling) → One Euro
  (`OneEuroFilterBank`, image pixels) → `frames: StateFlow<FaceFrame?>`, `stats: StateFlow<EngineStats>`.
  - Optional outputs: transformation matrix on (phase 3 face frame), blendshapes off (only the
    capture guide needs them; it turns them on in its own config).
  - `BusyFramePolicy`: a frame arriving while the detector is busy is dropped (default, lowest
    latency) or held until the detector is free (`WAIT`, the detector never idles).
  - `reconfigure(config)` applies new settings on the analysis thread between detections.
  - Tunables in `FaceTrackerConfig`; the model is `assets/face_landmarker.task` (SHA-256 pinned).
- `EngineStats` / debug read-out: `cam fps · det fps · delegate · frame size` and
  `det ms · idle ms · prep ms · AE range`. `det ms + idle ms ≈ 1000 / det fps`, so a large
  idle time means the detector waits for the camera, a large det time means the model is slow.
  Tapping the read-out (debug builds) opens an engine sheet that switches delegate, analysis
  size, camera fps target, busy-frame policy and the optional outputs at run time, so one APK
  can compare them on a phone.
- `:feature:studio` owns the tracker in `StudioViewModel`, hosts the `PreviewView` through
  `AndroidView` (with `keepScreenOn`), and draws landmarks with `LandmarkOverlay` (Compose
  Canvas that reads the frame only in the draw phase; mapping via `FillCenterTransform`).
  Phase 3 replaces the `PreviewView` with the GL renderer.

Rendering rule for phase 3 (from the phase-2 measurements): the GL renderer draws every camera
frame (≥ 25 fps) and treats landmarks as an asynchronous input — the latest smoothed result,
optionally extrapolated with the One Euro derivative — so the rendered frame rate never depends
on the detection rate.

## The Procedure contract (`:procedures:api`)

```kotlin
interface Procedure {
    val id: ProcedureId
    val category: ProcedureCategory          // SURGICAL, INJECTABLE, NON_INVASIVE
    val region: FaceRegion                   // landmark indices + falloff radius
    val parameters: List<ParameterSpec>      // limits/labels loaded from config
    val presets: Map<PresetLevel, ParameterValues>
    val requiredViews: Set<CaptureView>      // FRONT, PROFILE, THREE_QUARTER
    val measurements: List<MeasurementSpec>
    fun displacements(face: FaceGeometry, values: ParameterValues): Displacements
}
```

- `ProcedureRegistry` is injected with the Hilt multibound `Set<Procedure>`; the UI discovers
  procedures from it — nothing lists procedures by hand.
- Several procedures can be active at once: `ProcedureRegistry.displacements(face, selections)`
  sums displacements per landmark. Saved simulations store `List<ProcedureSelection>`.

### How to add a new procedure

1. Create `:procedures:<id>` (copy `procedures/rhinoplasty/build.gradle.kts`), add it to
   `settings.gradle.kts` and as a dependency of `:app`.
2. Implement `Procedure`; keep landmark index sets as named, commented constants.
3. Bind it: `@Binds @IntoSet abstract fun bind(impl: MyProcedure): Procedure` in a Hilt module.
4. Add `assets/procedures/<id>.json` (schemaVersion, parameters, presets, localisation keys).
5. Add the localisation keys to string resources. No change to the engine, studio or compare.
6. Optionally gate it behind a remote-config feature flag.

## Privacy by construction

- No analytics, ads or crash-reporting SDKs.
- `allowBackup=false` plus data-extraction rules that exclude everything.
- Network only for remote config, clinic catalogue and contact requests (HTTPS).
- Face images never leave the device except on explicit consent to send to a clinic.

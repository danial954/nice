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

## Target architecture v2 (decided Dec 6, 2026 — see docs/REVISION_V2.md)

The live pipeline below is being replaced as the product path. Target flow:

```
Guided capture (live camera, landmarks for checks only)
  ─► best frames: front / ¾ / profile (full resolution)
  ─► Layer 1, geometry (on device): landmarks on the full-res crop, profile silhouette snap,
     style template + sliders ─► target nose shape ─► grid warp (instant preview)
  ─► Layer 2, RealismEngine: refine only inside the nose mask, conditioned on the warp
       • OnDeviceRealismEngine  — distilled LiteRT model (≤ 5 s, ≤ 60 MB)   [default]
       • ServerRealismEngine    — open teacher model on Ferdowsi Cloud GPU  [fallback]
  ─► composite inside the mask only ─► landmark check against the target shape
  ─► studio (styles, intensity, fine-tune, before/after) ─► looks / export / morph clip
```

Reused from phases 2–3: `FaceTracker` (capture checks), `RigidFit` / `FacePose`, the grid warp
and fold guard of `DeformationEngine`, procedure JSON and the rhinoplasty fields, `tools/lab`.
Module changes (planned, not yet made): `:feature:capture` (video sweep), studio works on stills,
a `RealismEngine` interface in `:face:engine` with on-device and server implementations.

## Face pipeline (phases 2–3, live — superseded as the product path)

```
CameraX frame ─► MediaPipe Face Landmarker (478 landmarks, transform matrix, blendshapes)
              ─► One Euro filter per coordinate
              ─► Σ procedure displacements (face-local 3D frame, face-mm)
              ─► GL ES 3.0: camera OES texture drawn through the deformed triangle mesh
```

All of it runs natively in `:face:engine`; the render thread is never blocked by detection.

Phase 2 — camera and landmarks:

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
  - `BusyFramePolicy`: a frame arriving while the detector is busy is held until the detector
    is free (`WAIT`, default: the detector never idles) or dropped (`DROP`).
  - `reconfigure(config)` applies new settings on the analysis thread between detections.
  - Tunables in `FaceTrackerConfig`; the model is `assets/face_landmarker.task` (SHA-256 pinned).
- `EngineStats` / debug read-out: `cam fps · det fps · delegate · frame size` and
  `det ms · idle ms · prep ms · AE range`. `det ms + idle ms ≈ 1000 / det fps`, so a large
  idle time means the detector waits for the camera, a large det time means the model is slow.
  Tapping the read-out (debug builds) opens an engine sheet that switches delegate, analysis
  size, camera fps target, busy-frame policy and the optional outputs at run time, so one APK
  can compare them on a phone.
- `:feature:studio` owns the tracker in `StudioViewModel`; landmark dots (`LandmarkOverlay`,
  Compose Canvas, `FillCenterTransform`) are a debug option.

Phase 3 — deformation and rendering:

- `:face:geometry`
  - `CanonicalFaceMesh` — MediaPipe's canonical face mesh (468 vertices in cm, 898 triangles,
    33-point weighted Procrustes basis), extracted from the model bundle we ship and stored as
    `resources/app/nice/face/geometry/canonical_face_mesh.txt` (Apache 2.0 header).
  - `RigidFit` — weighted similarity fit (Horn's quaternion method, Jacobi eigen-solver).
  - `FacePose` — fits the canonical basis onto the live landmarks (un-mirrored image pixels:
    x right, y down, z away) → face-local frame: origin between the inner canthi (133/362),
    X subject's left, Y up, Z out of the face, unit = face-mm (inter-canthal distance = 32 mm).
    Gives yaw/pitch, `toLocal`, `toObserved`, `localDeltaToObserved`.
- `:face:engine/deform`
  - `DeformationEngine` (pure Kotlin, tested) — an **image-space grid warp**:
    1. `FacePose` from the landmarks; landmarks into face-local mm.
    2. A square grid (`gridSize`², default 72²) is laid over the procedures' regions in the
       image. Every node looks up the visible face surface under it: the canonical triangles
       are rasterised onto the grid with a depth test, so a node gets the face-local 3D position
       of the front-most surface (in three-quarter view the far cheek behind the nose is never
       sampled).
    3. Procedures evaluate their displacement fields at those surface points (`FaceGeometry`
       points after the landmarks). Each displacement is faded by the region safety falloff
       (smoothstep 0.8·R → R) and by yaw (full to 40°, gone at 50°), then projected into the
       image.
    4. The 2D field is smoothed (`smoothingPasses` × [1 2 1]; silhouettes, where the surface
       under neighbouring nodes jumps in depth, would otherwise kink), the border ring is pinned,
       and a **fold guard** scales the whole field down just enough that no grid triangle keeps
       less than `minAreaRatio` of its area — so the warp is always a bijection: it can neither
       tear nor fold, and hidden surface can never smear over visible surface.
    Output `MeshFrame`: per grid node displaced (x, y) and original (u, v) in normalised
    display-image coordinates, the shared grid triangle list, `effect`, `foldScale`.
  - `LiveDeformer` — combines `FaceTracker.frames` with the selections, conflated, on
    `Dispatchers.Default`; publishes the latest `MeshFrame` (volatile) and `turnedAway`.
  - Why not a deformed face mesh? Drawing the displaced 3D face triangles directly (the first
    phase-3 build) folds and smears wherever triangles are seen edge-on or overlap in the image
    (alar crease, nose sidewall in three-quarter view): the owner's test showed tearing at the
    alae and smearing on the bridge.
- Off-device lab (`face/engine/src/test/.../lab/DeformationLab`): exports the engine's meshes
  for landmark files extracted from real photos, so a script can render before/after sheets
  without a phone (scripts and steps in `tools/lab/`). Skipped unless run with
  `-PniceLab=<dir>`; photos never enter the repository.
- `:face:engine/render`
  - `ImageMapping` (pure, tested) — column-major `mat3` maps: display image → NDC (fill-centre,
    identical to `FillCenterTransform`) and display image → raw camera buffer from CameraX's
    `rotationDegrees` + front-camera mirroring, with a debug override (extra rotation / flip).
    The SurfaceTexture matrix is not used.
  - `FaceGlRenderer` — GL ES 3.0, camera as an OES texture. Per camera frame: 1) the whole
    camera image as a quad, 2) the warp grid on top: vertex = displaced node, texture
    coordinate = node. The grid border never moves, so there are no seams and nothing outside
    the region can move. Optional wireframe (debug).
  - `LiveFaceView` — `GLSurfaceView` + `Preview.SurfaceProvider` (`RENDERMODE_WHEN_DIRTY`, one
    draw per camera frame), so rendering never waits for detection: the mesh is the latest
    asynchronous result.
- `:feature:studio` — `CameraContent` hosts `LiveFaceView` (or the plain `PreviewView` from the
  debug sheet); `ParameterPanel` shows raw sliders (limits and preset detents from the
  procedure JSON); a hint asks the user to turn towards the camera beyond the yaw limit. The
  debug sheet (tap the read-out) adds renderer, wireframe, landmark dots and the
  rotation/flip override; the read-out's third line is `draw fps · mesh pts · def ms · yaw`.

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
    val nameKey: String                      // string resource name of the procedure
    fun displacements(face: FaceGeometry, values: ParameterValues): Displacements
}
```

- `ProcedureRegistry` is injected with the Hilt multibound `Set<Procedure>`; the UI discovers
  procedures from it — nothing lists procedures by hand.
- `FaceGeometry` gives every point (`point(i)`, `pointCount`: landmarks first, then samples of
  the visible surface under the engine's warp grid) in the face-local frame, in face-mm;
  `Displacements` are per point in the same frame. A procedure is a **smooth displacement
  field of position**, evaluated at every point; procedures never see pixels.
- `ProcedureConfig.parse(json, id)` loads and validates `assets/procedures/<id>.json`
  (`schemaVersion` 1, id, category, `nameKey`, required views, `falloffRadiusMm`, parameters
  with unit/min/max/default/`labelKey`, presets for every level within the limits,
  measurements, free-form `tuning` constants). Limits and tuning live only there.
- Several procedures can be active at once: `ProcedureRegistry.displacements(face, selections)`
  sums displacements per landmark. Saved simulations store `List<ProcedureSelection>`.

### How to add a new procedure

1. Create `:procedures:<id>` (copy `procedures/rhinoplasty/build.gradle.kts`), add it to
   `settings.gradle.kts` and as a dependency of `:app`.
2. Add `src/main/assets/procedures/<id>.json` (copy `rhinoplasty.json`): parameters, limits,
   presets, region radius, measurements, tuning, localisation keys.
3. Implement `Procedure` from a `ProcedureConfig`: smooth displacement fields in face-local
   mm, evaluated at all `face.pointCount` points; landmark index sets as named, commented
   constants. Make every value mean what it says (alar width −20 % is −20 % between the alae)
   and unit-test it (see `RhinoplastyTest`: meaning of each value, no-op at zero, symmetry,
   locality, continuity, pose invariance). Prefer fields that depend on face height (Y) over
   depth, so they stay smooth where the surface depth jumps. Add the procedure to an engine
   quality test like `RhinoplastyWarpQualityTest` and look at it on real photos with the lab.
4. Bind it: `@Provides @IntoSet @Singleton` in a Hilt module that reads the asset and calls
   `ProcedureConfig.parse` (see `RhinoplastyModule`).
5. Add the localisation keys to string resources (Persian + English placeholder) and keep them
   with a `res/raw/<id>_keep.xml` (`tools:keep`), because they are resolved by name.
   No change to the engine, studio or compare.
6. Optionally gate it behind a remote-config feature flag.

## Privacy by construction

- No analytics, ads or crash-reporting SDKs.
- `allowBackup=false` plus data-extraction rules that exclude everything.
- Network only for remote config, clinic catalogue and contact requests (HTTPS).
- Face images never leave the device except on explicit consent to send to a clinic.

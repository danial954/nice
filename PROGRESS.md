# Nice — Progress

## Phase 1 — Skeleton and CI

### Plan

1. Gradle multi-module project with convention plugins (build-logic) and a version catalog.
2. All modules from the spec, each building; placeholders where the phase is later.
3. `:core:designsystem`: NiceColors (dark + light), Vazirmatn + Inter fonts, type scale,
   spacing/shapes/motion tokens, Persian-digit numerals, base components with
   dark/light × RTL/LTR previews.
4. Home screen in Nice styling (Persian, RTL) and a Settings screen with the theme switch so
   both themes can be judged on a phone; a debug-only design-system gallery.
5. Adaptive launcher icon (single-line face profile) with a monochrome layer.
6. CI: unit tests, lint, debug APK artifact on push/PR; signed release APK on `v*` tags or
   manual dispatch, published to GitHub Releases.
7. Unit tests for all pure logic (geometry, digits, procedure contract, preferences).

### Done

- 17 modules (spec list + `:feature:home`, see assumptions), all wired into `:app`.
- Convention plugins: `nice.android.application[.compose]`, `nice.android.library[.compose]`,
  `nice.android.feature`, `nice.android.hilt`, `nice.jvm.library`.
- Design system: tokens, fonts (OFL licences in `core/designsystem/licenses/`), components
  `NiceButton` (primary/secondary/ghost), `NiceCard`, `NiceBottomSheet`, `NiceSlider`
  (labelled, unit, hard limits, detents with haptic ticks, accessibility semantics),
  `PresetSegmentedControl` (spring indicator, haptics), `DisclaimerBanner`, `NiceWordmark`,
  `NiceBrandTopBar`, `NiceTopBar`, `NiceIconButton`, `SectionHeader`, `StatusPill`,
  `NiceHaptics`, `@NicePreviews` (dark/light × RTL/LTR).
- Home: wordmark + tagline, title, rhinoplasty card ("coming soon"), "My looks" empty state,
  clinics / settings entries, privacy note, staggered entrance (off when animations are off).
- Settings: theme System / Dark / Light persisted in DataStore; version; privacy promise;
  debug-only design gallery (all colour tokens, type scale, every component, bottom sheet).
- `:face:geometry`: Vec2, Vec3, Mat4 (column-major, rigid inverse), Falloff (Gaussian, smooth),
  angles — with tests. `:procedures:api`: the full Procedure contract, ParameterSpec/Values,
  Displacements summing, ProcedureRegistry — with tests. `:core:common`: DigitShaper
  (Persian digits / separators), Outcome — with tests.
- App: Hilt, edge-to-edge, forced Persian RTL, `allowBackup=false` + data-extraction rules,
  per-app night mode on Android 12+ so window/splash match the chosen theme.
- CI workflow `.github/workflows/android.yml`, README, ARCHITECTURE.

### Verification

- Pure-Kotlin modules (`:core:common`, `:face:geometry`, `:procedures:api`): 31 unit tests
  pass locally.
- Since the "nice" cloud environment (Android SDK, dl.google.com allowed) the full build runs
  locally too: `./gradlew test lint :app:assembleDebug` green for the phase-1 revision, all
  screenshots reviewed in dark and light. GitHub Actions remains the build of record.
- First CI run (#1, commit 60b587b): unit tests in all modules, lint on every Android module
  and `:app:assembleDebug` all green on the first attempt; debug APK artifact `nice-debug-1`.

### Owner feedback on the first APK (phase 1 review)

- **Fixed**: switching theme flickered (new → old → new). Cause: applying the per-app night mode
  recreated the activity. MainActivity now handles `uiMode` config changes in place.
- **New design direction**: owner mockup saved in `docs/design/` with notes in
  `DESIGN_DIRECTION.md`. Phase-1 items to apply before approval: wordmark in primary colour,
  home layout per mockup (hero card + CTA, "کارهای من" row, tiles), bottom navigation bar,
  new app icon (line profile with hair). Later screens follow the mockup in their phases.
- **Camera mode**: owner wants a denser landmark dot field in live mode (phase 2/4, see notes).
- **B2B expansion**: barbershops and beauty salons as future customers — see
  `docs/B2B_PROVIDERS.md`; not in MVP phases yet, architecture kept ready.
- The original spec should be stored verbatim as `docs/SPEC.md` (owner to paste it in the
  next session).

### Phase 1 revision — plan (design direction + screenshot tests)

1. Screenshot tests: Roborazzi + Robolectric (native graphics), a `nice.android.screenshot`
   convention plugin and a small `:core:testing` helper that renders a screen in dark and
   light (Persian, RTL, phone size). One test per screen; PNGs reviewed before every APK.
2. Wordmark in the primary colour, light weight, larger; tagline "قبل از تصمیم ببین".
3. Home per mockup: header wordmark + bell; hero card (rhinoplasty, line-art portrait,
   pill CTA with arrow); "کارهای من" row of square thumbnails; tiles کلینیک‌ها / اطلاعات
   جراحی; soft rose light sweep behind the content.
4. Bottom navigation bar (خانه · کلینیک‌ها · تنظیمات · بیشتر) on top-level screens;
   clinics and "more" are designed "coming soon" placeholders until their phases.
5. New launcher icon: single-line portrait of a woman's profile with flowing hair
   (adaptive + monochrome), rendered and checked as PNG.

### Phase 1 revision — done

- **Screenshot tests**: Roborazzi 1.46.1 + Robolectric 4.16 (native graphics), convention plugin
  `nice.android.screenshot`, helper module `:core:testing` (`captureNiceScreen` renders dark +
  light, Persian RTL, 411×891 dp phone, animations off). Tests for every screen: home, clinics,
  more, settings, design gallery, component sheet (RTL + LTR), the whole app shell with the
  bottom bar (home / clinics / more tabs) and the launcher icon (circle, rounded square,
  themed). `./gradlew recordRoborazziDebug` → `*/build/outputs/roborazzi/*.png`; CI records them
  in the unit-test step and uploads them as the `screenshots-<run>` artifact.
- Rendering the screens surfaced two real bugs, both fixed: Latin read-outs (`104.5° · 2.0 mm`)
  and the version string were scrambled by bidi in RTL → read-out/wordmark styles now always
  lay out LTR; the version is shown as a Latin read-out in its own card.
- Wordmark in primary, Inter Regular 30sp; tagline "قبل از تصمیم ببین".
- Home per mockup: wordmark left + bell right (both directions, as in the mockup); hero card
  "شبیه‌سازی / جراحی بینی" with the brand line-art portrait (faces the text in both
  directions) + measure-coloured landmark dots and pill CTA with a mirrored forward arrow;
  "کارهای من" with three dashed empty slots; tiles کلینیک‌ها / اطلاعات جراحی; privacy note;
  soft rose light sweeps (`niceBackdrop`, new `glow` colour token).
- Bottom navigation (`NiceBottomBar`): خانه · کلینیک‌ها · تنظیمات · بیشتر, one saved back
  stack per tab, cross-fade between tabs, hidden on inner screens (design gallery).
- Settings is a tab (centred title, no back): grouped cards with outline icons (appearance with
  the theme switch, privacy), developer gallery row with chevron, version card at the bottom.
- New components: `NiceBottomBar`, `NiceEmptyState`, `NiceSnackbarHost`, `niceBackdrop`,
  `dashedOutline`; `NiceButton` gained `trailingIcon` + `compact`; `NiceTopBar` centres the title
  when there is no back action; `SectionHeader(emphasized)`; new icons (home, clinic, settings,
  more, bell, forward arrow).
- New launcher icon: single-line woman's profile with flowing hair (adaptive + monochrome);
  the same artwork is the in-app brand illustration `ill_nice_portrait`.

### Open

- CI uses actions that still target Node 20 (GitHub shows a deprecation notice); bump to
  their next major versions in a later phase.
- Release signing secrets must be added to the GitHub repo before the first release build
  (see README → Release signing).
- Components tied to later phases are built with those phases: BeforeAfterSlider and
  CaptureGuideOverlay (5), MeasurementOverlay and Watermark (6), InfoTimeline (7),
  ClinicCard (8), frosted-glass camera panels (4).

### Assumptions (simplest reasonable interpretation)

1. **Package / applicationId `app.nice`** (debug build: `app.nice.debug`, so both can be
   installed side by side). Change before the first Cafe Bazaar upload if another id is wanted.
2. **Extra module `:feature:home`**: the spec lists no module for Home; it gets its own
   feature module like every other screen.
3. **Light-theme contrast**: the spec values fail WCAG AA in three places, so:
   `onPrimary` light is `#1A1110` (white on `#C9785F` is 3.3:1; dark text is 5.6:1);
   `success` light `#2B9558` (was `#2F9E5F`) and `warning` light `#A67B0C` (was `#B98A0E`)
   to reach 3:1 as non-text indicators on all light surfaces. Accent colours (`primary`,
   `measure`, `success`, `warning`) are used for fills, lines and icons; text always uses
   `textPrimary`/`textSecondary`. All dark values are exactly as specified.
4. **Default theme is Dark**; Settings offers System / Dark / Light.
5. **Persian forced**: the UI is Persian/RTL even on phones set to another language, since
   Persian is the only shipped language. `values-en` exists as a placeholder; missing English
   strings are a lint warning, not an error.
6. **Inter is subset** to Latin + technical symbols (° ± − etc.) to save ~0.9 MB; Vazirmatn is
   bundled complete (Light/Regular/Medium/Bold).
7. **Splash**: phase 1 uses the system splash (icon on the theme background); the animated
   line-drawn wordmark splash is part of phase 7 (onboarding).
8. Release APK versionCode = GitHub run number; versionName from the tag (`v1.2.3` → `1.2.3`)
   or `<base>-build.<run>` for manual runs.
9. Library versions are pinned to known-stable releases (AGP 8.10.1, Kotlin 2.1.21,
   Compose BOM 2025.05.00, Hilt 2.56.2) rather than the newest, to minimise risk while
   builds can only be verified in CI. They can be bumped in one place later.
10. **Phase-1 behaviour of not-yet-built destinations**: the hero CTA, the "اطلاعات جراحی"
    tile and the bell show a short snackbar ("این بخش در نسخه‌ی بعدی فعال می‌شود" /
    "فعلاً اعلانی ندارید"); the clinics tile opens the Clinics tab.
11. **"بیشتر" tab** lives in `:feature:info` (procedure info, FAQ and similar content are
    expected there); until phase 7 it is a "coming soon" state, like the Clinics tab (phase 8).
12. **Brand imagery**: the mockup's photographs are replaced by the brand line-art portrait
    until licensed photos exist (DESIGN_DIRECTION → Imagery).
13. **Screenshot SDK 34**: Robolectric needs JDK 21 for API 35+, CI uses JDK 17; the UI renders
    the same on 34. Screenshots are not committed as goldens (no verify step yet); they are
    rendered locally and in CI for review.

**Phase 1 approved by the owner** (after the revision APK, CI run #6).

## Phase 2 — Camera and landmarks

### Plan

1. `:face:geometry`: One Euro filter bank and the fill-centre image→view mapping, unit-tested.
2. `:face:engine`: CameraX front camera (4:3 preview + ~640×480 RGBA analysis, latest frame
   only) and MediaPipe Face Landmarker in LIVE_STREAM mode (GPU delegate, CPU fallback), with
   landmarks, transformation matrix and blendshapes; One Euro smoothing per coordinate.
3. `:feature:studio`: camera-permission screen, immersive live camera, the full 478-point dot
   field with the nose highlighted, a hint when no face is visible, debug fps overlay.
4. Home CTA opens the studio; screenshot tests for every studio state.

### Done

- `OneEuroFilterBank` (in-place, allocation-free, reset on face loss) and `FillCenterTransform`,
  with tests (still-head jitter RMS cut by > 4×, < 10 px lag at 300 px/s, mapping maths).
- `FaceTracker` (ImageAnalysis.Analyzer): frames → upright + mirrored bitmap → `detectAsync`;
  one detection in flight, newer frames dropped; model loaded lazily off the main thread; GPU
  first, CPU on creation failure or on a GPU runtime error; never crashes on a missing delegate.
  Publishes `StateFlow<FaceFrame?>` (smoothed points in image pixels + matrix) and
  `StateFlow<EngineStats>` (fps, detection ms, delegate).
- `LiveCamera` binds preview + analysis to the screen lifecycle; same 4:3 aspect, so the
  overlay maps exactly onto the FILL_CENTER preview.
- Model `face_landmarker.task` (float16 v1, Apache 2.0, 3.6 MB) committed in
  `face/engine/src/main/assets`, stored uncompressed; a unit test pins its SHA-256.
- `RhinoplastyLandmarks`: named, commented nose index sets (radix, dorsum, tip, columella,
  alae) from the MediaPipe FACEMESH_NOSE contour, with tests.
- Studio: rationale screen before the system dialog ("open settings" after a permanent
  denial, re-checked on resume), camera-error state, immersive mode (`ImmersiveMode`),
  always-dark camera UI, dense dot field (`measure` at 45 % alpha) + nose points brighter
  (owner request), "صورت خود را در کادر قرار دهید" pill when no face, debug read-out
  `fps · ms · GPU/CPU` in debug builds. The overlay redraws per frame without recomposition.
- Release build checked locally (R8 with MediaPipe keep rules): 21 MB.

### Owner test (Redmi Note 12 Pro 5G, Dimensity 1080 / Mali-G68)

- Landmarks track **without visible jitter** → phase-2 acceptance criterion met.
- Only **10 fps**, GPU detection 30 ms rising to 40–50 ms within ~20 s (thermal throttling of
  the GPU delegate is the likely cause; with one detection in flight, 30–50 ms means a result
  every 2–3 camera frames).
- Fix (follow-up build):
  - `DelegateSelector` benchmarks GPU and CPU (20 detections each after 5 warm-up frames),
    keeps the faster, and switches when the active one stays 1.5× slower than the other's last
    known time for 30 detections. A delegate that fails is dropped. 9 unit tests.
  - Cheaper input: CameraX rotates the frame (`setOutputImageRotationEnabled`), pixels are
    copied into one reused bitmap (no two new 1.2 MB bitmaps per frame), mirroring is applied
    to the landmark x coordinate instead of the pixels.
  - Debug read-out now `fps · det ms · prep ms · GPU/CPU`.

### Owner re-test of the follow-up build (same phone, run 47558796176)

- Benchmark picked **GPU**: ~1 min steady at **10 fps, det ≈ 50 ms**; then det jumped to
  ~70 ms and the selector switched to **CPU**: **11 fps, det ≈ 40 ms**, steady for 40–50 s.
  Delegate switching works, but throughput is still far from the target.
- The screen was **not kept awake** in the studio (it started to dim) — bug.
- Reading: det 40–50 ms alone would allow ~20 fps, so ~10 fps means a further serial cost per
  result (detection is not overlapped with camera delivery, or the camera itself delivers
  slowly). 40–50 ms is also slow for Face Landmarker on a Dimensity 1080, which points at the
  extra outputs and the input size.

### Owner note (same follow-up build, good light)

- In good light: **17–19 fps, det ≈ 40 ms on GPU** (vs 10–11 fps indoors). The same detection
  time with almost twice the rate means the camera itself slowed down in dim light (AE range
  floor), plus an idle wait for the next camera frame after each result (~40 ms det + ~15 ms
  wait ≈ 18 fps). Both are what this build measures and addresses (fps pin, busy-frame "wait").

### Performance follow-up — plan (this session)

1. Keep the screen on while the camera is visible.
2. Request only the outputs live mode uses: transformation matrix yes, blendshapes no.
3. Measure the camera's own frame rate (Camera2 capture callback) separately from detection;
   show detection idle time so the serial cost is visible directly.
4. Pin the camera's auto-exposure range towards 30 fps (indoors it falls to its floor, often 15).
5. Optional "hold the busy frame" mode so the detector never waits for the camera.
6. A debug-only engine sheet to switch all of these at run time: one APK, several variants
   measured on the owner's phone, no rebuild per experiment.

### Performance follow-up — done

- `keepScreenOn` on the studio camera view (fixes dimming).
- `FaceTrackerConfig`: `outputTransform` (on), `outputBlendshapes` (off), `analysisSize`
  (640×480 / 320×240), `targetCameraFps` (30 / camera default), `delegatePolicy`
  (auto / GPU / CPU), `busyFrames` (drop / wait). `FaceTracker.reconfigure` applies a change
  between two detections; `LiveCamera` re-binds when a camera setting changes.
- `chooseFrameRateRange`: prefers `[30,30]`, then the highest floor ending at 30, from the
  ranges the front camera reports; applied as `CONTROL_AE_TARGET_FPS_RANGE`. 4 unit tests.
- `RateMeter` (averaged intervals → rate) for camera and detection fps. 7 unit tests.
- Debug read-out, two lines: `cam fps · det fps · delegate · frame size` and
  `det ms · idle ms · prep ms · AE range`. Tapping it opens the engine sheet
  ("تنظیمات موتور"); screenshot test `studio_engine_debug`.
- Phase-3 rendering rule written down in ARCHITECTURE (render every camera frame; landmarks
  are an asynchronous input).
- Verified locally: `:face:engine` / `:face:geometry` unit tests, `lint`, `:app:assembleDebug`
  green. Screenshot tests could not run locally this session (Maven Central answered 429 for
  Robolectric's 151 MB runtime jar on every retry); `studio_engine_debug` and the new read-out
  are rendered by CI on the next PR / main build.

### Owner test of this build (Redmi Note 12 Pro, good light, GPU, 480×640, AE 30–30)

| Setting | cam fps | det fps | det ms | idle ms |
|---|---|---|---|---|
| default (drop), 1 min | 30 | 14 | 42 | 30 |
| default (drop), 3 min | 30 | 18 | 34 | 22 |
| busy frames "wait" | 30 | **30** | **28** | 4 |

- The camera now delivers 30 fps (AE pinned to 30–30). With DROP the detector sat idle 22–30 ms
  after every result; with WAIT it never idles, detection reaches the camera rate, and det time
  itself falls (42 → 28 ms) because the GPU stays clocked up under continuous load.
- → **WAIT is now the default.** The live pipeline meets the spec's 30 fps target for detection.
- Screen stays on: no complaint, considered fixed.

### Landmark quality in full profile (owner screenshot)

- Front view: good. Full profile (~90° yaw): the face outline points (dorsum, tip, columella,
  lips, chin) lie 30–40 px **inside** the real silhouette; eye/brow points are roughly right.
  This is a known limit of Face Landmarker: it is trained for frontal to ~3/4 views and in full
  profile infers the outline instead of seeing it.
- Consequences (design decisions for the next phases):
  1. **Live mode (phase 3–4)**: deformation is reliable from front to about 3/4. Beyond a yaw
     limit (from the transformation matrix, config value, start at ~45–50°) the studio shows a
     hint ("کمی به سمت دوربین بچرخید") and fades the effect out instead of warping a wrong outline.
  2. **Profile photo (phase 5–6)**: the profile line is refined from the photo itself before
     measuring or warping: search along the normal of each outline landmark (radix → tip →
     subnasale → upper lip → chin) for the skin/background edge in the full-resolution photo and
     snap to it (the capture guide asks for a plain background). If the edge is ambiguous, an
     on-device segmentation mask (MediaPipe Image Segmenter, Apache 2.0) is the fallback. The
     profile measurements (nasolabial, nasofrontal angles) use the refined line, with the
     confidence flag set when the snap fails.
  3. The 3D face frame for consistency across angles still comes from the matrix; only the
     2D silhouette points get refined.

### Open

1. ~~Owner installs this build (WAIT default) and confirms~~ — confirmed 29–31 fps; owner
   agreed to the profile-view proposals. **Phase 2 approved.**
2. Screenshot tests to be rendered (locally when Maven Central stops answering 429, or in CI).
- Thermal fallback (lower analysis resolution on sustained fps drop) — phase 9 performance.
- The "scan" sweep animation over the mesh is phase 4 (studio).

### Assumptions

14. **Model committed** instead of downloaded at build time (the spec allows either): builds
    need no network for it and the checksum is verified by a unit test.
15. **ABIs**: only `arm64-v8a` and `armeabi-v7a` are packaged (MediaPipe native code); x86
    emulators and ChromeOS x86 are not supported.
16. Phase 2 highlights the nose via `RhinoplastyLandmarks` passed from `:app`; from phase 3 the
    region comes from the active procedure in `ProcedureRegistry`.
17. Smoothing runs in analysis-image pixels (spec defaults minCutoff 1.0, beta 0.01), so the
    filter behaves the same on every screen size. Tunables live in `FaceTrackerConfig`.
18. **Blendshapes only where used**: the spec enables all three outputs; live mode requests
    landmarks + transformation matrix only, because blendshapes are a second model per frame
    and only the capture guide (phase 5, neutral-expression check) reads them. That screen
    turns them on in its own `FaceTrackerConfig`.
19. **Camera pinned towards 30 fps**: in dim light the image gets darker or noisier instead of
    the frame rate dropping; live smoothness has priority. Switchable in the debug sheet.
20. The debug engine sheet's settings last while the studio is open (not persisted).

## Phase 3 — Deformation engine

### Plan

1. **Canonical mesh**: MediaPipe's canonical face mesh (468 vertices, 898 triangles, Apache 2.0)
   is taken from the model bundle we already ship (`geometry_pipeline_metadata_landmarks`) and
   stored as a text resource in `:face:geometry`; the 33-point weighted Procrustes basis too.
2. **Face frame** (`:face:geometry`, tested): weighted rigid fit (rotation + scale +
   translation, Horn's quaternion method) of the canonical basis onto the live landmarks →
   face-local axes (X subject's left, Y up, Z out of the face), yaw/pitch, and the face-mm scale
   from the inter-canthal distance (32 mm, configurable).
3. **Mesh**: canonical triangles + midpoint subdivision (2 levels) of the triangles near the
   active procedures' regions; subdivided points are fixed barycentric combinations of
   landmarks, so they move with the face. The camera image is drawn full-screen first and the
   deformed face mesh on top: outside the region the mesh maps the image onto itself, so
   nothing outside the face (or outside the region) can move and there are no seams.
4. **Procedure contract**: `FaceGeometry` exposes mesh points (landmarks + subdivided points) in
   face-local mm; `assets/procedures/<id>.json` (schemaVersion, parameters, limits, presets,
   region, localisation keys) loaded and validated in `:procedures:api`.
5. **Rhinoplasty**: the six spec parameters as smooth displacement fields in face-local mm
   (hump, tip rotation, tip projection, alar width, dorsal width, tip refinement); a global
   region falloff in the engine as a safety net. Unit tests for every field.
6. **Renderer** (`:face:engine`): GLSurfaceView, GL ES 3.0, camera as OES texture (CameraX
   surface provider), one shader: vertex = displaced point, texture coordinate = original
   point. Draws every camera frame; landmarks are the latest asynchronous result. Image-to-
   screen and image-to-texture mappings are pure functions with tests.
7. **Studio**: raw debug sliders for the six parameters (limits from the JSON), yaw limit with
   fade-out and hint (agreed in phase 2), debug options: renderer GL / plain preview, mesh
   wireframe, landmark dots.

### Done

- `:face:geometry` — `CanonicalFaceMesh` (from the bundled model, Apache 2.0), `RigidFit`
  (Horn), `FacePose` (face-local frame, face-mm, yaw/pitch), `FaceMeshTopology` (midpoint
  subdivision near the procedure regions; removed in the rework below). Tests:
  `CanonicalFaceMeshTest`, `RigidFitTest`, `FacePoseTest`.
- `:procedures:api` — `ProcedureConfig` (JSON schema v1, validated: limits, presets within
  limits, every preset level, duplicates); `FaceGeometry.point(i)/pointCount`;
  `Procedure.nameKey`. Tests: `ProcedureConfigTest`, `ProcedureContractTest`.
- `:procedures:rhinoplasty` — `assets/procedures/rhinoplasty.json` (spec parameters, limits,
  presets, measurements, tuning constants); six smooth displacement fields (hump, tip
  rotation, tip projection, alar width, dorsal width, tip refinement); Hilt `@IntoSet`
  registration; Persian (+ English placeholder) strings. `RhinoplastyTest` (10): no-op at zero,
  direction of every field, alar symmetry, nothing outside the nose moves, continuity, pose
  invariance.
- `:face:engine` — `DeformationEngine` (region safety falloff, yaw fade 40°→50°),
  `LiveDeformer` (off the main thread, conflated), `ImageMapping` (tested), `FaceGlRenderer`
  (camera quad + deformed mesh, optional wireframe), `LiveFaceView` (CameraX surface provider,
  one draw per camera frame). `LiveCamera` now takes any `Preview.SurfaceProvider`.
  Tests: `DeformationEngineTest`, `ImageMappingTest`.
- Studio — GL view by default; raw sliders for the six parameters (limits and preset detents
  from the JSON, "بدون تغییر" resets to zero); hint "کمی به سمت دوربین بچرخید" beyond the yaw
  limit; debug sheet: renderer GL / plain camera, wireframe, landmark dots, rotation / flip
  override; read-out line 3 `draw fps · mesh pts · def ms · yaw`. Screenshot tests for the
  sliders, the turned-away hint and the extended debug sheet (reviewed).
- `./gradlew test lint :app:assembleDebug` green locally.

### Open

- **Not yet verified on a phone** (no emulator here): GL orientation and mirroring, ≥ 25 fps
  drawn, no visible seams, the new nose staying consistent while the head turns. If the image
  is rotated or flipped on the owner's phone, the debug sheet's rotation / flip override shows
  which correction is needed; it is then fixed in `ImageMapping`.
- The strength of each field is a first guess (tuning in the JSON); it will be tuned from the
  owner's feedback with the sliders.
- Landmarks lag the image by roughly one detection (~30 ms); extrapolation with the One Euro
  derivative is prepared in the plan but not switched on — only if the owner sees the nose
  "swim" on fast head movement.
- Measurements (nasolabial angle etc.) are declared in the JSON but computed in phase 5/6.

### Assumptions

- Canonical mesh and Procrustes basis are taken from the model bundle we already ship (same
  licence, no new download).
- Pose comes from our own weighted fit to the landmarks rather than MediaPipe's
  transformation matrix: same method, but it also works on frames and photos without the
  matrix (phase 5), and it is unit-testable.
- No border anchors: the full camera image is drawn underneath and the face mesh on top, which
  makes seams impossible by construction.
- The camera texture is sampled in raw buffer coordinates with CameraX's `rotationDegrees`
  and mirroring (not the SurfaceTexture matrix); a debug override covers phones that differ.
- The studio starts at the MODERATE preset so the effect is visible at once (presets UI comes
  in phase 4); only the first registered procedure is shown.
- Landmark dots are off by default (debug option), since the edited image is the product.

### Owner test of the first phase-3 build (Redmi Note 12 Pro, 8 screenshots)

- Orientation and mirroring correct; draw 29–31 fps, det 26–32 fps, def 10–22 ms on the phone.
- Verdict: "many flaws, unnatural, and it does not change the nose the way it should — it is not
  supposed to just make the nose smaller, it should show a result like an operation".
- Visible: tearing / notches at the alar base, smearing on the bridge and between the brows,
  a lighter, larger-looking tip, kinks at the alar rim.

### Diagnosis (off-device lab on the owner's unfiltered screenshot)

- New lab: landmarks extracted from the owner's screenshots with the same model (MediaPipe
  Python, off the repository), the real engine run on them in a JVM test, the result rendered
  by a script. It reproduced the phone's artefacts exactly.
- Measured: up to 64 flipped triangles and 20–200× stretch per triangle. Cause 1: the warp drew
  the displaced 3D face triangles directly; triangles seen edge-on or overlapping in the image
  (alar crease, nose sidewall, everything in three-quarter view) fold and smear. Cause 2: the
  fields had steep, local falloffs (e.g. the alar edge fell from 1.7 mm to 0 within 5 mm) and
  depended on depth, which jumps at the alar crease. Cause 3: the tip rotation weighted the
  lobule but not the nostrils, so the tip was stretched instead of turned (the "larger tip").

### Rework — done

- **Engine**: image-space grid warp (72² nodes over the region). Each node samples the visible
  surface under it (depth-tested rasterisation of the canonical triangles), procedures
  evaluate their fields there, the 2D field is smoothed and a fold guard keeps every grid
  triangle ≥ 30 % of its area — the warp is always a bijection, so it cannot tear or smear.
  Subdivided face mesh removed.
- **Rhinoplasty fields, modelled on the operation** (values mean what they say, tested):
  hump reduction takes the ridge straight back (−Z, peak where the dorsum stands highest);
  tip rotation turns the whole tip complex (lobule, columella, alar rims) about the level of
  the alar creases, the supratip takes up the shortening; alar base −x % narrows the alar
  width by exactly x %; dorsal width −x % narrows the nasal pyramid (radix to supratip) by x %
  with the cheek following; tip refinement narrows the lobule by about x % without touching
  the alar base. Fields depend on face height, not depth.
- Lab on the owner's photo: 0 flipped triangles for every preset and every parameter limit in
  front, up-tilted, 16° and 31° views; presets never need the fold guard. The MODERATE preset
  now reads as a nose job (narrower bridge and base, refined, slightly lifted tip).
- Tests: `RhinoplastyTest` (meaning of every value, symmetry, locality, continuity, pose
  invariance), `RhinoplastyWarpQualityTest` (real fields through the real engine in 15 head
  poses: no flips, bounded stretch, presets without guard), `DeformationEngineTest` (grid,
  mirroring, border pinned, fold guard, yaw fade).

### Open (after the rework)

- Owner test on the phone: naturalness of each slider and of the presets; head movement.
- From the front, hump reduction and tip projection hardly change the image — correct for a
  camera in front of the face; they show from three-quarter view (and in profile photos,
  phase 5–6).
- Landmarks lag the camera image by about one detection; with fast head movement the edit may
  trail the nose for a moment. If the owner sees it, the renderer will hold camera frames until
  their landmarks arrive (frame-exact sync, ~1 frame more latency).
- `def ms` on the phone to be re-measured (the grid adds surface sampling, the fields are
  evaluated at ~3–5 k points).

### Assumptions (rework)

- Pronounced is allowed to look clearly operated; the owner can tune each slider.
- Physical honesty over effect: changes a front camera cannot see (hump, projection) are not
  faked in the front view.

### Owner verdict on the rework build

- "Not bad, but not acceptable as a real app" — clearly behind generative image AI. This led to
  the v2 architecture revision below. Phase 3 is **closed without approval**; its code (grid warp,
  rigid fit, procedure JSON, rhinoplasty fields, lab) is reused on still images.

## Architecture revision v2 (Dec 6, 2026) — current state

All decisions, cost analysis, Ferdowsi Cloud facts, budget and the new roadmap are in
**`docs/REVISION_V2.md`** (overrides SPEC.md where they conflict). In short: no live simulation;
guided video-sweep capture → photo studio; our geometry decides the nose shape, a realism
refiner (method B) repaints only inside the nose mask; the refiner is a model distilled from an
open teacher on Ferdowsi Cloud and runs on the phone (gate: ≤ 5 s on the Redmi Note 12 Pro,
≤ 60 MB, blind test), with the Ferdowsi server as fallback. Styles طبیعی / نیمه‌فانتزی / فانتزی.
App < 100 MB. ML budget cap 30 M Toman.

### Current phase: **A — teacher selection (ML track)**

Next session (owner's laptop, with Chrome + Blender MCP and SSH to the GPU server):
1. Owner starts the Ferdowsi Cloud free test (RTX 4090, 16 cores / 32 GB RAM / 150 GB) and runs
   the checks in REVISION_V2 §6 (GPU, Hugging Face + PyPI reachable, disk billing when stopped).
2. Write the phase-A package under `tools/lab/` (one command, resumable, writes a report):
   install teacher candidates, landmarks + nose mask + geometry warp on sample photos, method A
   vs B, throughput and VRAM measurements, comparison page for a blind test.
3. Owner supplies sample photos (front / ¾ / profile) and the AI reference images.
4. Owner judges the blind test → decide teacher → Distill 1.
App track starts in parallel with **phase B (guided capture)** once phase A shows the teacher is
acceptable.

### Phase A — status (Dec 6, 2026, laptop session)

- **Ferdowsi Cloud account** exists (gift credit 100 k Toman; per the panel it must be used within
  24 h of sign-up). **No GPU in stock** in any data centre: Mashhad (2080Ti, 3090, 4090, 5090,
  A100, V100, H200, PRO 6000), Tehran (3080Ti) and Shahroud (3090, A100, 3080Ti, PRO 6000) all
  "capacity full". A notify-by-SMS request for the **RTX 4090 in Mashhad** is registered (valid
  one week). Shahroud 3090 prices: 63,700–74,350 T/h (16c/32 GB/150 GB = 72,850 T/h).
- A 3090 (24 GB) is an acceptable fallback for phase A: the teachers load in nf4 (bitsandbytes),
  which runs on Ampere; only slower than a 4090.
- **Phase-A package reviewed and fixed** (`tools/lab/phase_a/`): FLUX download skips the duplicate
  root single-file weights (~24 GB less on the 150 GB disk); setup installs MediaPipe's GL libs
  after `apt-get update` and fails loudly; a teacher that fails to load is recorded and the
  others still run; VRAM is measured per render; blind test gets a "warp only" control (no AI);
  report shows Toman per render (`--toman-per-hour`); sample upload works with Windows scp;
  `checks_last.txt` git-ignored. Python files compile; not yet run on a server.
- Server cost log: **0 Toman spent** so far.
- Waiting on: GPU stock (SMS), sample photos in `Documents\Nice-samples` (folder is empty).

Branch note: the phase-3 work lived only on branch `ccr-f7ef6c08-x7h31p`; it was fast-forwarded
into `ccr-12928d77-u6qr9z` together with this revision. `main` is still at phase 2 until the owner
approves merging.

## Revision v2.1 (Dec 6, 2026) — current state

See `docs/REVISION_V2.md` §8. Distillation postponed; layer 2 via an API (owner has a key for an
Iranian provider offering GPT Image 2.6; key stays out of the APK and the repo, behind our relay
server). Infinall tests confirmed the mask-composite design (GPT Image 2 redraws the whole image,
FLUX.2 Pro hardly edits the nose). ML phase A is closed; no Ferdowsi spend (0 Toman).

### Current phase: **B — guided capture** (see below)
Write the short phase-B plan first (REVISION_V2 D2), then implement; APK for the owner's phone.

## Phase B — Guided capture (REVISION_V2 D2, §8)

### Plan

1. **Pure capture logic** (`:face:geometry`, package `capture`, unit-tested on synthetic faces
   rotated from the canonical mesh): `CaptureView` (front, oblique R/L, profile R — named by the
   side of the face shown), view classification from yaw/pitch/roll, iris-based distance
   estimate, image quality on luma (brightness, left/right balance, Laplacian sharpness),
   prioritised `CaptureIssue`s, and the `SweepController` state machine (step order, hold
   time, trigger, still verification, retries, best still per view). Every threshold lives in
   `assets/capture/capture.json` (`CaptureSpec`).
2. **Engine**: `FaceTracker` gains un-mirrored mode (rear camera), blendshapes and per-frame
   face-crop stats; `CaptureCamera` binds front or rear camera with Preview + VGA analysis +
   full-resolution `ImageCapture`, zoom (2× in helper mode) and the focal length for the
   distance estimate; `StillAnalyzer` runs Face Landmarker (IMAGE mode) on the full-res still
   to verify view and sharpness (also used for gallery import).
3. **Storage**: `CaptureStore` (`:core:data`) — JPEGs + JSON metadata in app-private storage
   only (never the gallery); the latest set is what phase C will open.
4. **UI** (`:feature:capture`): intro (helper mode recommended / alone / gallery, short tips),
   camera permission, guided capture (face guide, one big instruction, view progress, the most
   important issue, shutter flash + haptic + tone, Persian TTS only if the phone has a Persian
   voice), review (four views, retake per view, "lower accuracy" label for gallery photos).
   Home CTA opens capture; the live studio stays in the code until phase C replaces it.
5. **Lab check** on the owner's 9 sample photos (landmarks off-device, never committed) to
   calibrate the yaw windows, especially profile.
6. Screenshot tests for every new screen, `test lint assembleDebug`, PROGRESS/ARCHITECTURE,
   commit to `main` → CI APK for the owner.

### Done

- **`:face:capture`** (new pure-Kotlin module, 40+ unit tests on synthetic faces): `CaptureView`,
  `CaptureSpec` + `capture.json` (all thresholds), `FaceMeasurer` (yaw/pitch/roll, box, iris),
  `DistanceEstimator` (iris 11.7 mm + lens focal length), `ImageQuality` (luma, left/right
  balance, Laplacian sharpness on an area-averaged crop), `QualityRules` (16 prioritised
  issues), `ViewClassifier`, `SweepController` (hold → trigger → still verification → retry or
  accept; sharpest-of-N fallback; blind profile hold). `FacePose` gained roll (`Mat4.rotationZ`).
- **Engine**: `FaceTracker` options `mirrorX` (rear camera), blendshapes into `FaceFrame`, and
  per-detection face-crop light/sharpness (computed before the detector is released, so the
  reused bitmap cannot be overwritten). New `CaptureCamera` (front/rear, preview + VGA analysis
  + full-res `ImageCapture`, zoom clamped to the lens, focal length in pixels) and
  `StillAnalyzer` (EXIF-upright decode, Face Landmarker IMAGE mode on CPU, crop stats).
- **Storage**: `CaptureStore` in `:core:data` (app-private `files/captures/<id>/`, JPEG +
  `set.json`, atomic writes, unfinished sessions removed), with tests.
- **UI** `:feature:capture`: intro (helper recommended / alone / gallery, tips, privacy line),
  camera permission, guided camera (oval guide that fills while holding, one big instruction in
  user or helper phrasing, top issue, view progress pills, shutter flash, haptics, beeps,
  Persian TTS when available, portrait lock, debug read-out `dist · sharp · luma · yaw`),
  review (2×2 views, badges gallery / slightly blurry / angle not verified, retake per view,
  gallery per view, mismatch warning, continue needs the required views). Home CTA → capture.
  Screenshot tests for every state; unit test of the status → text mapping.
- **Lab** on the owner's 9 photos (rear camera, 24 mm eq., `Documents\Nice-samples\camera-images`,
  not in git): front yaw 1.6°; obliques 27.5° / −28.7° / 35.9°; look up pitch +27 →
  "lower chin", look down −39 → "raise chin"; iris distance 35–44 cm (consistent with the face
  height in frame), so helper mode would say "too close" — the photos are arm's-length shots;
  sharpness of the sharp photos 235–310; **both full profiles: no face detected** (any crop or
  scale, IMAGE and VIDEO mode) → the blind-profile fallback.

### Assumptions (simplest reasonable interpretation)

1. **"Video sweep" = live tracking during one continuous head turn + automatic full-resolution
   stills** at the target poses (brief pause at each), not a recorded video: stills are sharper
   and 12–50 MP instead of video frames, the user experience is the same sweep.
2. Views: front, right oblique, right profile, left oblique (one profile, as in the usual
   rhinoplasty set; a left profile is one line in `capture.json`). Required to continue: front +
   right profile.
3. Oblique window 25–50°: MediaPipe-based yaw reads lower than the visual angle (the owner's
   "three-quarter" photos measure 28–36°).
4. Helper mode: rear camera, 2× zoom, distance 65–220 cm (warning below 85 cm). Alone: front
   camera, blocked below 28 cm, perspective warning below 45 cm.
5. Voice prompts: Android has no Persian voice on many phones, so feedback is beeps + haptics +
   large on-screen text; Persian TTS is used only when the phone offers it.
6. Gallery photos are imported per view slot and labelled "lower accuracy"; a photo that does
   not look like the chosen view gives a warning but is kept (the owner decides).
7. The live studio stays in the code but is no longer reachable from Home; the photo studio of
   phase C replaces it. Until then "continue" saves the set and says so.
8. Still sharpness floor 50 (sharp sample photos score 235–310); to be checked on the phone.

### Open

- Owner test on the phone (helper and alone): thresholds (sharpness, hold time, yaw speed, the
  40° profile-loss rule) from the debug read-out; does live tracking reach the profile window
  or does the blind fallback always fire?
- Phase C needs the profile outline from the silhouette (no landmarks in full profile).
- Optional recorded Persian voice prompts (owner's voice or a speaker) instead of TTS.
- This laptop cannot reach dl.google.com (Google Maven answers 404 from Iran), so Android
  modules build only in CI / the cloud environment; pure modules and the lab run locally.

### Owner test 1 (Dec 7, 2026, Redmi Note 12 Pro, alone mode)

- The sweep worked end to end (front, obliques, blind right profile marked "angle not verified").
- **Bug, fixed**: after "continue" / back to home, reopening capture showed an empty set — the
  stills were still on disk, but the new ViewModel never loaded the saved set, and the last
  save was launched in `viewModelScope` (cancelled when the screen closed). Now the latest set
  is restored into the review on open, and saving is synchronous (one small JSON file).
- Stills are intentionally not in the phone's gallery (privacy); saving/exporting to the gallery
  belongs to phase E (export).
- The APK (33 MB, MediaPipe native code for two ABIs) exceeds the 30 MB file-sharing limit; sent
  zipped (24.5 MB). Size reduction (ABI splits / App Bundle) → phase G.

## Business model (Dec 7, 2026)

Competitor scan (Cafe Bazaar, Myket, web) and the staged revenue plan are in
`docs/BUSINESS_MODEL.md`: realism credits (freemium, Bazaar in-app billing) → clinic referral →
clinic edition (B2B); no ads, no data sales. Work items added to phases D (SMS login, quota,
cost-per-render log), E (consultation PDF), F (consultation request with per-clinic consent) and
G (in-app billing, terms/privacy screens). Pending owner decisions: legal check on paid leads,
pilot clinics, the provider's Rial price per render.

## Handoff for the next session (Dec 7, 2026)

1. **Phase B approval**: ask the owner about build 14 (CI run 47811906480): does the set survive
   "back to home" and an app restart; how the helper mode behaved. Fix findings before phase C.
2. **Phase C, step 1 = landmark accuracy lab** (plan agreed in chat): MediaPipe vs. an
   edge-based refinement (profile silhouette from a segmentation mask — MediaPipe Selfie
   Segmenter, Apache 2.0 — and the dorsum edge in oblique views), against hand-marked points;
   acceptance threshold decided up front (e.g. < 1 % of face height). Then the photo studio.
3. **Owner photos** (never in git): `Documents\Nice-samples\phase-c\{me-1,me-2,me-hard,other-1,other-2}\`
   with `front / oblique-right / oblique-left / profile-right / profile-left.jpg` (shot list in
   `phase-c\README.txt`). Taken with the phone's own camera, because the app's stills live in
   app-private storage until export exists (phase E). Earlier samples: `camera-images\` (9 photos,
   arm's length, both full profiles undetected by MediaPipe), `infinall-test\`.
4. **This laptop**: dl.google.com answers 404 (Iran), so Android modules build only in CI;
   pure-JVM modules can be tested with a scratch Gradle build that points at their sources
   (as done for `:face:capture` and `CaptureStore`). Lab Python: `py -m venv` + `pip install
   mediapipe numpy pillow`; run scripts with `-I`. No git identity is configured: commit with
   `GIT_AUTHOR_*` / `GIT_COMMITTER_*` = `Claude <noreply@anthropic.com>` (matches history).

## Phase B — approved (Dec 7, 2026)

Owner tested build 14: the capture set survives "back to home" and closing the app. Taken as
phase-B approval together with the request to start phase C. Helper mode was not reported on;
its thresholds stay as they are until the owner uses it.

## Phase C — Photo studio

### Step 1 — landmark accuracy lab: plan

Goal: know, before building the studio on them, how accurate the nose points are on real
stills, and whether an edge-based refinement beats MediaPipe where it matters (profile, oblique).

1. **Ground truth by hand**: `tools/lab/accuracy/mark.html` — a local page (photos are read in
   the browser, nothing is uploaded). The owner clicks a fixed set of points per view:
   - front: N (nasion), Prn (tip), Sn (subnasale), Al R/L (alar extremes), En R/L (inner eye
     corners), Me (menton);
   - oblique: G (glabella), N, K (most prominent dorsum point), Prn, Sn, Me;
   - profile: G, N, K, Prn, Cm (columella–lobule break), Sn, Ls (upper lip), Pg (chin), Me,
     Ac (alar crease, inside the face).
   A point that is not visible is skipped. Four photos are marked twice to measure the human
   repeatability.
2. **Methods** (`tools/lab/accuracy/detect.py`, predictions as JSON, overlays outside git):
   - **MP**: Face Landmarker on the full still, landmark indices as the app uses them
     (`RhinoplastyLandmarks`: N 168, Prn 4, Sn 2, Al 64/294, Ac 129/358, plus G 9, Ls 0, Me 152,
     En 133/362, K = most prominent of the dorsal ridge points).
   - **MP-crop**: a second pass on a padded head crop (box from MP, or from the segmentation
     mask when MP finds no face — most full profiles).
   - **SIL** (profile + oblique silhouette points): MediaPipe Selfie Segmenter (Apache 2.0,
     250 KB) on the head crop → mask edge refined to the strongest image edge along its normal
     → face contour → points by contour geometry (tip = most anterior point, N / Sn = deepest
     concavities above / below it, G / Ls / Pg = local maxima); seeded by MP where it exists,
     facing direction from the contour otherwise.
3. **Thresholds, fixed before running** (errors as % of the marked N–Me distance; 1 % ≈ 1.2 mm):
   a method is accepted for a point if mean error ≤ 1.0 % and max ≤ 2.5 %; silhouette points
   must be found on ≥ 90 % of profile photos; nasofrontal and nasolabial angles mean |error| ≤ 3°,
   max ≤ 6°. If the human repeatability is above 0.7 %, the thresholds are discussed with the
   owner, not changed silently.
4. **Report** `tools/lab/accuracy/evaluate.py` → `tools/lab/accuracy/reports/<date>.md` (numbers
   only, committed) + overlay sheets in `Nice-samples/phase-c/_lab/` (faces, never in git).
5. Decision for the studio: per view and point, which method the app uses; port the chosen
   refinement to Kotlin (`:face:geometry` / `:face:engine`) in step 2.

Photos: `me-1` (19, phone camera, cropped ~1000×1300), `me-hard` (12, ~2400×3200); `me-2`,
`other-1`, `other-2` empty. First MP run: no face on 6 of 9 me-1 profiles and 3 of 5 me-hard
profiles.

### Step 1 — status (Dec 7, 2026)

- Built: `tools/lab/accuracy/` — `mark.html` (marking tool, checked in a browser: place / drag /
  skip / zoom / save), `points.py` (point sets, MP indices, thresholds), `silhouette.py`,
  `detect.py`, `evaluate.py` (checked on synthetic marks only). Lab venv: `%USERPROFILE%
ice-labenv`.
- First run on 31 photos (no hand marks yet, so no accuracy numbers):
  - **MP finds a face on 8 of 17 profiles**; MPC (second pass on a head crop) finds none of the
    missing ones → MediaPipe alone cannot carry the profile view.
  - **SIL returns all 9 silhouette points on 17 of 17 profiles**, 0.4–1.7 s per photo in Python on
    this laptop. By eye: N, K, Prn, Cm, Sn, Ls, Pg, Me sit on the outline where expected; G tends
    to sit a little high on the forehead. Two photos give a wrong lower face (Ls/Pg on the
    sweater): `me-1/profile-left-down` (head bent down) and `me-hard/profile-left (2)` (chin
    close to the sweater) — exactly what the capture guide's pitch check should reject.
  - Oblique: SIL = MP with the dorsal line snapped to the strongest edge; front: SIL = MPC.
- **Waiting on the owner**: hand marks for all 31 photos (~30–40 min) + the 4 repeat photos;
  then `evaluate.py` gives the numbers and the per-point method decision.

### Assumptions (step 1)

1. me-1 photos are cropped to ~1000×1300 (N–Me ≈ 400 px, so 1 % ≈ 4 px); the app's stills will
   have more pixels per face, so me-1 errors are a pessimistic case.
2. Soft-tissue menton = where the chin outline has turned 60° from "down" towards the neck; glabella
   = most anterior point within ~2 cm above the nasion. Both follow the usual definitions as far
   as an outline allows; the hand marks decide whether they are good enough.
3. Selfie Segmenter (float16, 250 KB) is listed as Apache 2.0 on its MediaPipe model card; re-check
   before it ships.
4. **Owner question (round, fleshy tip, no bony hump)** → K is marked only when the dorsum has a
   hump; otherwise it is skipped (a fleshy tip is not a hump), so K is evaluated only on noses
   with a hump. Prn = the point of the tip farthest in front of the glabella–pogonion line
   (on a level head: the most forward point). SIL now uses the same tip rule (it used the most
   forward image column, which slides along a round tip when the head is tilted). The app will
   need a "no hump" result instead of always returning K (follow-up in step 2).

### Step 1 — results (Dec 7, 2026; owner marked all 31 photos + 4 repeats)

Reports: `tools/lab/accuracy/reports/2026-12-07.md` (methods as planned) and `2026-12-07-v2.md`
(after the fixes below). Errors in % of N–Me (≈ 1.2 mm per 1 %). **No point passes the planned
thresholds.**

- **Human repeatability** 0.93 % mean (> 0.7 % limit): G 1.8 %, Me 2.5 %, Prn 1.1 %, N 0.7 %, others
  0.2–0.8 %. Angles: 0–3° between the two passes. → the 1 % point threshold is at the level of the
  marking noise; per plan this goes to the owner (proposal: mean ≤ 1.5 %, max ≤ 4 %, angles unchanged).
- **Profile, SIL** (15–17 of 17 found): Sn 0.84 % (max 2.7), Prn 1.8 (median 1.1, one 8.5 outlier),
  Ls 1.7, Pg 1.8 (median 1.0), N 3.2, Cm 3.4, Me 4.3, G 11 (fails), K/Ac none. Angles: nasofrontal
  12.7°, nasolabial 8.9° mean. **MP on profiles**: 7 of 17 found, worse on almost every point
  (Prn 4.5, N 4.8).
- **Front (MP)**: Sn 1.0–1.3, En 1.5–1.8, N 2.2, Prn 2.5, alae 2.6–3.8 (systematic: index 64/294
  is the alar base, the marks are at the widest point, ~3 % higher).
- **Oblique**: 2–4 % on N/Prn/Sn/Me with any method; the edge snap of the dorsal line does not help.
- **Ac**: MP's 129/358 lie ~9 % from the marked alar crease (on the cheek) → no method yet.
- Most of the error is **systematic** (definition mismatch), not scatter: e.g. SIL N 3 % too
  low, Cm 3 % too far forward, MP alae 3 % too low.

Fixes made after seeing the marks (so v2 numbers are optimistic until checked on new photos):
1. SIL rejects anatomically impossible outlines (`silhouette.PLAUSIBLE`, distances in nose
   lengths) instead of returning wrong points: the head-down and chin-on-collar photos no longer
   produce 30–75 % errors (Sn mean 2.4 → 0.84, Pg 9.3 → 1.8).
2. G: on a flat forehead the outline has no brow bulge; the marks follow the eyebrows (texture).
   Not solvable from the outline → nasofrontal angle should use a forehead tangent line instead.

Proposed next round (needs owner OK): N as the deepest point under the forehead-tangent/dorsum
lines, Cm from the curvature break, alar width from the ala edge in the front photo, an
image-based alar crease (or drop Ac for now); then **validation on new photos of other people**
(`other-1`, `other-2`), because every rule so far was adjusted on the owner's own photos.

### Owner decision (Dec 7, 2026): option B

Start the photo studio now: silhouette points (SIL) for profile photos, MediaPipe for front and
oblique; measurement numbers (angles, ratios) are **not shown** until the lab meets the
thresholds. The threshold proposal (1.5 % / 4 %) is still open.

### Step 2 — photo studio C1: plan

1. **Pure profile geometry** (`:face:geometry`, package `profile`, unit-tested on synthetic
   profile images): Kotlin port of `silhouette.py` — `ProfileOutline` (mask → outer contour →
   smoothing/resampling → edge snap on the photo → face-side chain → facing) and
   `ProfilePoints` (N, Prn, Cm, Sn, Ls, Pg, Me with the plausibility filter; no K/G/Ac). Plus a
   pure `GridWarp` (image-space grid, smoothing, fold guard) for 2D fields.
2. **Profile fields** (`:procedures:api` + `:procedures:rhinoplasty`): `ProfileGeometry` (named
   profile points, facing, px per mm) and an optional `ProfileDeformable` contract. Rhinoplasty
   implements hump reduction (dorsum taken back towards the nasion–tip chord), tip rotation
   (about a pivot behind the subnasale) and tip projection in the profile plane; front-only
   parameters (alar, dorsal width, refinement) do nothing in profile. Constants in
   `rhinoplasty.json` (`tuning`). Tests: meaning of each value, locality, no folds.
3. **Still analysis** (`:face:engine`): `StudioAnalyzer` decodes each still (long side 2048);
   front/oblique → Face Landmarker (IMAGE) → existing `DeformationEngine`; profile → Selfie
   Segmenter (asset, 250 KB) on the head crop → `ProfileOutline` → profile fields → `GridWarp`.
4. **Studio UI** (`:feature:studio`, replaces the live studio as the Home path): opens the latest
   capture set; "analysing" scan animation; view selector (روبه‌رو / سه‌رخ / نیم‌رخ); warped photo
   drawn with `Canvas.drawBitmapMesh` (border nodes fixed → no seams); styles طبیعی / نیمه‌فانتزی /
   فانتزی (= NATURAL / MODERATE / PRONOUNCED presets until a surgeon defines templates) + intensity
   slider; collapsible "fine-tune" with the six sliders; press-and-hold shows the original; no
   measurement numbers; debug builds: point overlay + timings. Capture review "continue" opens it.
5. Screenshot tests for every studio state (line-art test image, no real faces), unit tests,
   CI APK for the owner's phone.

Assumptions (C1):
1. Profile scale: px per mm from an assumed soft-tissue nasion–subnasale length of 50 mm (adult
   average); the profile photo has no other reference (no iris detection in profile).
2. Styles are the existing presets scaled by the intensity slider (0–100 %, default 100 %).
3. Selfie Segmenter licence: the MediaPipe model card is not reachable from Iran (403); listed as
   Apache 2.0 for MediaPipe models generally, **to be verified before release** (phase G).
4. The live-camera studio code is no longer reachable and is removed with this step (it lives
   in git history); `DeformationEngine` stays and is reused on stills.

### Step 2 — photo studio C1: done (Dec 7, 2026)

- `:face:geometry` `profile` (ProfileAnalyzer, ProfileOutline, ProfilePoints, ContourTracer,
  Raster) and `warp` (GridWarp); `:procedures:api` ProfileGeometry / ProfileDeformable;
  rhinoplasty profile fields (hump, tip rotation, tip projection). Presets never need the fold
  guard; the extreme corner of the limits keeps ≥ 90 % of the edit.
- `:face:engine` `still`: `StudioAnalyzer` (decode 2048, Face Landmarker, Selfie Segmenter two
  passes, profile points; head crops above 1280 px analysed scaled down), `StillWarpBuilder`
  (front/oblique via `DeformationEngine` with the yaw fade moved to 50–60° for stills, profile
  via GridWarp). Selfie Segmenter bundled (250 KB, uncompressed, checksum test).
- `:feature:studio` rewritten as the photo studio: latest capture set, profile first, view
  selector, style (طبیعی / نیمه‌فانتزی / فانتزی) + intensity, fine-tune (six sliders; note that
  three only show in front view), press-and-hold original, scan animation, "no face / no profile"
  with retake, empty state without a set, debug points + `size · ms · pts · fold`. No numbers.
- Capture "continue" now opens the studio (capture leaves the back stack); the studio's retake
  opens capture. The live-camera studio UI is removed (git history).
- Tests: pure tests (profile analyzer on a synthetic head, port check, grid warp, profile fields,
  StillWarpBuilder) pass locally in a scratch JVM build; Android modules, lint and the studio
  screenshots (synthetic shaded face / drawn profile with the real warp) run in CI.
- Edge-snap bug fixed in Kotlin and in the lab (no edge → no move); lab numbers unchanged.
- Known weakness: the subnasale search can take the lip notch (stomion) if it is deeper than the
  subnasale (seen on a synthetic face, not on the owner's photos).

### Open (C1)

- Owner test on the phone: does the profile get its points on real captures (app stills, not
  phone-camera photos), analysis time, how natural the profile edit looks at each style.
- Selfie Segmenter licence check (model card not reachable from Iran) before release.
- Threshold proposal (1.5 % / 4 %) still open; validation on other people's photos.
- Not in C1: before/after split slider, saving looks, style templates by a surgeon, realism
  layer (phase D), oblique view uses the 3D fields only (no profile-outline help yet).

### C1 review before the APK (Dec 7, 2026)

- The before/after screenshot (`studio_warp_before_after`) showed a wrong profile edit: the tip
  rotation weight reached up the dorsum (from 0.35 of the nasion–tip height), so turning the tip
  up also pulled the middle of the dorsum back; with the hump reduction every style became a deep
  scoop, and the warp region, clamped to the still, pinned its border through a tip near the
  image edge. Fixed: rotation acts from 0.55 (full at 0.95) of the height — the supratip takes up
  the change; the region is no longer clamped. A local CPU renderer (scratch build) was used to
  check each parameter on the synthetic head; regression test `tipRotationTurnsOnlyTheTipNotTheDorsum`.
- Note: on a straight dorsum (no hump, like the owner's) the hump slider makes the dorsum slightly
  concave — physically what taking bone off a straight dorsum does; the styles keep it.

### Owner test of build 24 (Dec 7, 2026)

- The studio works on the phone: profile found (9 points), analysis 2.1 s, still 1536×2048.
- **Display**: the whole helper photo was shown (upper body), the nose ~70 px long — changes hard to
  see. **Fixed (build 25)**: `StudioAnalyzer` finds the head on a 1024-px overview (landmarks, or
  the person mask in profile) and decodes only that region of the JPEG at full resolution
  (`BitmapRegionDecoder`, EXIF rotation/mirror mapped by `StillFraming.rawRect`, tested for all 8
  orientations); the studio fills the photo area with `StillGeometry.focusBox()` (profile: 5.5
  nose lengths tall, tip near the front edge; front/oblique: face mesh box × 1.45). Checked on the
  owner's screenshot photo: brow to neck, nose large.
- **fold 0.86** at "fancy" on the real photo: reproduced locally on the owner's lab crops with
  the real Kotlin pipeline + a CPU renderer — the tip-rotation field compresses the supratip
  region (worst Jacobian just in front of/above the tip), so the global fold guard scales the
  whole edit down 5–15 % at the pronounced preset. Not tuned again: the C2 design replaces the
  profile fields; it needs a local (not whole-edit) fold limit.
- On the owner's real profiles: "pronounced" reads clearly as operated (shorter, tip up, soft
  concave dorsum, no artefacts); "natural" and "moderate" are nearly invisible.

### External review (ChatGPT, via the owner) — assessment

Agreed: the edit moves the existing nose instead of producing a coordinated target shape (six
independent fields; styles are only presets — REVISION_V2 D6 not yet built); a warp cannot create
new shading (that is layer 2, phase D); success = visibly different and natural, not millimetres;
the generative refiner must be checked against the target silhouette too. Not adopted for now:
full 3D nose-surface reconstruction (research-level from 3–5 phone photos; MediaPipe finds no
profile; FLAME/BFM are non-commercial) — a shared parametric target across views instead. The
suggested style cards (straight / soft concave / reduced projection / defined tip) use clinic
patient photos, which cannot ship; cards will be line art or a preview on the user's own photo.

Proposed C2 (waiting for the owner's OK): "target profile" — fit a parametric curve to the
user's outline (radix → dorsum → supratip → tip → columella → subnasale), a style is a target
curve (limits in the procedure JSON, to be validated by a surgeon), the warp moves the outline
onto the target with a local fold limit, and the result is re-checked with the silhouette
analyzer. Acceptance: four clearly different noses from one profile of the owner, no distortion.

## Handoff for the next session (Dec 7, 2026, evening)

State: phase C1 (photo studio, geometry only) is on `main`; **build 25** (CI run 47904800344)
was sent to the owner and is **not yet tested on the phone**.

1. **Ask the owner about build 25**: is the nose change now visible (face-filling view, head
   decoded at full resolution); is the profile framing right (`PROFILE_*_NOSES` in
   `StillWarpBuilder.focusBox`); the debug line (size · ms · pts · fold).
2. **C2 "target profile" is proposed, waiting for the owner's OK** (design at the end of the
   "External review" section above). Acceptance: four clearly different noses (straight, soft
   concave, reduced projection, defined tip) from one profile photo of the owner, no distortion,
   result re-checked with the silhouette analyzer. Needs a local fold limit (the global fold
   guard cut "fancy" by 5–15 % on real photos). Style cards: line art or a preview on the user's
   own photo — never clinic patient photos.
3. Still open: Selfie Segmenter licence (owner to check the model card in a browser); accuracy
   thresholds (proposal 1.5 % / 4 %); photos of other people (`other-1`, `other-2`).

Tools on this laptop (Android builds only in CI):
- Lab venv: `%USERPROFILE%\nice-labenv` (mediapipe, numpy, pillow, opencv); segmenter model
  cached in `%USERPROFILE%\nice-lab-models`. Lab outputs in `Nice-samples\phase-c\_lab\`
  (`marks.json` = the owner's hand marks; `port\` = crops + masks for `ProfilePortLab`).
- Pure-Kotlin checks: a scratch Gradle project (Kotlin 2.1.21) whose source sets point at
  `face/geometry`, `procedures/api`, `procedures/rhinoplasty` (without `di/`), `face/capture` and
  the pure files of `face/engine` (`FaceFrame`, `deform/DeformationEngine`, `still/StillWarpBuilder`,
  `still/StillFraming`). It was in the session scratchpad: recreate it if gone. A CPU warp renderer
  test there (`RealWarpPreview`) shows the real pipeline on the owner's crops — useful for C2.

## Lab experiment: template noses + re-shading (Dec 7, 2026, laptop session)

Owner idea: instead of free warping, offer a few surgically plausible nose forms built from a 3D
template, placed on the face like a mask, with the photo's shading corrected for the new shape.
Code: `tools/lab/nose_relight/` (lab only, nothing in the app yet).

Done:
- Template: MPFB face (MakeHuman, CC0 assets) subdivided ×2; MediaPipe run on a render of it,
  landmarks ray-cast to 3D (`canon`); hidden inner surfaces (eye sockets, mouth) dropped by a
  visibility ray-cast. Exported from Blender via MCP to `%TEMP%\nose\mpfb_face.npz` (verts,
  tris, canon, canon_tris, quads, vis) — the export was run inline, **not yet a script in git**.
  The MediaPipe canonical mesh was rejected (its nostrils open sideways/forward → dents on the
  alae; `fix_lower_nose.py` / `lower_nose_sdf.py` repair attempts failed, left uncommitted).
- Styles (`nose_styles.py`): 3D deformations in template space (narrowing, hump, tip rotation
  about a pivot behind Sn, projection, domes). Calibrated on published outcome data (sources in
  the docstring): natural = lasting result (NLA +6°), fancy = immediate post-op (+15°).
  Measuring the downloaded figures directly failed (panels ~150 px; silhouette analyzer gave
  NLA ~170°). Reference photos and licences: `Nice-samples\reference-postop\*\sources.tsv`.
- Front (`relight3d.py`): affine + Gaussian-RBF fit of the template to the 468 landmarks,
  z-buffered splat, SH light fitted on the skin, output = warp × blur(clip(S_target/S_current)).
  Nostrils/underside are kept from the photo.
- Profile (`relight_profile.py`): photo outline (segmenter + `accuracy/silhouette.py`) and the
  template's side outline, matched N→Prn→Sn by arc length (similarity + 2D RBF; fit residual
  1.6 px on `me-1/profile-left`); displacement extended past the outline so the background
  follows the tip; same ratio re-shading, faded where the surface is edge-on. Bug fixed: the
  normal orientation must be decided once (a side view has mean n_z ≈ 0).
- Results (owner's photos, not in git): `Nice-samples\phase-c\_lab\relight\clean.jpg` (front),
  `profile_clean.jpg`, `profile_fit.jpg`.

Open:
- Fancy front: faint line on the right sidewall, slightly pinched tip; specular highlights stay
  from the photo. Profile fancy: thin light fringe in front of the tip.
- Style limits need the consulting surgeon (procedure JSON), as for every procedure.
- Port to the app: not decided. Would mean shipping the template (CC0) + a Kotlin/GL renderer;
  needs an owner decision against the C2 "target profile" proposal.

Assumptions: one template for all users (fitted per photo); lighting = 2nd-order SH per channel;
the camera sees the template's +x side in profile (styles are symmetric).

### Owner decision (Dec 7, 2026): the template method replaces C2 "target profile"

The owner accepted the template + re-shading results (front and profile) and chose this method
for the app. Next session (handoff):
1. Write the plan for porting it to the app (phase C2 redefined): template asset (MPFB face,
   CC0) bundled with the app, per-photo fit (front: landmarks + RBF; profile: outline match),
   style deformations from the procedure JSON (no hard-coded limits), splat/normal render and
   SH ratio re-shading on the device (Kotlin; GL or CPU), Roborazzi screenshots, unit tests for
   the fit, deformation and shading maths. Show the plan to the owner before coding.
2. Put the MPFB → `mpfb_face.npz` export into git as a Blender script (it was run inline via
   MCP; the transcript of the Dec 7 laptop session has the code). The template's 3D landmarks
   come from MediaPipe on a render of it, ray-cast to the mesh; `vis` from a 7-direction
   visibility ray-cast.
3. Fix the known artefacts (front fancy: sidewall line, pinched tip; profile fancy: light
   fringe in front of the tip). Build 25 is still untested on the phone — ask the owner.

## Phase C2 — template method in the app (Dec 7, 2026)

Plan (approved by the owner, CPU first; GPU only if the phone measures > ~3 s): 0) lab prep,
1) pure-Kotlin core, 2) CPU render + re-shading, 3) studio integration, 4) tests, 5) build 26.

### Done

- **Step 0 (lab)**: `mpfb_template.py` (reproducible MPFB template: render → MediaPipe → ray-cast →
  crop, subdivision ×2, visibility; output identical to the Dec 7 export), `template_asset.py` →
  `face/engine/src/main/assets/nose_template.bin` (v2: visible surface 36 726 vertices, 465/468
  usable landmarks, side outline; 879 KB). Styles in template space (identical output). Artefact
  fixes: C1-smooth narrowing profile (the slope jump made crease lines and the pinched tip),
  brightness-only ratio (no colour casts), profile ratio only inside the person (no light fringe).
  The rejected canonical-mesh `blender_template.py` was removed.
- **Steps 1–2 (core)**: `:face:geometry/template` (see ARCHITECTURE → Template method);
  `TemplateDeformable` + `RhinoplastyTemplate` (all shape constants in `rhinoplasty.json`
  `template_*`). Presets = the lab's calibrated styles (natural / semi / fancy).
- **Port check** on the owner's photos (`TemplateRelightLab` vs the lab, off git): mean
  difference 0.3–0.4 grey levels, p95 1. Laptop timings (JVM, warm): analysis ≈ 1.2 s per still,
  edit ≈ 0.3 s per value change (after: faster blur, binned RBF, light fit on every 2nd pixel).
- **Step 3 (studio)**: `StillTemplateEditor` (engine) fits once per view and edits per value
  change (latest values when the job gets the lock; same values not recomputed); `PhotoPatch`
  drawn over the still; grid warp only as a fallback; debug line shows `tpl` / `edit` ms.
- Tests: fits, image operations, splat, SH, rhinoplasty template (meaning, symmetry, locality,
  clamping, parity with the lab); screenshots now use the template method on the synthetic stills.

### Open (C2)

- Owner test of build 26 on the phone: is the edit natural on front / oblique / profile; `tpl` and
  `edit` times (if `edit` is well above ~1 s, show the previous result while dragging or move the
  render to GPU).
- Build 25 (face-filling view) was never confirmed on the phone; build 26 includes it.
- Oblique view uses the front fit unchanged (not checked on real photos yet).
- Style limits still need the consulting surgeon (procedure JSON).
- The old 3D fields (`Rhinoplasty.displacements`, `RhinoplastyProfile`) are now only the fallback;
  remove once the template method has proven itself on the phone.

### Assumptions (C2)

- The template code lives in `:face:geometry/template` (not a new `:face:template` module as
  planned): it is pure face math like the rest of `:face:geometry`; no new module wiring.
- One template for every user; processing at the lab's scale (front: N–Sn = 162.6 px, profile:
  N–Prn = 136.3 px) so every lab constant transfers; full resolution only in the final composite.
- Skin erosion for the light fit = 0.087 nose lengths (the lab used 1.2 % of the image size; same
  value on the lab photo). The lab now matches the app (profile light fit inside the outline).
- `tip_projection` presets are now positive (tip slightly forward, counteracting rotation, as
  calibrated in the lab); domes = tip refinement × 0.03 mm.

### Owner test of build 26 (Dec 8, 2026): the template method is not good enough

- On the phone (no glasses; one earlier try with glasses was "terrible" — frames sit on the
  bridge): the change reads as a smeared, pinkish nose, not an operated one; profile change
  barely visible. Times: `tpl` 2.8–3.3 s, `edit` 1.2–1.9 s front, 3.1 s profile.
- Conclusion: moving and re-shading the photo's own pixels cannot create the new highlights,
  shading and texture an operated nose needs — the method's ceiling, not a tuning issue. Speed
  work on it is stopped. Capture should ask the user to remove glasses (open).

## Phase D probe — hosted image model (Dec 8, 2026, laptop session)

Provider: GapGPT (`https://api.gapgpt.ir/v1`, OpenAI-compatible `images/edits` with mask; Gemini
models answer on the same endpoint). Key with limited credit (1.5 USD) from the owner, stored in
`%USERPROFILE%\.nice\image_api_key` (never in git); **ask the owner to revoke it after the tests**.
Owner consented to sending crops of his own photos. Script: `tools/lab/realism/ai_probe.py`
(crop, mask = template change grown by `NICE_MASK_GROW`, guide = `NICE_GUIDE`, ECC alignment of
the output outside the mask, feathered composite only inside the mask). Outputs (not in git):
`Nice-samples/phase-c/_lab/port_c2` (first round) and `port_d` (bold round).

Results on `me-1/front` and `me-1/profile-left`:
- Unguided (photo + mask + text): front looks real but is "the same nose, smaller"; profile
  barely changes.
- Guided by the template (template result + mask + "make it real"): the shape follows our
  geometry. Owner: front still reads as the old nose made smaller (fleshy tip, same nostrils and
  columella); profile looks operated but too conservative for "fancy".
- Round 2: lab style `bold` (concave bridge, tip up 25°, stronger narrowing) + prompts naming
  the operated look (dorsal aesthetic lines, tip-defining points, narrow columella, thin rims):
  - `gpt-image-2`: best — follows the bold profile line, front looks operated; loses the nasal
    mole and smooths the nose skin a little. ~0.06 USD per image (1024, medium).
  - `gemini-3-pro-image-preview`: keeps the mole, natural; tip still a bit round, a specular dot.
    ~0.17 USD per image.
  - `gemini-2.5-flash-image`: ignores the bold profile (reverts to conservative); hard white
    highlight line in front. ~0.04 USD.
  - `gpt-image-1-mini` is retired at the provider.
- Spent ≈ 0.65 USD (estimate from token usage; one profile pair was repeated after I overwrote
  raw outputs by mistake).

## Handoff for the next session (Dec 8, 2026)

1. **Ask the owner** (questions were open when the session ended): which front / profile result
   is closest to what he wants; should `bold` replace the current fancy preset; does he approve
   `gpt-image-2` as the phase D model; does he have (or want proposed) a VPS in Iran for the relay.
2. **If approved, write the phase D plan** (REVISION_V2 §8, show it before coding): sliders keep
   the template preview; a "make it real" action sends one request (mid-face crop + template
   result as guide + mask) through our relay (auth, per-user quota, provider fallback, no image
   storage; key never in the APK); output aligned and composited only inside the mask;
   consent text (processing abroad by a third party); cache results; landmark check.
3. Quality work for D: keep moles / skin detail (tighter mask, prompt, or restore high-frequency
   detail from the original outside the reshaped area); mask must cover the old outline in
   profile (faint ghost seen once); test 10–20 more of the owner's photos per view and style.
4. Capture: glasses check / instruction.
5. Template method stays as the instant preview and the guide; the old C1 fields remain the
   fallback. Untracked `tools/lab/nose_relight/fix_lower_nose.py`, `lower_nose_sdf.py` are the
   rejected canonical-mesh repairs (can be deleted).

## Phase D probe, round 3 — guides with the target's own light (Dec 8, 2026, laptop session)

Owner feedback on round 2: profile outlines were right, but the light on the tip still showed the
old fleshy nose (the ratio re-shading keeps the photo's shading); `gpt-image-2` profile "fancy"
was very bad; front `gemini-3-pro` (extra highlight dot) and `gpt-image-2` both had a good form.
Owner idea: send the target nose's curvature as colour gradients (a normal map) with the photo.

Code (lab only): `nose_relight/guides.py` + `NICE_GUIDES=1` in `relight3d.py` / `relight_profile.py`
write `lit_<view>_<style>.png` (nose re-lit: smooth skin colour × target SH diffuse ×
photo detail + Blinn-Phong specular on dorsum and tip only) and `nrm_<view>_<style>.png` (target
normals as RGB). `ai_probe.py` modes `L` (lit guide), `N` (original + normal map as a 2nd
`image[]`), `LN` (lit guide + normal map); `NICE_EXTRA` names the 2nd image. Outputs (not in
git): `Nice-samples/phase-c/_lab/port_e` (`res_front.png`, `res_profile.png`).

Style fix (owner spotted it): a dark horizontal groove along the alae / lobule in profile came from
the template deformation itself — the dorsum and tip narrowing used a band profile (peak at
u = 0.5, zero at u = 1) that folded the side wall. Replaced in `nose_styles.py` by smooth,
fold-free squeezes x → x(1 − k g(t) e^(−(u/a)²)), cut to zero beyond the nose. **Not yet ported
to Kotlin** (`TemplateStyles` / `RhinoplastyTemplate` still have the fold; the lab-vs-app parity
check will differ until it is).

Results (`bold`, `me-1`, quality medium):
- `gpt-image-2` **N (photo + normal map) is the best in both views**: front narrower bridge with a
  clean highlight, more refined tip; profile refined, slightly upturned tip, straight bridge,
  looks operated. L and LN (lit guide as the edited image) fall back toward the old nose (front
  almost unchanged; profile smaller but round tip).
- `gemini-3-pro` N front: ignores the normal map (old nose, extra shine). Profile call failed
  (empty answers twice, then a Cloudflare error page); not retried.
- Problem: in profile N the eye changed — the mask (from the lit guide's difference) included a
  template artefact near the eye. The mask must come from the nose region only (nose_weight).
- Cost this round ≈ 0.53 USD (6 × gpt-image-2 ≈ 0.36, 1 × gemini-3-pro ≈ 0.17; failed calls
  probably free). Key credit left ≈ 0.3 USD of 1.5.

Next: mask from the nose region only; port the fold-free narrowing to Kotlin; try N on
natural / semi and on 3–5 more owner photos; then the phase D plan with `gpt-image-2` + normal
map as the request format (owner decision pending).

### Round 4 (Dec 8, 2026, same session)

- Edit mask from the nose only (`msk_<view>_<style>.png` = template nose area at the current and
  the target placement; `NICE_MASK`): the eye no longer changes in profile N.
- Second photo set (`port_f`: `me-1/front (2).jpg`, `profile-right.jpg`): front bold N good,
  consistent with the first photo. Profile-right not run: the key's credit ran out
  (`pre_consume_token_quota_failed`). **Ask the owner to revoke / top up the key.**
- `semi` vs `bold` (N, gpt-image-2): visibly graded on front; in profile semi is a bit fuller.
- Sheets: `_lab/round4_bold.png`, `_lab/round4_semi.png`. Cost ≈ 0.24 USD (4 successful calls).
- Fold-free narrowing ported to the app: `RhinoplastyTemplate` dorsum / tip squeeze
  r(u) = share · exp((ref² − u²) / a²), cut beyond the nose; constants in `rhinoplasty.json`
  (`template_dorsum_reference|width|cut_*`, `template_tip_reference|width|cut_*`, tip band
  0.72–0.98 soft 0.25); lab `nose_styles.squeeze` identical. Dorsal width share now holds exactly
  at the reference half width (0.5); tip share at the lobule centre. New test: no fold at max values.

### Round 5 (Dec 8, 2026, same session; new key with 1.5 USD from the owner)

Owner feedback on round 4: profile N semi ≈ N bold in size (should be two distinct forms); front
N semi clearly WIDER than the original; the guide's dorsal reflection misleads the model (crooked
nose); the guide's front dorsum is a knife edge in places (profile fine).

Template fixes (lab `nose_styles.py` = app `RhinoplastyTemplate`, constants in `rhinoplasty.json`):
- Knife edge: squeezing the dorsum hardest on the midline (height unchanged) sharpened the ridge.
  New ridge factor (1 − e^−(u/ridge)²)/(1 − e^−(ref/ridge)²), ridge 0.25 for dorsum and tip: the
  rounded top stays, the side walls move in (like osteotomies). Tip share now at u = 0.5 too.
- Waist above the tip: dorsum and tip bands overlap at the supratip and their shares added up;
  now blended: (w_d·dorsum + w_t·tip) / (1 + w_d·w_t).
- Lab `bold` tip refinement 0.30 → 0.22. Tests: new rounded-top test; lab reference regenerated.

Image model: new mode `W` = the template-reshaped photo (`py_<view>_<style>.png`, outline and width
already right, no added highlights) + normal map, nose-only mask. Result (`_lab/round5.png`):
front W semi is narrower than the original (N semi was wider) and both W noses are straight;
profile W bold is smaller and more upturned than W semi (gap still moderate — the semi preset
itself is mild). **W replaces N as the request format.** Cost ≈ 0.25 USD; credit left ≈ 1.25.

### Round 6 — cost and crop test (Dec 8, 2026; W mode, bold, me-1)

- `quality=low`: output tokens 196 vs 1756 (medium), ~9× fewer. But the model follows the template
  less: front comes out wider and rounder (close to the original), profile rounder. Not acceptable
  for the result the user pays attention to.
- Input tokens: 2048 for two images regardless of their size (the 512 normal map counted like a
  1024 one), so input cost cannot be cut by shrinking the images.
- Offline detail transfer (`NICE_DETAIL`, edge-aware high-pass ratio from the sent photo): no
  artefacts after the edge fix, but it mostly softens; the model's own texture is already fine.
  Kept in the probe, not planned for the app for now.
- Crop (`NICE_CROP`, crop side / nose region): 2.2 good; 1.6 at medium — profile acceptable,
  front shifts colour (paler, grey) and gets a wide, flat bridge (less face context); 1.3 at low —
  front bridge wide and flat, profile ghost line. **Keep 2.2** (maybe 1.9–2.0 later).
- Mask margin now follows the nose size, not the crop (a tight crop had thinned it → ghost line).
- Conclusion: cost per result stays ~ one medium call; savings must come from the app flow (one
  call per "make it real", cache per values, sliders on the local template preview).

### Front-view proportions (Dec 8, 2026, lab only — not yet in the app)

Owner: front width must follow principled norms, alar thickness and columella must be defined,
changes not conservative, semi vs fancy clearly different. Lab `nose_styles.py`:
- Styles natural / semi / fancy (fancy = the former lab "bold"; "bold" removed). New keys:
  `alar_ic` (target alar width / inner-canthal distance: 1.06 / 0.98 / 0.90 — classic norm ≈ 1.0),
  `thick` (alar lobule thinning: ramp u 0.5 → 1.0, back to zero at 1.5; rows t 0.84–1.02 soft
  0.16), `colu` (columella narrowing: u < 0.2–0.45, rows t 0.95–1.08). Values are proposals for
  the consulting surgeon.
- `alar_ic_ratio(lm)`: landmarks 129 / 358 (checked on the photo: the outer alar edge) over
  133 / 362. Owner `me-1`: 1.242. `resolve(style, ratio, canon)` solves the base share (bisection)
  so the deformed canonical alar points reach the target after the whole deformation (the tip
  squeeze and thinning pull on the alar row too); clamped to [0, 0.35]. Profile reads the front
  landmarks from the export dir.
- Fold check (owner ratio, all styles): min dx'/dx 0.70 / 0.56 / 0.37 (> 0, no fold).
- Sheets: `_lab/front_styles5.png` (template), `port_e/styles_photo.png` (reshaped photo).
Next: owner look → W calls for the three styles (front) → port to the app (new parameters
`alar_thickness_reduction`, `columella_narrowing`, alar target ratio; strings, JSON, tests).

### Profile targets (Dec 8, 2026, lab only)

Owner: natural changed too little in profile and the tip never moved towards the face. Cause:
profile amounts were fixed (hump mm, rotation °) and `proj` was POSITIVE (tip forward) in every
preset. New `tools/lab/nose_relight/profile_targets.py`: per-photo solve (bisection, 3 passes)
of rot / proj / hump for targets measured on the photo outline (G, N, K, Prn, Cm, Sn, Ls):
- nasolabial angle Cm–Sn–Ls: natural 100 / semi 105 / fancy 110, with a minimum rotation
  3 / 6 / 10° (an already turned-up tip is not turned more); counts rotation only.
- Simons ratio Sn–Prn : Sn–Ls (norm ≈ 1.0): 1.42 / 1.32 / 1.22 via `proj` (negative = back).
- dorsal line (K above N–Prn, share of N–Prn): 0 / −0.008 / −0.02.
Owner `me-1/profile-left`: NLA 103°, Simons 1.60, hump 5.8 %, nasofrontal 154° (not targeted yet).
Solved: natural rot 3°, proj −2.6 mm, hump 3.2 mm; semi 6°, −4.6, 3.2; fancy 10°, −6.0 (limit;
Simons reaches 1.29 instead of 1.22), 3.3 (template millimetres).
Deformation changes (lab): deprojection (proj < 0) moves the whole lobule (t 0.86 ± 0.2, u < 0.9)
back and fades to zero at the subnasale (columella shortens), and the dorsum follows in
proportion to t (else the hump term dug ~8 mm into the upper bridge → grey patches).
Solved values go to `profile_params.json` in the export dir; the front script uses them. Order:
front (landmarks) → profile → front. Sheet: `port_e/styles_photo.png`.

### Generalisation test 1: a second nose (Dec 8, 2026, lab only, no API call)

Owner: continue only if the method works for other people, not just a fit to his nose. Test photo:
`reference-postop/commons/1rhinoplastybefore.jpg` (CC BY-SA 3.0, male, before treatment, near
profile, eyes covered; no front view) → `_lab/port_g`. Not sent to any API (third-party face).
Findings:
1. Framing: the tip was ~10 px from the image edge; the outline code treats edge points as the
   frame and cut the face line (Sn not found). Works after padding the photo. **App: capture must
   keep a margin around the face, or pad before the outline analysis.** (Lab: padded test file.)
2. Hump point K landed next to the tip on a nose without a clear hump → `profile_targets.hump_point`
   searches only 25–75 % of N–Prn.
3. Overshoot: his Simons ratio (1.35) was already below the natural target (1.42) and the solver
   pushed the tip FORWARD (+0.9 mm). Targets are now one-sided (`PROJ_RANGE` upper bound 0).
Measured: NLA 107°, Simons 1.35, hump 1 %, columella-lobular angle 42°, lobule : columella 0.65.
Solved: natural rot 3° / proj 0 / hump 0.3 mm; semi 6° / −1.0 / 0.7; fancy 10° / −3.2 / 1.4 —
smaller changes than the owner's (1.60, 5.8 %), as intended. Owner's values unchanged by the
fixes. Sheet: `port_g/styles_profile.png`. Still needed: 3–5 consenting people (front + profile).
- **Owner correction (Dec 8):** tip augmentation is normal (e.g. Filipino noses); a style is a target
  nose with aesthetic proportions and each photo moves towards it in either direction. The
  one-sided projection was wrong; the real bug was that "natural" (Simons 1.42) was a halfway value,
  not an aesthetic target. Now every target is two-sided and aesthetic: Simons 1.15 / 1.08 / 1.00,
  NLA 102 / 106 / 110 (male; women ≈ +5°), line 0 / −0.008 / −0.02, `min_rot` removed. Ranges are
  only technical template limits (rot −10…25°, proj −6…+4 mm, hump −3…8 mm, alar base −15…35 %);
  `solve` reports hits. Second nose: natural rot −4.4° (tip down: NLA 107 > 102), proj −3.0 mm …
  fancy −6.0 (limit). Owner: proj −6.0 (limit) in ALL three styles → profiles nearly identical.
  Sheet `_lab/two_noses_profile.png`. Open decision for the owner (see conversation).
- **Owner decision (Dec 8): option 2** — one shared projection target for all styles (Simons 1.05);
  styles differ in style features (rotation 102/106/110°, dorsal line 0/−0.008/−0.02, tip
  definition `defn` 0.3/0.6/1.0); the nostril is a correctness range shared by all.
- Tip definition in profile (`defn`): around the tip the lobule is pulled back in proportion to the
  smoothed height distance from Prn (slope 0.25 at defn 1) → supratip break + flatter infratip.
- Nostril in profile: `profile_targets.nostril` — dark area inside the face (eroded person mask:
  the shadow under the tip touches the outline, the nostril does not), threshold adapted to the
  darkest part (soft light). Visible height ⊥ columella line / N–Prn: owner 0.168 (a little tip
  shadow included), second nose 0.081. Range 0.05–0.09 (2–4 mm show on ~45 mm), solved with `rim`
  (alar rim down/up, ±3 mm, ala only u 0.45–1.05) jointly with the other targets.
- Folds in the side view (triangle orientation in (z, y), side-facing only): ~200 → ~40 (owner, rim
  and deprojection both at their limits) / 0–7 (second nose). Fixes: rim fade 1.0–1.35 and ramp
  on the ala only; deprojection lobule width 0.3 in t; dorsum-follow lateral fade smooth
  (exp(−(u/1.4)²)) — a steep fade tucked the ala into the alar groove.
- Background pulled into the new nose (notch between columella and lip) is inpainted from the skin
  around it in the profile warp. Sheets `_lab/tip_nostril.png`, `_lab/two_noses_profile2.png`.
- **Owner correction 2 (Dec 8):** option 2 was misread — three distinct target noses are required.
  Restored per-style Simons 1.15 / 1.08 / 1.00. Projection limit raised to −8 mm (~10 small
  side-view flips at −8, 46 at −10). `profile_targets.grade`: solve every style without the limit
  first; if one is beyond it, scale all styles' projection change by the same factor, so the
  styles stay distinct and ordered. The Simons change is measured along the original Sn→Prn
  direction (signed; the distance is not monotone once the tip passes Sn). Owner: 1.16 / 1.10 / 1.02
  (scale 0.97); second nose: targets reached exactly.
- **Tip roundness in profile: NOT solved.** Measured as the radius of the outline circle within
  12 % of N–Prn around Prn (÷ original N–Prn) on the guides: owner 0.325 → 0.20–0.25, second nose
  0.223 → 0.23–0.30 (rounder), not in style order. Solving `defn` for a radius target failed
  (predictor unreliable, `defn` runs to its limits). Causes: `defn` acts at the template's
  original tip height, the tip moves with rotation; the warp smooths the outline. Radius solve
  switched off (fixed defn 0.3 / 0.6 / 1.0). Proposal: edit the tip outline directly in 2D (replace
  the arc around Prn by one of the target radius, tangent to the outline outside it) and add that
  displacement to the warp field.
- Owner test photo `_lab/port_h` (close crop of a female profile): no brow and no upper lip — the
  nasion is above the frame (N landed mid-dorsum) and Ls fell on the padding; full test not
  possible. The app's capture must include brow to chin.

### Generalisation test 3 (Dec 8, 2026): owner's photo of a large nose (`_lab/port_i`, no API)

Male profile, big dorsal hump, drooping tip, black background, "BEFORE" label; face cut by the
right frame edge (padding there made a false edge — pad only sides the face does not touch).
- Point detection fine except Ls: the outline's Ls landed on the lower lip. New
  `profile_targets.lip_point`: most forward point 8–38 % of N–Prn below Sn (owner and Commons
  noses unchanged). Simons 1.12 → 3.30 (short upper lip, very large nose).
- Measured: NLA 118°, Simons 3.30, hump 8.7 %, nostril show 0.238 (range 0.05–0.09).
- Problems found:
  1. Rotation went the wrong way: NLA 118 > target, so the tip was rotated DOWN (−10°, limit) on a
     visibly drooping tip. The NLA from Cm–Sn–Ls is unreliable here (short lip, Cm on the round
     lobule). Needs a sturdier columella / lip tangent (line fits, not single points) and a
     plausibility check.
  2. Projection wanted 12–14 mm → graded by 0.57 (all three styles stay distinct, as designed).
  3. Nostril show stays 0.24 (rim at its 3 mm limit).
  4. Tip radius 0.19 → 0.25–0.28: the tip gets ROUNDER (confirms: tip roundness not solved).
  5. An orange stripe across the upper dorsum in all styles (re-shading where ~4 mm hump comes off).
Sheet: `port_i/styles_profile.png`.

### Fix round on three profiles (Dec 8, 2026; owner `port_e`, third `port_i`, fourth `port_j`)

Owner: drop the Commons nose (`port_g`); test on his own photo, the third and a fourth (male,
facing right, blue background; `_lab/port_j`, padded on the right only).
1. **Nasolabial angle** from lines: columella = line fitted to the outline Sn→Cm (ends trimmed),
   lip = chord Sn→Ls (a fit followed the notch under Sn on the fourth photo). Owner 103 → 95°
   (tip now rotates UP 8 / 13 / 18°), third 118 → 105–110°, fourth 88° (up 14 / 18 / 23°).
   Outside 70–140° the angle is not trusted and the tip is not rotated (`NLA_PLAUSIBLE`). The
   third nose's "droop" is the lobule's shape, not the columella angle.
2. **Tip roundness on the 2D outline** (`tip2d.py`): after the main edit, lines are fitted to the
   outline on the bridge side (10–24 % of N–Prn from the tip) and the lobule underside (5–13 %);
   the arc between them becomes a fillet; its radius is solved (bisection) so the test's measure
   (circle fitted within 12 % of N–Prn around the tip, ÷ original N–Prn) reaches the style's
   `tip_r` 0.20 / 0.16 / 0.12. The outline change spreads to nearby pixels (Gaussian, faded) and is
   composed into the warp (image, normals, masks). Planned on the outline: owner 0.249 → 0.20 /
   0.16 / 0.141; third 0.30 → 0.20 / 0.19 / 0.19 (side lines limit the fillet); fourth 0.21 →
   0.19 / 0.16 / 0.12. Visually: tips clearly more defined on all three (`_lab/three_profiles.png`).
   Re-segmenting the guide images to re-measure is noisy (Prn moves, fails on the fourth). The
   old `defn` solve is off.
3. **Orange stripe** on the dorsum: guides clip the shading ratio to 0.8–1.25 (was 0.6–1.7); the
   port-check path keeps 0.6–1.7.
Open: a light halo along the moved dorsum outline on the fourth photo (old outline just outside the
new one; inside the model's mask); none of the lab profile work is in the app yet.
- **Owner (Dec 8): tips moved too far back.** Cause: Simons alone (lip-dependent; a short lip
  inflates it). Now projection targets the **Goode ratio** (tip's perpendicular distance from the
  N–Ac line ÷ N–Prn, norm 0.55–0.60): natural 0.60 / semi 0.58 / fancy 0.56. Ac (alar crease) =
  template landmark 358 placed by the outline fit, refined to the darkest valley nearby
  (`alar_crease`; checked visually on three photos, `_lab/ac_check.png`). Measured Goode: owner
  0.685, third 0.608, fourth 0.625. Simons only checks the direction when plausible (0.6–2.2);
  third (3.3) ignored. Clinical cap 4 mm back / 3 mm forward (real, via an average N–Prn of 47 mm),
  styles graded proportionally within it. Projection now: owner −2.5 / −3.0 / −3.4 template mm
  (was −5.4…−8), third +0.1 / −1.8 / −3.4, fourth −1.0 / −1.7 / −2.1. Sheet
  `_lab/three_profiles_goode.png`. Note: the third nose's natural still rotates the tip DOWN 8.6°
  (its NLA 110° > 102°).
- Natural NLA is a range 95–110° (`nla_range`): inside it the tip is not rotated (third nose no
  longer rotated down; owner 0.9°, fourth +7.3° from 88°).
- Model round 7 (W, gpt-image-2, medium) on the OWNER's profile only, three styles
  (`_lab/round7_owner.png`): photographic, graded natural → semi → fancy, tips less bulbous; natural
  tip still a bit round. Sending the third / fourth photos (other people's faces) to the external
  API was **blocked by the permission system** — needs the owner's explicit permission rule or
  consenting subjects. Spent ≈ 0.2 USD; key credit left ≈ 0.65 USD.

## Handoff for the next session (Dec 8, 2026, evening)

State: all profile/front proportion work is **lab only** (`tools/lab/nose_relight/`:
`nose_styles.py`, `profile_targets.py`, `tip2d.py`, `guides.py`, `relight_profile.py`,
`relight3d.py`; `tools/lab/realism/ai_probe.py`). The app has only the fold-free dorsum/tip
squeeze + rounded ridge + supratip blend (in `RhinoplastyTemplate`, CI green, build 34).
Owner rule (important): **each style is a target nose with aesthetic proportions; two-sided;
three clearly distinct styles; never halfway values; never one shared target.**
Test set: owner `_lab/port_e` (front + profile), third `_lab/port_i`, fourth `_lab/port_j`
(profile only; padded where the face does not touch the frame). Order of runs per set: front →
profile → front (profile writes `profile_params.json`). Env: `NICE_EXPORT=<dir> NICE_GUIDES=1
NICE_SPEC=0.8 NICE_SPEC_POWER=60`; model calls: `NICE_GUIDE=py_{view}_<style>.png
NICE_EXTRA=nrm_{view}_<style>.png NICE_MASK=msk_{view}_<style>.png NICE_MASK_GROW=0.03`, mode W.
Targets (proposals, consulting surgeon to confirm): front alar width / inner-canthal 1.06 / 0.98 /
0.90, dorsum 10/20/30 %, alar thinning 8/18/22 %, columella 8/16/25 %; profile Goode 0.60 / 0.58 /
0.56 (Simons only as a direction check), NLA 95–110 (range) / 106 / 110, dorsal line 0 / −0.008 /
−0.02, tip radius 0.20 / 0.16 / 0.12 (2D fillet, own proposal), nostril show 0.05–0.09 (all styles).
Next steps:
1. Owner: look at `_lab/round7_owner.png`; decide on sending other faces (permission rule) or get
   consenting subjects for front + profile.
2. Remaining artefacts: halo along a moved dorsum outline (fourth); jagged nostril edge (third);
   alar rim often at its 3 mm limit (owner, third); radius measure on re-segmented images noisy.
3. Port the lab method to the app (phase D plan, show the owner first): per-photo measurement
   (profile outline points, Ac, nostril, NLA lines, Goode), per-style targets in `rhinoplasty.json`,
   solver, 2D tip fillet, guide rendering (warp + normal map + nose mask), the relay for
   gpt-image-2 (key never in the APK), capture margin brow-to-chin, unit tests per measure.
4. Revoke / top up the GapGPT key when the tests are done (two keys were pasted in chat).

### Fifth profile (Dec 8, 2026, local only): smiling, mouth open (`_lab/port_k`)

Owner asked to send another internet photo (other person's face) to the image model; not sent
(same permission block; trying again with another face would sidestep it). Processed locally.
- The outline's Sn landed inside the open mouth (on the teeth) → `subnasale_point`: keep the
  outline's Sn unless it lies > 35 % of N–Prn from Cm; then the sharpest concave corner within 30 %
  after Cm. Applied before the template fit in `relight_profile.py`. Other photos unchanged (a pure
  corner rule moved Sn onto the columella on the fourth photo, so it is only the fallback).
- Measured: NLA 116° (the smile pulls the lip back → NLA inflated), Simons 5.7 (ignored), Goode
  0.634, hump 11 %. The tip is rotated slightly DOWN in all styles because of the inflated NLA.
  **Capture must ask for a neutral, closed mouth** (lip measures are unreliable when smiling).
Sheet of all four local profiles: `_lab/four_profiles.png`.

## Nose library — fixed 3D noses instead of per-photo solving (Dec 9, 2026, laptop session)

**Owner decision (Dec 9):** no per-person solver. A small library of ready-made nose forms (female + male,
styles natural / semi / fancy), the user picks one; the app scales / rotates it to the face (nasion + face size)
and composites it, with light and colour matched from the photo. Generative image model optional/later
(photos must not leave the device without consent). Forms are 3D (Blender) so front, profile and oblique agree.

Base heads: Meshy text-to-3D, mesh only (`tools/lab/nose_library/gen_heads.py`, `meshy.py`; key in user env
var `MESHY_API_KEY`, never printed). Round 1: 8 heads, 160 credits (1090 → 930 left; monthly reset 2027-01-03).
Meshy cannot tell "natural" from "fancy" — the styles are made by editing one head's nose in Blender.

Files (outside git): `Documents\Nice-samples\nose_library\` — `ref_man_natural.glb` (= man_4_v3w),
`ref_man_fancy.glb` (= man_4_v3; a newer forward-tip version `man_4_v1_fwd` was approved but not swapped in),
`ref_woman_fancy.glb` (= woman_1_v5), `ref_woman_natural.glb` (= woman_3_v3). Contact sheets `cmp_*.png`.
Edits are x/y/z displacement fields with smooth weights (nasion → tip linear ramp keeps the dorsum shape;
profile-only edits change y,z; front-only edits change x only — checked numerically each time).

Owner's taste, learned: tip narrower than the dorsum but dorsum width uniform from the radix to near the tip;
tip a little forward, NOT raised (raising the tip was rejected); a very slight concave dorsum is wanted, no
hump (fix = smooth Hermite between A near the nasion and B above the tip, slope only increasing); alae
opened slightly wider in front view and the lateral crus next to the tip must open with them (a 10 % change
was "not visible", 17 % + extended upward weight worked, `man_4_v6w` stronger, not yet judged).

Open: men's fancy tip-forward swap; alar opening on women's fancy; semi style for both sexes; male natural
v6w judgement; decide the procedure JSON / asset format (GLB of the nose region only, not the whole head);
render-and-composite lab test on the owner's photos (pose from MediaPipe, SH light fit, skin grain);
removal of the old nose in profile (background fill) is the main risk.

### Library nose on the owner's photos — geometric only (Dec 9, 2026, laptop session)
`tools/lab/nose_library/apply_profile.py` + `apply_front.py` (+ `glbio.py`, a minimal GLB reader). No generative
image model: the photo's own pixels are moved by a displacement field and nothing is synthesised.
- Profile: mesh midline silhouette N → Prn → Sn (front-most z per height), similarity on N/Sn (scale = the owner's
  N–Sn length), arc-length match of both halves to the photo outline, Gaussian RBF with zero anchors, inverted
  (`relight.invert`), `cv2.remap`. Outline from the existing segmentation/silhouette code.
- Front: nose half-width per height from the mesh (height field minus its blur, connected component), same uniform
  scale, horizontal displacement of seven nose-edge landmark pairs (RBF sigma 0.28 L, lam 0.05, zero anchors).
- Results on me-1 (front + profile-right) for `ref_man_natural` and `ref_man_fancy` in
  `Nice-samples/nose_apply/` (`SHEET_men.jpg`). Colours of untouched areas are unchanged (mean diff < 2/255).
- Open: no re-shading yet (tip light is the old nose's); width follows the N–Sn length scale, so alae narrow by
  ~30 % on the owner (face-width scale would give ~17 %) — owner to judge; vertical tip position in front not
  edited; oblique views not done; only me-1 tested.
- Re-lighting added (`relight_nose.py`): library head normals splatted into the photo, SH light fitted on the skin
  around the nose (nose excluded), then only a low-frequency brightness retarget inside the nose (brightness-only
  factor 0.8–1.25, masked by nose component, dark parts and the eroded person mask). Tried first: full re-render
  (smooth colour × SH shading × detail + specular) — looked plastic, with orange/blue blotches and a silhouette halo,
  so it was dropped. Outputs: `Nice-samples/nose_apply/{front,profile-right}__ref_man_{natural,fancy}.jpg` (final),
  `*__warp_only.jpg` (without light), `SHEET_lit.jpg` (comparison).
- Repaint v2 (owner: the old light/dark texture reads as the wrong volume): `relight_nose.relight` now discards the old
  shading in the nose — colour = smooth skin colour of the surroundings, shading = new shape's diffuse term (ambient +
  one light, first-order fit), pulled to its median by a contrast factor (1.0 / 0.6 / 0.3 / 0.0), only fine grain
  (sigma 0.012 L) put back. Outputs `*__c{contrast}.jpg`, `*__shade_preview.jpg`, `SHEET_paint_{natural,fancy}.jpg`.
  Default `*.jpg` = contrast 0.6. Owner to pick the contrast.
- Flat-colour method (owner's idea, `relight_nose.flat_paint`): one skin colour (median of photo / lighting over the skin
  around the nose) over the whole nose, then a lighting layer rendered from the 3D model with the photo's light
  (first-order fit on the skin; Lambert + height-field ambient occlusion + cast-shadow march along the light + weak
  Blinn-Phong) multiplied on it, photo grain put back. Outputs `*__flat_colour.jpg`, `*__flat_shading.jpg`,
  `*__flat.jpg`, `SHEET_flat_{natural,fancy}.jpg`. Fitted light on me-1: front from above (x -0.18, y -0.91, z 0.36),
  profile from above-front-right. Open: front nose a bit darker/browner than the face; shadow floor 0.6 of cheek median.
- **Decision (Dec 9, owner): library nose + AI finish.** Pure geometric repaint (flat colour / intrinsic variants) cannot get
  natural skin, so the 3D-library warp (outline + width) is combined with the old phase-D hosted-model finish.
  `relight_nose.export_ai` writes `ai_<model>/{view}.jpg` (warped photo), `kt_{view}_guide.png`, `msk_{view}.png`
  (library nose + old nostril/lobule hull, grown), `nrm_{view}.png` (target normals); `ai_probe.py` mode **M**
  (gpt-image-2, image = warped photo, 2nd image = normal map, mask only; ECC alignment + feathered composite).
  Run: `NICE_GUIDE="kt_{view}_guide.png" NICE_MASK="msk_{view}.png" NICE_EXTRA="nrm_{view}.png" NICE_MASK_GROW=0.015 NICE_TAG=_natural python -I tools/lab/realism/ai_probe.py <ai_dir> front M gpt-image-2 medium`.
  Test (me-1/front, ref_man_natural, 1 call ≈ 0.06 USD, owner's own photo, consent as of Dec 8/9): natural nose with its own
  nostrils, no old nostril darkness, outside-mask diff ≈ 0.07/255 (eyes/forehead). Mole on the nose lost (as in round 2).
  Not yet: profile run, fancy model, other photos. The key must be revoked / topped up (see Phase D probe notes).
  Round 2 (same day): mode M also run on me-1/profile-right (natural) and on ref_man_fancy front + profile (3 calls ≈ 0.18 USD).
  Sheet `Nice-samples/nose_apply/SHEET_ai_all.jpg`. Profile results: outline exactly the library's, skin natural, but the nostril
  opening under the tip is mostly lost (smooth underside); front fancy slimmer/more refined than natural.
  **Round 2 fix (owner: profile tip/underside did not follow the warp, fancy front was "in between"):** root cause = the
  mask and normal map came from the splat's hole-filled coverage, 8–18 px (mean 11) in front of the warped photo's outline,
  and the mask was grown ~13 px, so photo and normals disagreed and the model averaged. Fixed: the nose silhouette now comes
  from the mesh vertices (closed, holes filled), clipped to the warped photo's own silhouette (+2 px), grown only ~3 px
  (`export_ai(grow=0.015, inside=…)`; measured model-vs-photo front-most x: +11.3 → −0.4 px). Prompt `M2` restores the
  "keep EXACTLY the outline / do not make it rounder or more like the old nose" wording of the old `W` mode.
  Result (profile natural): front-most outline of the AI result vs the warp: max 4 px (was 25 px), mean 1.1 px. Front fancy now
  clearly slimmer with tip-defining highlights. `export_ai` also writes `ai_<model>_B/` (guide = the flat colour × light
  render) but that render still has rim lines / patches (`flat_paint` cover hull not finished) — not used yet.
  Cost: 2 calls ≈ 0.12 USD. Sheet `Nice-samples/nose_apply/SHEET_ai_r2.jpg`.

## App: nose library + AI finish (Dec 10, 2026, laptop session; owner accepted the lab result and asked for it in the app)

Done:
- Four library noses as small assets (`face/engine/src/main/assets/noselib/`, built by
  `tools/lab/nose_library/export_app_assets.py`: outline, widths, front/side normal maps).
- Studio front + profile: gender + natural/fancy, instant on-device warp (`:face:geometry/library`, port of
  `apply_profile.py` / `apply_front.py`), button "make it real" → `NoseLibraryEditor` + `ImageEditor`
  (GapGPT `gpt-image-2`, prompt = lab mode M2, in assets), composite inside the nose mask with a translation
  alignment. Consent dialog before the first send. Three-quarter view keeps the phase C2 template method.
- Settings: API key field (DataStore on the phone; never in the APK or repo). `INTERNET` permission added.
- Profile capture: yaw window from 55° (was 65°), wider pitch/roll, no iris distance check from the side,
  detection flicker no longer restarts the blind hold, manual shutter button on profile views, gallery profiles
  accepted from 35° towards the right side.
- New launcher icon and home hero from the owner's artwork.

Assumptions: the owner's request overrides REVISION_V2 §8's relay server for this limited-key test build (the
key is the user's own, typed on the phone). Open: relay server for real users; the rest of the new UI mockup
(clinics, profile screens, before/after slider); women's noses untested on a real face; the Kotlin warp and
composite are only unit-tested (no side-by-side check against the lab yet); costs per image ≈ 0.06 USD.

### Owner test of build 47 (Dec 10): turned heads
- Profile not fully sideways → the AI result was worse than the quick preview (the 90° normal map does not fit the
  photo). Reproduced on `me-1/profile-right (2)` (landmarker yaw 62°; full profiles detect no face): sending only the
  warped photo with a retouch prompt (lab mode R) kept the preview's shape; the normal-map request changed it
  (2 calls). App: a face found in a profile still → retouch-only request (`prompt_retouch.txt`, no normals) + a note.
- With a result, the user can switch between AI and quick preview.
- Front: the library nose ignored head tilt (always vertical). The front fit now works along / across the nose axis
  (nasion → subnasale): warp, normal-map placement and normal directions lean with the head.
- Open: library noses rendered at the photo's real yaw (several angles) would let turned profiles use the 3D map.

## Roadmap — first app fixes (owner, Dec 10, 2026; not started)
1. Library noses rendered from several yaw angles (e.g. 70 / 80 / 90 deg), picked by the measured head yaw, so turned profiles get a matching outline and normal map.

## PWA test build (Dec 10, 2026)
`pwa/` — web port of the library flow for iPhone testing (front + profile, draggable nasion/subnasale in profile, AI step with the key kept in localStorage). MediaPipe web from jsdelivr; models and noses copied into `pwa/assets/` (git-ignored). Served over the home Wi-Fi: `py pwa/serve.py` (repo is private, so no GitHub Pages). Checked in a desktop browser on me-1 front + profile; the AI request is untested from the PWA.

## Roadmap — profile nose points (owner, Dec 10, 2026; recorded only, not started)
Problem: on busy backgrounds, head tilted up or a sloped forehead, the nasion lands up on the forehead (outline-only
search finds no clear hollow).
1. Eye / mouth anchors to limit the nasion and subnasale search (candidate: MediaPipe Pose Landmarker, Apache 2.0;
   first test it on 2–3 of the owner's profiles incl. one looking up — Face Landmarker finds no full profile).
2. PWA: segment a head crop (second pass) as Android does.
3. Android: draggable nasion / subnasale handles like the PWA.

## Image model cost test (Dec 10, 2026; me-1/front, same inputs; cost from GapGPT billing usage)
gpt-image-2 medium 7.1 c (app today) · gpt-image-2 low 2.4 c (good, slightly warmer) · gpt-image-2.6-flare low 4.3 c ·
gapgpt/qwen-image-2.1 0.5 c: with the normal map it painted the map onto the face (unusable); **retouch-only (preview +
mask, prompt R, no normal map) was very good**, closest to the preview's shape and skin tone. gemini-3.1-flash-lite-image
is not served on images/edits. One photo only — check profile and fancy before switching. Sheet:
`Nice-samples/nose_apply/modeltest/models.jpg`.
- qwen-image-2.1 with a **shaded guide** (the normal map turned into skin-coloured light/shadow on the preview, single image, prompt R; script idea: base skin colour × Lambert(normals) × fine grain, 85 % in the mask): follows the 3D form with correct skin colour, 0.5 c. One front photo only; not yet in the app/PWA.
- Shaded guide + nostrils darkened from the model (the two notches in the lower edge of `<id>_front.png`'s alpha, painted with the person's own nostril colour): qwen places the nostrils exactly there. Front only so far (script was a scratch test; to be ported with the shaded guide).
- PWA now uses this flow (qwen-image-2.1, shaded guide, nostril masks in pwa/assets/noselib/*_nostrils.png, `response_format=b64_json` because the image URL host sends no CORS header). Tested end to end on me-1 front; deployed to gh-pages.
- PWA: after the model's answer, its broad colour / brightness is matched to the preview (matchColour, ~0.18 nose lengths, nostrils excluded) — the front nose had come out darker / greyer than the face. Light direction of the shaded guide is still fixed (could be read from the photo).

## Handoff for the next session (Dec 11, 2026) — read this first
State:
- Android app: build 48 delivered (library noses + gpt-image-2, API key in Settings, turned-head and head-tilt fixes). main = 59321de.
- PWA (iPhone test): live at https://danial954.github.io/nice/ (branch gh-pages; repo is public now). Source in `pwa/`
  (qwen-image-2.1 ≈ 0.5 c, shaded 3D guide + nostrils, colour matching). Deploy = copy pwa files into a clone of
  gh-pages and push. Owner: profile results very good; front colour mismatch just fixed, waiting for their test.
- NOT committed on main: `pwa/`, `tools/lab/nose_library/replace_front.py`, PROGRESS.md, .gitignore.
Open / roadmap (owner order): (1) library noses at several yaw angles; (2) eye / mouth anchors for profile points;
(3) bring the qwen flow to the Android app (not asked yet); light direction of the shaded guide from the photo.
The owner is near their usage limit: keep token use low. Ask them to revoke the API keys shared in chat.

### Dec 11, later: live-preview direction, front replace method, profile anchors (PWA, not deployed)
- Owner wants a Snapchat-like live preview for front / three-quarter (changes REVISION_V2 "no live
  simulation"); AI retouch only on the shutter button. Full profile stays photo + qwen.
- Agreed method (owner's idea): shrink the old nose, erase it with surrounding skin, draw the library
  nose over it. Step 1 done on still photos in `pwa/app.js` (front preview, light side from cheeks).
  Checked on f01: natural and clean; nostrils / tip definition still weak without the AI pass.
- Profile: nasion / subnasale now anchored on eye and mouth landmarks (`anchoredPoints`); correct on
  4 of the owner's profile photos. Falls back to the old guess when no face is found.
- Next: owner tests; then live camera; three-quarter needs library renders at several yaw angles.
  No nose segmentation model yet: the erased area comes from landmarks (check on a hooked nose).

### Dec 11, evening: live preview built (PWA, not deployed)
- `pwa/live.js` (WebGL2 + MediaPipe video mode): erases the nose with skin sampled from cheeks / brow,
  draws the 3D library nose with shading and nostrils, follows head pose; fades out near profile.
  Meshes from `tools/lab/nose_library/export_live_mesh.py` (~7k triangles, ~130 KB each).
- Shutter button: current frame + mask go to the existing qwen retouch. Profile tab unchanged.
- Checked only with still photos in the desktop browser; FPS and real camera untested (needs HTTPS
  on the phone). Weak: nose looks flat / pasted without the AI pass; in three-quarter a bit of the
  old tip can show over the background. qwen call on a live capture untested.

## Handoff for the next session (Dec 11, 2026, night) — read this first
Owner rejected the current live preview (`pwa/live.js`: two layers, painted skin, looks pasted).
Work with low token use; owner is paying from credits.
Proposed next method (owner's idea + Claude's two changes; confirm with the owner before building):
1. One continuous surface: the nose region of the MediaPipe 478-point face mesh is deformed into the
   library nose shape (per-nose targets prepared offline in Blender, boundary vertices unchanged).
2. Texture = the person's own camera pixels carried along with the vertices (no painted skin).
3. Shader applies only the lighting difference (shade of new normal / shade of old normal).
4. Full profile stays photo + qwen. Known risks: big hooked noses (MediaPipe flattens the hump),
   background stretch in three-quarter.
Reusable from `live.js`: camera loop, landmarker, pose, shutter -> qwen capture. Nothing deployed or
committed. Local test: copy `pwa/` to the scratchpad and serve on 127.0.0.1 via `.claude/launch.json`.

### Dec 11, night: live preview v2 — one deformed surface (PWA, deployed to gh-pages)
- `pwa/live.js` rewritten (owner approved the method): the nose area of the MediaPipe mesh (subdivided
  16x) is reshaped towards the library nose (depth map built in the browser from `*_mesh.bin`, no new
  Blender targets), textured with the person's own pixels, plus a softened lighting difference.
  No painted skin, no drawn nostrils; the `*_nostrils.png` assets are no longer used by the preview.
- Checked on the owner's still photos (front + both three-quarter): seamless and natural, a clear step
  up from v1. Small light spot at the nostril edge in three-quarter. Real camera / phone FPS untested.
- Open: owner tests on the phone (needs deploy to gh-pages); hooked noses; qwen on a live capture.

- Owner rejected using the face texture. Test APK "Nice 3D" (branch `livetest`, folder `livetest/`, CI
  workflow livetest.yml): camera + only the library mesh as a shaded 3D form, sliders for size, width,
  height, depth. Waiting for the owner's verdict on placement and shape.

## Dec 13, 2026 — back to the photo flow (PWA)
- Owner dropped the live-camera direction: the PWA's photo flow (library nose warp + qwen retouch) is the product again; the live button is hidden (`live.js` kept).
- Profile subnasale: `columellaJunction` — deepest corner behind the line from the tip to the front-most upper-lip point (used with and without face landmarks).
- Upper lip: the profile warp field now fades to zero below the subnasale (0.12 L) with dense zero-move anchors on the lip; the AI mask is cut 0.05 L below the subnasale; prompt says never touch the lips. Measured: lip displacement 0.02–0.03 L → 0.
- Not tested: the qwen call itself (needs the owner's key in the page settings). Deployed to gh-pages (ecc58c4).

## Dec 24, 2026 — live lip lens (web page, `/lips/`)
- Owner rejected the A4 consultation sheet and asked to return to a live effect. Four Gemini lip edits showed that a plain lens (3D warp + light, no network) comes close to them on stills, so **no distillation for lips**; this differs from REVISION_V2 §4 and applies to lips only.
- Built `pwa/lips/`: MediaPipe tasks-vision 1.5.0 (self-hosted) + own WebGL2 engine, in a worker. Three shapes (natural, heart, Russian), volume slider, hold-to-compare, photo, before/after close-up, 15 s video. The camera picture stays on the phone. No syringe amounts are shown: volume is not calibrated against real injections.
- Checked in Chrome on the laptop with synthetic faces (one woman moving with an open mouth, one man at rest): teeth untouched, up to 26° head turn, jitter made by the lens 0.01 grey levels (0.03 in dim light), camera denied / no face / no-worker mode, photo and MP4 export. 21 fps on the laptop (GeForce GT 740M): tracking 41 ms, drawing 1–5 ms.
- **Not tested:** any real phone, iPhone/Safari, real smiles and speech, lipstick, a hand in front of the mouth, darker skin.
- Tools: `tools/lab/lip_lens/` — `build_patch.py` (geometry), `puppet.py` (moving test face), `run_page.mjs` + `bench.js` (page tests in headless Chrome), `fetch_vendor.mjs` (library files, git-ignored on `main`), `simple_lens.py` / `try_photos.py` (still-photo study).
- Open: owner's phone test (`/lips/?stats` shows speed); then tune strength and colour, and decide on the native Android version with the same shaders.

### Dec 24, evening: owner's phone test, thin lips
- Owner's phone (Android, Chrome): works, no trouble while the lips move; 16–19 fps, tracking 49–59 ms on the CPU, drawing 1.5 ms. The tracker is the bottleneck.
- Owner asked whether small lips get a sensible result and proposed a minimum target form instead of one factor for all lips. Done: each style in `SHAPES` is a form (lip heights along the mouth, cm on an average-size face). A thin lip grows towards it, a full one gets the style's least growth, and growth is capped at 62 % of the own height or 3.4 mm.
- The true lip line is now read from the picture (`findEdge`), because the landmark model draws thin lips 0.3–0.7 mm too full on the synthetic thin face. Where lip and skin look alike it stays with the landmarks.
- At full volume: thin synthetic lip 4.6 / 5.7 mm (upper / lower) +2.5…3.5 mm; full lip 7.2 / 10.5 mm +1.9…3.1 mm. For scale: a clinical study with 1.6–1.8 mL on average reports about 1.1 mm (upper) and 0.9 mm (lower) more projection at week 8, and one example patient gained 0.7 / 1.1 mm of height (PMC8078114). So "high" goes well beyond one ordinary session; still no syringe amounts in the page.
- The page declares its dark colours so a browser-forced dark theme no longer recolours the buttons.
- Open: speed on the phone (`?stats` now also shows the time of both processors on the first visit); real thin-lipped people; the push (forward projection) is not adapted to thin lips.

### Dec 24, night: owner's limit test (pressed, stretched lips) and graded bands
- Owner pushed the lens with lips pressed together and asked whether an injection would look like that. Answer: not exactly. Pressed lips are not a lip at rest, "high" is beyond one session, and two things were defects: a thin line along the mouth line, and too much growth near the corners.
- Owner proposed stretching the lip in lip-shaped bands by different amounts. Correct: the old field gave 36 % of the growth to the 13–25 % of the lip next to the mouth line (upper lip, middle: 2.9 times the average stretch there), which washed that line out. Now the body of the lip opens most and the bands at the mouth line and the outer line least (`BODY = 0.7` in `build_patch.py`; `debug: 4` in `bench.js` paints the bands).
- Also new: growth fades to the corners (`BODY` curve in `engine.js`); the true mouth line of closed lips is read from the picture (it sits 0.2–0.6 mm, in the owner's stretched mouth up to 1.1 mm, off the landmarks); look and light run through the closed mouth line without a break; the heart shape no longer ends in a point below.
- The before/after picture carried the "Nice" mark twice when the face was close; fixed.
- Checked on four faces x three shapes, a blurred frame, an open mouth, and still / dim jitter (0.01 / 0.04 grey levels).
- Open: next to a moustache the upper lip line cannot be told from the skin by colour, so there the lens still follows the landmarks, which sit a little too high; lips pressed together are not detected or announced.

### Dec 24, late: overdone "high", thin lips, faster picture
- Owner: "high" is still too little and must be exaggerated; thin lips still change too little; start on speed; next stage: separate sliders for the upper and the lower lip.
- Each style now has two forms (`PLAIN` at slider 60, `BOLD` at 100, in `engine.js`). Medium is the full amount of the version before; high is far beyond any single treatment on purpose. At high: thin synthetic lip 4.4 / 6.1 mm +6 / +6.5…8 mm, full lip 6.9 / 11 mm +5…6 / +5…7.5 mm, owner's lip 4.6 / 7.7 mm +6…7 / +6…8 mm. At medium thin lips gain about 3 mm on each lip (before: 1.5…2).
- The upper lip may take 44 % of the skin between nose and lip, measured on the person; the squeeze is spread evenly up to the nose base, so the skin never folds. The growth curve along the lip is smooth between the landmarks (Catmull-Rom).
- Speed: tracking is the bottleneck, so `lanes.js` runs two or three trackers side by side in own workers; every frame is still drawn with its own landmarks. The page tries GPU1, GPU2, CPU2, CPU3 on the first visit, stops at the first that keeps up with the camera, and remembers it (`?plan=CPU2` forces one, `?stats` shows the frame rate of each).
- Measured on the laptop (two cores): one tracker 21–25 fps, two on the graphics chip every camera frame (25–30). Alternating trackers add no shake: 0.04 grey levels with one and with two; error in motion 1.88 px against 1.89 px for one tracker at half the rate.
- Owner's phone (Dec 24): 28–30 of 29–30 camera frames, settled on two trackers on the processor (`CPU2`); GPU1 gave 9, GPU2 15. Heat and battery with several trackers are still open.

### Dec 24, night: each lip its own volume; lipstick tried in the lab
- A small button beside the volume slider splits it into "upper lip" and "lower lip"; closing it puts both on their mean. The engine takes `volume` (upper) and `volumeLow` (lower; the same when left out); growth, forward push, gloss and texture are now worked out per lip.
- From the owner's screenshots: (1) at high volume the lip's fine lines were stretched into long stripes → fine texture steps back as a lip grows (`uCalm`); (2) the dark shadow under a full lower lip was taken for lip (read 17.2 mm, now 15.4) → where the brightness falls into a valley, the lip ends on the way down.
- Shake unchanged: 0.04 (still) and 0.09 (dim) grey levels.
- Lipstick is in the page (owner approved the form): bare (the start), own colour, nude, rose, red, wine, and a gloss button; colours and strengths are in `pwa/lips/looks.js`. A gentle contour (darker outer line and corners, lighter body) comes with every lipstick. Gloss is a highlight from the measured light on the rolled lip, broken by the creases. The page starts bare because lipstick alone makes a lip look fuller.
- With a strong colour two old flaws showed: the landmark filter fell behind a quickly moving mouth (paint on the teeth, a bare strip below the lower lip) → One Euro `beta` 1.1 → 5, which follows like no filter and adds no shake (0.03–0.04 still, 0.09 dim, 0.12 dim with two trackers, same as before); and an unpainted thread at the mouth corners → paint covers the whole fold of closed lips. With an open mouth, paint near the inner line stays off pale and dark places (teeth, mouth).
- Owner's second lipstick test (phone): good overall, but in quick speech the lipstick still fell a little behind, and its colour and texture sometimes blinked with hardly any movement. Both were reproduced with a new clip (`puppet.py ... talk`: four openings a second, then lips that part by 1–2 mm; true lip positions known) and `trace.py`:
  - Behind: MediaPipe smooths a single face over time, so quick speech reached the lens only 76 % open and 20 ms late. `track.js` hands it a clock that runs 10,000 times faster, which switches that smoothing off; the lens' own filter now has a dead zone for noise and a second filter for the head pose (`calmHead`). Opening 111 %, 5 ms, error at the lower lip 6.8 → 2.7 px. Shake: still 0.04 (same), dim room 0.14 (was 0.12).
  - Blinking: the cover hung on the colour of single pixels and on "mouth closed", so the inner rim switched between painted and bare. Now the lip lines decide, the paint reaches a little past the mouth line, and only teeth and the dark of the mouth stay bare. Jumps of the cover over 15 %: 702 → 318 in speech, 78 → 48 with barely moving lips; the inner rim of the lower lip wanders 3 % (speech) and 1.5 % (rest) instead of 12 % and 9 %. Real teeth checked on the owner's own picture.
  - Left: the outer edge still wanders by a pixel or two with the landmarks, and a blurred camera frame in dim light has no sharp lip line to follow.
- Owner's third lipstick test (phone; the fix below was tested afterwards and found good, «خوب بود»): a strip of the upper lip stayed bare, mostly with the face raised, and still some blinking.
  - Bare strip: with a raised face the landmarks sit well inside the upper lip, and the correction from the picture was capped at 10 % and gave up next to stubble. `upperEdge()` now follows the step in colour (redness drops, brightness rises) from one side of the lip to the other, wherever the landmarks are. Checked on seven pictures against a line read off with a ruler, with landmarks as found, 25 % too low and 25 % too high: mean error 0.55 / 1.15 / 0.54 mm (before 0.93 / 1.74 / 1.72); the 1.15 is mostly one rebuilt picture with the landmarks 25 % too low, where the line is still missed. A sudden drop of the landmarks is made good in about half a second. The lower lip may move further too (up to 35 %) where the picture is clear.
  - Blinking: the shade at the mouth line was kept or flattened depending on "mouth closed", which flips when the lips part by a millimetre. It no longer depends on it, and that value is eased. Inner rim of the upper lip on the owner's own face: 21 → 6 % in speech, 15.5 → 7.5 % with barely moving lips; changes over 15 % from one frame to the next 5.3 → 2.6 % and 0.9 → 0.3 % of places. Shake unchanged.
  - Test pictures: the owner's screenshots with the red taken off again (kept off git); clips "up<degrees>" in `puppet.py`; `off`, `dump` in `bench.js`.

### Dec 24, late night: chin in the lens
- Two tabs, «لب» and «چانه». The chin has three forms (natural, slim, square) and a slider; both areas show at the same time, with lipstick. The page starts with the person's own chin; the first tap on «چانه» sets it to medium and advises to turn the head, because a chin shows best from the side. With the chin tab open the picture moves up so that the controls do not cover the chin.
- A first draft with guessed amounts was thrown out after the owner asked for a fresh, professional start. The forms now rest on measurements:
  - 33 people, 4 mL each: +3.75 mm projection and +6.3 cc after one month, 3.3 mm after three (PMC12310882). Medium, natural form, on the canonical face: 3.7 mm and 6.1 cc. High is about 2.4 times that, on purpose.
  - Volume divided by projection says the change is spread over about 17 cm² (ours: 16.5); a published 3D scan (PMC12811921, fig. 12) shows it as a wide crescent. Hence several injection sites, not one bump. In published profile photos the front of the chin becomes flat and its lower edge comes forward too.
  - Width: a man's chin about as wide as his mouth, a woman's as the space between the inner corners of the eyes (PMC11452099). Hence slim and square.
- Target form: only the height of the chin is adapted to the person (a short chin gains more length). The landmark model reports nearly the same projection for everybody when seen from the front, so the push forward is the same for all.
- Checked by eye before/after: two synthetic faces, the owner, two published patients (one with a full beard); front, raised, turned up to 64–67°, dim light, open mouth, with lips and red gloss.
- Against the published version: drawing 4.1–4.3 → 4.5–4.8 ms on the laptop; shake with lips alone the same (0.05 still, 0.14 dim), with the chin at full 0.08 and 0.26 grey levels. Photo, before/after, video and `worker=0` work.
- `chin_check.mjs` + `chin_map.py`: forms as numbers and as a scanner-like map; `node --test tools/lab/lip_lens/chin.test.mjs`: seven tests.
- **Not good yet / not tested:** never on a phone; with the head raised the change is small and hard to see; no longer shadow on the neck under a stronger chin; a textured background right beside the chin bends a little at high; at high the outline of a turned chin has a deep fold below the lip; the fuller *lips* at high stick out past the outline on heads turned about 40° (old, not from the chin). The match with real results is by measured amounts and by eye, not yet side by side on the same patient.
- Published on Dec 24, 2026 at https://danial954.github.io/nice/lips/ after the owner's yes (`gh-pages` 60e2657). Owner's phone test the same night: "does not look bad"; 29–30 of 30 frames with the chin on (25 of 25 at first), for a moment 22 while the controls are used.
  - Measured on the owner's before/after picture (scale estimated; **a three-quarter view, not a profile**, as the owner pointed out; the turn is not known, the tracker finds no face in the crop): the outline of the chin moved 5.3 mm in the picture, which is 6–7.5 mm forward for a turn of 65–45°, so probably above the middle of the slider; lower lip 0.1 mm; jaw outline and stubble clean. How far the chin stands behind the lip cannot be judged from this view. Weak point, same view before and after: the fold below the lip went from 1.3 to 4.7 mm behind the chin, which makes the chin a little round; it should fill more.
  - Idea: in a full profile the picture does show how far the person's own chin stands back from the lip, so the push could become a target form too once the head has been turned.
- Second round after the owner's phone test ("the effect jumps away when I turn further"; agreed that the fold should be fixed):
  - Jumping: reproduced with clips made from the owner's three-quarter photos, turning to about 75 degrees (`turn<degrees>` in `puppet.py`). The tracker dropped 12–25 of 120 pictures and the look was cut off in the same picture; the chin also faded from 60 degrees. Now unsure landmarks are kept, gaps are bridged and the chin stays up to profile: pictures with less than 90 % of the chin 36 and 57 → 0. In the running page the face is there in 93 % instead of 65 % of the moments beyond 45 degrees. No false faces after the face left the picture or was covered (synthetic tests).
  - Fold: a first fix looked right in the model's profile but changed nothing on the owner's four three-quarter photos, because the outline runs below the corner of the mouth there. Two more sites there, amounts searched on the real outlines. Hollow below the lip at medium, before → old → new: 3.2 → 4.5 → 3.3, 1.8 → 2.6 → 1.9, 1.4 → 2.3 → 2.0, 1.0 → 1.9 → 1.4 mm; at high 5.9 → 4.6, 4.3 → 3.3, 3.4 → 2.9, 3.6 → 2.5 mm. Lower lip 0.2 mm (0.5 at high). Medium, natural form: 3.7 mm, 6.7 cc, 18 cm².
  - Drawing time and shake as before; photo, before/after, video, `worker=0` checked again. Eight tests.
  - Not good yet: near the profile the lips and lipstick still fade out (their landmarks are up to 1 cm off there); at high the hollow still gets about 1–1.5 mm deeper; turning tested on clips made from photos, not on a real moving head.
  - Published at the same address on Dec 24, 2026 (`gh-pages` 9e3a9fa). Second phone test: good; the owner asked for the next area and for smaller controls.

### Dec 24: controls no longer cover the face
- The picture used to fill the screen behind the controls, which took 46 % of the height on a phone (412 x 780 with the browser's bars): mouth and chin lay under them. My test pictures had been square and the test screen too tall, so it did not show.
- Now the picture stands above the controls (32 %), so the face is in the middle of what is free. Lipstick has its own tab, so every tab has two short rows of the same height; upper and lower lip share one row. A touch on the picture or on the handle hides everything but the shutter row. On a phone held sideways the controls stand beside the picture.
- Tested at 412 x 780, 360 x 600 and 780 x 360 with an upright 720 x 1280 camera, with the worker and `worker=0`: photo, before/after, video, hiding. Published with the cheeks (see below).

### Dec 24: cheeks in the lens
- Fourth tab «گونه»: natural, high, angular, and a slider. Works together with lips, lipstick and chin; starts with the person's own cheeks, the first tap sets medium.
- Rests on measurements: a full treatment is 3.3 mL a side, spread over cheekbone, front and the hollow below (pivotal trial of VYC-20L, FDA P110033); a scanner counted 2.8 mL more a side after one month and 3.3 mL after three (PMC10521772). Ours at medium, on the canonical face: natural 3.3, high 3.7, angular 2.8 cc a side, 2.3–3.2 mm at the highest place; the end of the slider is 2.4 to 2.5 times the volume, on purpose. **No publication found that gives the mm**, so the height follows from volume and area. Where a cheek stands out most in women and in men: PMC9764947, PMC11452099.
- Target form: the width at the cheekbones against the jaw differs between people in the landmarks (1.20–1.30) and sets how much the bone in front of the ear gains. How far a cheek stands forward the model reports nearly the same for everybody, so that amount is the same for all.
- Found while looking at pictures: a first version gave horns at the outline at high (gentler slopes now, with a test); on half-turned heads the nose grew wide with the far cheek (three tries: a margin along its ridge, a sharp edge, now a share that grows from the nose's outline to the cheek's); a small edge beside the eye where the patch ended (goes on to the temple and fades out now).
- Checked by eye: twelve clips made from photos (women and men, one with a full beard; front, three-quarter both ways, raised), and turning from 32 to 49 degrees. Dim light only by numbers. Lips and chin give the same picture as before (at most 4 of 255 levels in single points). Drawing 4.5 ms lips, 4.7 with chin, 4.8 with cheeks, 5.5 with all. Shake 0.02 still, 0.08 dim. Photo, before/after (now shows the cheeks), video, `worker=0`, 412 x 780 and 360 x 600. 18 tests.
- **Not good yet / not tested:** never on a phone; seen straight from the front medium is a small change (it is in real treatments too), it shows in a three-quarter view; beyond about 45 degrees the far cheek hides behind the nose and little is to be seen; the lower lids stay as they are, so a tear trough is not filled; no side by side with a real before/after of the same patient.
- Published together with the new controls at the same address on Dec 24, 2026 after the owner's yes (`gh-pages` a4a0fd1). Owner's phone test the same day: good.

### Dec 24: jawline in the lens
- Fifth tab «فک»: natural, fine («ظریف»), angular, and a slider. Works together with lips, lipstick, cheeks and chin; starts with the person's own jaw, the first tap sets medium.
- Rests on measurements: a full treatment of the jawline took 6.2 mL on both sides (156 people, PMC11565862), and a 3D scanner counted 6.0 mL more after six months (PMC11634383), placed before and behind the jowl and at the angle; for a masculine jaw 7.1 mL made the face 5.0 mm wider from angle to angle (24 people, PMC13490759). Ours at medium, on the canonical face: natural 2.7, fine 2.7, angular 4.3 cc a side; the angular one 2.0 mm wider a side (real 2.5 with 3.5 cc). The end of the slider is 2.5 times the volume, for angular 2: overdone any further it looked swollen, not sharp.
- Target form: how wide the jaw is against the face differs between people in the landmarks (0.77–0.83) and sets how much the angle gains.
- Warp and light alone did not make the line clear: what does is the darker skin right below the edge. The lens now darkens it when the jaw stands out further. Its colour is measured on the test photos (skin gets redder in shade), **its strength is chosen by eye**. First tries were grey, spotty, and half a centimetre too low.
- Also fixed on the way: on turned heads the far side of the head was drawn over the front of the chin and left a faint edge there (chin tab, old error).
- Checked by eye: twelve clips made from photos (women and men, stubble and full beard; front, three-quarter both ways, raised), all areas together at medium and high. Lips give exactly the same picture as before, cheeks too except for that edge. Drawing 4.2 ms lips, 5.5 jaw, 5.5 chin with cheeks, 7.0 all together (laptop). Shake at full 0.03 grey levels still, 0.23 in dim light. Photo, before/after, video, `worker=0`, 412 x 780 and 360 x 600 work. 11 new tests, 29 in all.
- **Not good yet / not tested:** never on a phone; seen from the front natural at medium is a small change; the shade does not know where the lamp stands; a hanging jowl or a double chin does not get smaller (filler only adds, and nobody with one is among the test pictures); a full beard hides nearly all of it; a jaw outline against a patterned wall bends the pattern a little at high; all areas at high at once leave a dark dent beside the chin.
- Published at the same address on Dec 24, 2026 after the owner's yes (`gh-pages` f6fea0f), all 28 files compared with the live page. Open: the phone test.

### Dec 24: light on the cheeks
- The owner asked to show the volume of the cheeks better with shading that follows the light. Measured on nine test photos: the brightness of real cheeks mostly varies 2 to 5 times as much as the light the lens worked with said, usually in the direction it said. Cause: the fit dropped shaded places as if they were beard, and pulled towards flat light.
- Now the cheeks have their own fit, which comes closer (mostly 1 to 2 times), a warm shade below the cheekbone, a faint gleam above it, and a limit so that high does not look painted (the first try did: like concealer below the eyes).
- **Not only measured:** some light from above and in front is always taken for granted, because in flat light nothing would show. There the lens shows more shading than the room would; so does the gleam, set by eye.
- Looked at on nine clips (light from the side, dim, raised head, beard, turned). Lips, chin and jaw give exactly the same picture as before; shake in still and dim pictures the same, in speech 0.81 instead of 0.69 grey levels at full; drawing time the same. 30 tests.
- **Not good yet / not tested:** never on a phone; medium on natural is still a small change from the front; the shade cannot tell a dark blush or a cast shadow from the light's side.
- Found while looking at turned heads: a thin line on the wall beside the far cheek (faint in the published lens, stronger with the new shade). The light now ends sooner on a cheek turned from the camera.
- Published together with the next step, with the owner's yes.

### Dec 24: the camera moved back ("fish eye")
- The owner asked to remove the fish-eye look of the phone, and for every new idea first the processing load. It is perspective, not the lens: their photos were taken from 25 to 28 cm (24 mm equivalent).
- The first try (an ellipsoid with a bump for the nose) was rejected by the owner, rightly: it took away only about a fifth of the error. Exact depth up to the rim was nearer to the truth but tore ears and jaw on real photos.
- Now: the depth of the person's own landmarks, a soft rim, and the outline of the head stays while what is in front of it draws together; before, the middle stayed and the rim was pushed over the background. Shown as from 1 m.
- Checked with `camera_check.py` on 4 whole heads, 6 poses, 25 and 35 cm (48 pictures): error in the face 1.2 -> 0.4 mm from the front, 1.1 -> 0.4 turned by 35 to 50 degrees; nose 1.3 -> 0.5; ears 8.4 -> 5.0. If a phone's angle of view is 10 % off the guess, about 40 to 45 % of the error stays instead of 35 to 38.
- Load on the laptop: 0.2 ms more a picture at most, less than the measurement varies (lips 4.4 -> 4.6 ms, all areas 6.2 -> 6.4). Shake at rest 0.03 grey levels, in dim light 0.2.
- Button "از دور" beside "قبل", on from the start. Off: lips, chin and jaw pixel for pixel as before. 36 tests; photo, before/after, video and `worker=0` walked through at 412 x 780 and 360 x 600.
- **Not good yet / not tested:** never on a phone (speed, shake with a hand-held phone); ears are only partly put right, a camera that close has not seen their hidden parts; a straight line right behind the head bends a little; the distance is a guess, and in a cut-off picture a worse one.
- Published on Dec 24, 2026: the owner asked for it ("do it better if it can be done, then publish the complete version").
- **Rejected on the phone:** very dependent on the distance, a close face badly deformed, and the space around the face bends. Replaced by the next step.

### Dec 24: the close camera, second version (the owner's ball)
- Why the first failed: it was checked at 25 and 35 cm only; it grew without a limit (nose 10 % smaller at 45 cm, 32 % at 20 cm); it shrank the whole head and moved the wall beside it by up to 9 to 11 mm; the error number left out outline and proportions.
- Found on the way: the tracker sees every face lean back by about 5.5 degrees, the chin 1 to 2 cm too far away (four 3D heads and the owner's own photos). And the owner's sample photos are cut: `me-1` is the back camera from 85 to 90 cm, `me-hard` the front camera from about 38 cm, not 25 to 28 cm as written above.
- The owner's ideas, tested before building: a plane that moves towards the face; regions shrinking around their own middle (errors larger); a ball around the lens with the shrinking on the ball itself (right, and chosen). Built with the exact step (sine of the angle instead of the angle), which is simpler as well.
- Held back on purpose: stops before the rim, never stronger than at 32 cm, fades from 30 to 55 degrees of turn and when the face leaves the picture (an eye at the edge was stretched).
- `camera_check.py`, 4 heads from the front: error in the face at 20 cm 1.8 -> 0.9 mm, at 28 cm 1.2 -> 0.5, at 45 cm 0.6 -> 0.2; turned by 38 degrees about 40 % is taken away at 28 and 45 cm, but the worst tenth of the places is no better than before; at 20 cm the tracker finds only one of the four turned heads, with 16 % taken away. The wall beside the head does not move. On the lens itself: a head that comes from 45 to 17 cm before a wall with straight lines keeps its shape, the lines stay straight; under a neck that ends in the picture they still bend.
- The middle of the shrinking is not settled: the owner wants the middle of the picture, I the middle of the face. Off the middle the first is right for a camera moved straight back, but that one sees the face from another side, which moving pixels cannot show: brows and nose go askew (nose 3 to 7 mm). Both are built, with a button for the time being.
- Load on the laptop: no difference that can be measured (lips 4.2 -> 4.4 ms, all areas 6.5 -> 6.5). Shake 0.01 grey levels, in dim light 0.08 (first version 0.03 and 0.2); a still head at 23 cm 0.03, at 17 cm 0.15 (first version 0.30). Off: pixel for pixel as before. 41 tests; photo, before/after, video and `worker=0` walked through at 412 x 780 and 360 x 600.
- Published on Dec 24, 2026 with the owner's yes (both middles, with the button).
- **The owner's law of the balloon:** the same step shrinks the picture on a small ball more than on a big one, step / R, less step / (R + b) because the face is shown from a metre away. The sum of all steps is the formula that was already there (now a test), but the limit `strongest` switched the law off for close faces. Limit moved from 32 to 26 with the owner's yes, in the lens's own measure; with a ruler to the cheeks that is about 27 and 22 cm.
  - On 4 heads at 17 cm the nose is too wide against the face by 28 % in the camera, 17 % with the old limit, 12 % with the new one, 8 % without; error of the whole face 1.40 / 1.38 / 1.64 mm; shake 0.15 / 0.18 / 0.24 grey levels. Without a limit the middle shrinks too much against the rim, which rests.
  - No cost: one number. At rest 0.02, in dim light 0.09; off: pixel for pixel as before. 42 tests. A head turned by 38 degrees at 20 cm gains nothing (one head only, the tracker does not find the others).
- **The sides of the face, and faces beside the middle of the picture** (the owner asked for both):
  - A fault of mine: with the face beside the middle of the picture, the formula moved places the ball had not reached as well, by up to 10 mm, while the rim was held; that pulled the brows askew, above all with the middle of the picture as centre. Now the skin of the ball rests. Error of the shape on 4 heads at 22 and 30 cm: centre face 1.23 -> 1.00 mm (camera 1.85), centre picture 2.20 -> 1.28 (camera 3.05). What was said above against the middle of the picture was partly this fault.
  - The sides (eye to ear, one side, share of the width): camera 12.6 %, held 13.4, free 15.0, truth from 1 m 17.4. So sides that get wider are right, not wrong. The price of free: the wall beside the head moves by up to 8.5 mm (centre face) or 15 mm (centre picture), and a still head at 17 cm shakes with 0.32 grey levels instead of 0.13.
  - Second button for the time being, "کناره ثابت / کناره آزاد", at the owner's wish, published on Dec 24, 2026. Off: pixel for pixel as before; draw time unchanged (4.8 / 4.4 ms, all areas 6.5 / 6.5). Photo, video and `worker=0` walked through again.
- **Settled by the owner on the phone, Dec 24, 2026: middle of the face, sides held.** Both buttons and the other variants are gone; pixel for pixel the same as that choice before (3 clips). 41 tests. Published the same day at the owner's wish.
- **Not good yet / not tested:** no numbers from the phone (frame rate, shake); it takes away about half of the effect, by choice; ears do not grow as they would from afar; the angle of view of the phone is a guess.

### Dec 25: the far cheek on a turned head
- Reported by the owner from the phone, with two pictures (both 38 to 39 degrees in the lens' own measure): turned further than that, the far cheek first gets distorted, then goes flat. Both reproduced, on two turning 3D heads and on photos.
- **Distortion:** the outline was pushed out by up to 8 mm beside the cheekbone (the places of injection add up there, which the old limit did not count) and by nothing a centimetre lower, where the tip of the nose hides the cheek. That step is the knob. **Flat:** one limit for the whole cheek fell from all to nothing between about 40 and 47 degrees; and the light on the cheeks went out for the whole face between 50 and 64 degrees, also on the cheek towards the camera.
- Now each of seven heights has its own limit, 30 % of the cheek that is seen there, tied to its neighbours so that it changes gently (0.08 cm per cm; with 0.2 a small knob was left on the owner's own photo at 37 degrees). The light stays on the cheek towards the camera up to 70 degrees; on the far one it ends as before.
- By numbers, canonical face, end of the slider: steepest bend of the outline from 36 degrees on 0.36 to 0.51 cm per cm -> 0.22 to 0.31; largest jump from one degree to the next 2.0 to 2.5 mm -> 0.7. Five new tests (45 in all); the published version fails these two measures.
- Checked by eye at 24 to 53 degrees (3D heads, man and woman), photos at 26, 37, 39, 43, 47, 60 and 69 degrees, both sides, also with lips, chin, jaw and the camera moved back. From the front as before (at most 6 of 255 levels, end of the slider). Drawing 5.1 -> 5.2 ms on the laptop, less than the measurement varies; shake as before.
- Published on Dec 25, 2026 with the owner's yes (gh-pages cd869b8). Phone test the same day: good («خوب بود»).
- **Not good yet / not tested:** once the nose hides the far cheek (from about 45 degrees) its outline does not change any more: the camera does not see it, so there is nothing to draw. At the end of the slider the far cheek comes out less than before from about 25 degrees on.

### Dec 25: brow lift (tab «ابرو»)
- Chosen by the owner as the next area, with the upper eyelid to follow. Measured results first: 3.3 / 3.9 / 4.4 mm above the inner corner, the middle and the outer corner of the eye long after an endoscopic lift (12 studies, PMC11834984); botulinum toxin under the tail 1.0 mm at the pupil and 4.8 at the outer corner (22 people, PMID 10724275). No published before/after photographs were looked at.
- Three forms: natural lifts the whole brow, long («کشیده») the tail, arched («کمانی») the top. The first two follow these numbers at the middle of the slider (canonical face: 3.4 / 4.0 / 4.4 and 0.0 / 1.2 / 4.4 mm); the arch is a judgement by eye. The end of the slider is overdone on purpose (1.9 times).
- First draft made the brow thicker (its lower edge moved less than the upper one) and lifted 10 to 18 % too much where the places overlap; both fixed.
- By numbers: lids and iris stay within 0.4 mm at the middle and 0.9 at the end of the slider, the outer corner of the eye within 0.6 and 1.2; no jump above 0.45 mm per degree of turn. 11 new tests, 56 in all. Shake 0.02 to 0.03 levels as elsewhere. Drawing on the laptop with all areas 6.1 -> 7.1 ms. With the brows at 0 the picture is the published one, pixel for pixel (one clip, all other areas on).
- Checked by eye: five men and women from the front, half-turned and raised, two 3D heads turning from 24 to 53 degrees, all areas and the camera together; the page at 412 x 780, photo and before/after (the close-up now takes in the brows).
- **Not good yet / not tested:** not on a phone; no glasses and no fringe over the brows (both will bend with the skin); a real blink and raised brows only by numbers; close to the temples the background moves a little at the end of the slider.
- Published on Dec 25, 2026 with the owner's yes (gh-pages bbad74d); good on the phone (owner: «خوب بود»), next is the upper eyelid.

### Dec 25: upper eyelid (tab «پلک»)
- Asked for by the owner after the brow lift. Measured results first: the lid seen between lashes and crease grew from 1.2 to 2.1 mm two weeks after surgery (25 people, PMC13049709) and from 2.35 to 4.09 mm with an extra lifting suture (PMC13697022). So the middle of the slider adds 0.9 to 1.7 mm in the natural form; the end is overdone on purpose (1.9 times).
- Three forms: natural, open («باز», higher along the whole lid) and long («کشیده», highest at the outer corner). Only the natural amount follows the studies; the shapes of all three and the amounts of the other two are judged by eye. No published before/after photographs were looked at.
- The crease is found in the picture. On clear lids it agrees with the eye; hanging lids are recognised and get made skin with a new crease.
- By numbers: 12 new tests, 68 in all. Shake 0.02 to 0.03 levels at the end of the slider (still clips: a visible crease, a hanging lid, very weak light). Drawing time on the laptop: no difference that stands out of the noise (6.7 to 7.8 ms with and without). With the lids at 0 the picture is the published one, pixel for pixel (one clip, all other areas on).
- Checked by eye: nine faces with three forms, two 3D heads turning from 24 to 53 degrees, the page at 412 x 780 and 360 x 640 (seven tabs fit), photo and before/after.
- **Not good yet / not tested:** not on a phone; no real blink (only two clips in which I drew the lid down over the eye), no glasses, no heavy eye make-up; a crease that is blurred by a weak camera counts as hanging.
- Published on Dec 25 after the owner's yes (gh-pages e3e5a7a). The six files online are the same as here, byte for byte, and the live page was opened and used at 412 x 780. Phone test: good (owner: «هر دو خوب بود», said of the lids and the slimmer jaw together).

### Dec 25: slimmer lower face (second slider «لاغری» in the tab «فک»)
- Next on the list given to the owner on Dec 25 (jaw slimming, then the hollow under the eye); the owner asked for the next step and for the result to be pushed. In the tab of the jaw, because an eighth tab would be too narrow on a small phone.
- What it shows: a smaller chewing muscle after botulinum toxin. Measured results first: the lower face 5.2 mm narrower after three months (278 people, 0.0 with a placebo, NCT04073303), 3.1 to 4.2 cc less a side (NCT03861936), 3.7 mm less at the bulkiest place of one side (8 people, PMC7404991). No published before/after photographs were looked at.
- The middle of the slider on a broad jaw: 2.8 mm and 3.7 cc a side; on a narrow one 1.2 mm and 1.6 cc, as there is less to lose (how much less is my judgement). The end is overdone on purpose (1.8 times).
- First draft had the place too high: the face got a waist beside the mouth and kept the corners of the jaw, so it looked squarer. Now it lies at the angle of the jaw, and a test guards the outline.
- By numbers: 9 new tests, 77 in all. Shake 0.02 / 0.04 levels at the middle / end, in very weak light 0.07 / 0.12. Drawing on the laptop 7.0 to 8.6 ms with it, 7.0 to 8.0 without: within the noise. At 0 the picture is the published one, pixel for pixel (one clip, all other areas on).
- Checked by eye: six faces, two 3D heads turning from 24 to 53 degrees, a talking mouth, all areas and the camera together, the page at 412 x 780 and 360 x 640, photo and before/after.
- **Not good yet / not tested:** not on a phone; with the head raised far the corner of the jaw stays a little at the end of the slider; the neck beside the jaw moves in slightly with it.
- Published on Dec 25 (gh-pages ab21b80) and `main` pushed, as the owner had asked. The five files online are the same as here, byte for byte, and the live page was opened and used at 412 x 780. Phone test the same day: good; the owner asked for the hollow under the eye next.

### Dec 25: hollow under the eye (second slider «زیر چشم» in the tab «پلک»)
- Asked for by the owner («برو سراغ گودی زیر چشم») after the lids and the slimmer jaw were good on the phone.
- Measured results first: 0.86 mL a side is left of the filler after three months, 1.0 mL injected (PMC8520027), 83 % of the people clearly better. How much of the shade goes is not published, so it was measured on published photographs of nine people before and one to three months after (PMC8520027, PMC10575619, PMC10045888, PMC11334209): 45 % of the shade gone in the median, from nothing to 72 %. Small pictures, not always the same light, so this is a rough number.
- The middle of the slider takes 43 % by the same ruler (median of three faces that have a hollow: 43, 43, 37), the end about 58 %; the end cannot turn the hollow into a bag. The strength of the end is judgement.
- Only shade goes, nothing moves, pores and lines stay. Brown colour in the skin itself (pigment) cannot be told from shade by the picture and gets lighter with it.
- Who has no hollow sees no change, and the page says so («زیر چشم شما گودی زیادی دیده نمی‌شود»).
- Two faults found on turning 3D heads and mended: a blue stain in grey shade (the light had one fixed colour, now it has the colour of the person's own shade), and light of the far eye on the nose and on the background.
- By numbers: 13 new tests, 90 in all. Shake 0.01 / 0.02 levels at the middle / end, the same in very weak light. Drawing on the laptop 7.9 to 9.0 ms, with and without. At 0 the picture is the published one, pixel for pixel (one clip, all other areas on).
- Checked by eye: nine faces, two 3D heads turning from 24 to 53 degrees, a talking face, all areas and the camera together, the page at 412 x 780 and 360 x 640, photo and before/after.
- **Not good yet / not tested:** not on a phone; no real glasses and no make-up under the eye; on a head that has never faced the camera the far eye stays as it is.
- Published on Dec 25 after the owner's yes (gh-pages 2227bd3) and `main` pushed. The seven files online are the same as here, byte for byte, and the live page was opened and used at 412 x 780 and 360 x 640. Waits for the owner's test on the phone.
- The owner first asked for about 1.5 times the strength, then took it back on hearing that the effect follows each person's own hollow. Tried and measured before that: 1.5 times looked clean too (61 % / 74 % of the shade gone, no bag); not kept, the published strength stays.
- Checked on made-up hollows: the light grows with the depth up to about 30 % darker than the skin around (the darkest of the nine photographed people: about 25 %). From about 35 % on it gets weaker, at 40 % next to nothing is left of it, because so dark a line is taken for the rim of glasses. Mended the same day at the owner's yes:
  - Glasses are now told by their sharp edges, not by how dark they are. Made-up hollows at the middle of the slider, darker than the skin around before and after: 10 to 4 %, 20 to 8, 30 to 13, 40 to 20, 50 to 27, 60 to 38. The usual effect stays as published (43 % of the shade by the ruler).
  - Tried on a test face with a very deep hollow and with black and brown glasses drawn into it: the hollow gets lighter in proportion, both rims stay as they are (the published version makes the brown one lighter). With glasses the page now asks to take them off; before, it said there was no hollow.
  - 14 tests for the hollow, 91 in all. Shake 0.03 / 0.04 levels on the very deep hollow, off = the published picture, turning heads and all areas together clean.
  - Not good yet: a very thin, pale rim can still get a little lighter; a shadow with a sharp edge (hard sun) is taken for glasses when it is dark; no real glasses tried.
  - Published on Dec 25 after the owner's yes (gh-pages 8874fa5) and `main` pushed. The four files online are the same as here, byte for byte; the live page was used with the deep hollow and with the drawn glasses. Good on the owner's phone (Dec 25).

### Dec 25: temples (second slider «شقیقه» in the tab «ابرو»)
- Chosen by the owner from the list, after the last change to the hollow under the eye was good on the phone.
- Measured results first: 1 mL a side leaves 0.86 mL more by a 3D scanner after three months, 3.0 mm thick, the hollow goes from 4.3 to 0.7 mm (PMC11392494); 1.8 mL a side (median) leaves 1.1 cc after a month (pivotal trial of VYC-20L, PMC12184970), and on its photographs the skin beside the eye reaches 1 to 3 mm further out. As fat 5.5 to 5.9 mL a side are injected (PMC9428844).
- The middle of the slider gives 0.92 cc a side, 2.8 mm at the deepest place; the end 2.2 cc, overdone on purpose. From the front the face gets 0.8 to 1.1 mm wider beside the eyes, each side; 1.5 mm and more at the end.
- Everybody gets the same: the tracker does not see a hollow temple (one of 4.3 mm moved its points by 0.2 mm from the front).
- Checked against a known answer: two 3D heads got a hollow of 4.3 mm where the papers draw it, then a filling of 2.9 mm, and the lens on the hollow head was compared with the filled head from 0 to 60 degrees. The first version was worse than doing nothing (it pushed out the outline of the head and the tail of the brow, and lay 1.5 cm too far back). Place, form, lean of the skin and when the far side lets go were then fitted to these heads: the displacement is wrong by 0.12 to 0.20 mm on the near temple instead of 0.41 to 0.54 mm when nothing is done; the smooth light by 1.9 levels instead of 2.6.
- Skin of the temple runs backwards, so its place in the picture leans (`templeTilt()`), which no other area needs.
- A new test counts the numbers the skin shader hands to the graphics chip: 232 of the 224 every phone must have room for. Two of them now share one place: 195. Each new place costs five, so there is room for five more.
- By numbers: 11 new tests, 102 in all. At 0 the picture is the published one, byte for byte (ten pictures, five faces, all other areas on). Shake at most 0.04 levels (99 % of the picture below 0.9), the same in weak light. Drawing on the laptop 1 to 2 ms more than 10.5.
- Checked by eye: eight faces, two 3D heads turning, a talking face, all areas and the camera together, the page at 412 x 780 and 360 x 640, photo and before/after.
- **Not good yet / not tested:** not on a phone; from the front the lens shows a little less than the filled head (about 1 against 1.5 to 2.2 mm at the very edge); more would push the tail of the brow and the outline along; the lower side of the filled place gets a little darker than on the filled head; at the end of the slider the outer corner of a pair of glasses is pushed out a little; nobody with really hollow temples among the test faces.
- Published on Dec 25 after the owner's yes (gh-pages ec9c821) and `main` pushed. The eight files online are the same as here, byte for byte; the live page was used at 412 x 780 and 360 x 640. Good on the owner's phone (Dec 25).

### Dec 25: cheek fat (second slider «لاغری» in the tab «گونه»)
- Chosen by the owner from the list, after the temples were good on the phone.
- Measured results first: 3.1 mL less a side by ultrasound with 2.7 mL taken out (Sezgin 2019; abstract only), 4.4 to 4.6 mL less a side on 3D photographs after twelve months (30 people, PMC9214555). A second paper by the same author (61 people, PMC11140519) counts 10 to 15 mL a side in the lower half of the face, far more than the 1.6 g taken out: not used. A preprint (17 people, rs-9724827) finds half of the face 2.95 % narrower at the angle of the jaw and 1.76 % below the cheekbone, but several people got wider: a direction, not a target.
- **No before/after photographs were seen:** the publisher's server refused the figures. The form comes from the volumes and from where the surgeons take the fat, not from pictures.
- The middle of the slider takes 4.0 cc a side, 3.4 mm at the deepest place; the end 7.8 cc, overdone on purpose. Everybody gets the same. The corners of the mouth, the cheekbones and the ears move less than 0.2 mm.
- Checked against a known answer: two 3D heads lost 3.5 cc a side in 3D, and the lens was compared with them from 0 to 60 degrees. The form of that loss is my assumption (a smooth bell in front of the chewing muscle). The first version was hardly better than doing nothing (0.23 against 0.25 mm): too much from the front, and it moved the far cheek, which hardly moves in truth. Fitted: 0.10 mm; the brightness is wrong by 1.44 levels against 2.20 when nothing is done.
- With jaw and cheekbones at the end of their sliders too, the outline got a waist beside the mouth. Now a slimmer jaw takes up to a quarter off this one, and next to overdone neighbours nothing is overdone here (`buccalWish()`).
- By numbers: 9 new tests, 111 in all. At 0 the picture is the published one, byte for byte (ten pictures, five faces, other areas on). Shake at most 0.03 levels (99 % of the picture below 0.5). Drawing time unchanged. The skin shader needs 205 of 224 numbers: room for three more places.
- Checked by eye: nine faces (beard, weak light, turned both ways), a 3D head turning, a talking face, all areas together, the page at 412 x 780 and 360 x 640, photo and before/after.
- **Not good yet / not tested:** not on a phone; no really full cheeks among the test faces; from the front the middle of the slider is subtle on a narrow face (about 0.5 mm a side at the jaw).
- Published on Dec 25 after the owner's yes (gh-pages 82f1bac) and `main` pushed. The four files online are the same as here, byte for byte. The live page was used at 412 x 780 and 360 x 640: a first try saw no face within 150 s (cause not found, probably the line), the second had it after 26 s. Waits for the owner's test on the phone.

### Dec 25: the fold from nose to mouth (second slider «خط خنده» in the tab «چانه»)
- Chosen by the owner («با خط خنده شروع کن»).
- Measured results first: 0.9 mL a side takes about 1.0 of 5 grades off a fold of 3.6 (45 people, PMC11288387); 1.4 of 5 grades off after six months (123 people, PMC6221389). The fold gets shallower, it is not erased.
- Published before/after photographs seen: two people only (PMC10929562, six months), small and from the side, too small to measure. The bright edge of the cheek and the dark band beside it are gentler, the fine line stays. **How much of the shade goes (55 % with one treatment) is therefore my estimate from the grades,** not a measurement as for the hollow. The end of the slider takes 85 %, overdone on purpose.
- Nothing moves and nothing is smoothed: only broad shade that is found on the person gets lighter, with the code of the hollow under the eye. A moustache is told from shade by its colour.
- Known answer: folds of two depths painted onto a face without one. With one treatment 51 % of the depth is left, at the end 24 %, the same for both depths. The fold was painted along the line where the lens looks, so this says nothing about folds that run elsewhere.
- A smile: the first version left a bright stripe for up to a second when a fold let go (0.17 log at the end of the slider). Now a real change of the skin is taken over at once. With a fold that opens in 0.4 s about 5 % too bright is left for a fifth of a second at the middle, 9 % at the end.
- By numbers: 8 new tests, 119 in all. At 0 the picture is the published one, byte for byte (ten pictures, five faces, other areas on, the hollow too). Shake at most 0.01 levels (99 % of the picture below 0.35). Drawing 5.1 to 6.0 ms without and 5.8 to 5.9 ms with it on the laptop: no difference to see.
- Checked by eye: ten faces laid flat, six with the lens (moustache, beard, hard light, both sides), a turning 3D head, a talking face, all areas together, the page at 412 x 780 and 360 x 640, photo and before/after.
- Also changed: the words «there is nothing to take away» (fold and hollow) now come a second after the slider is let go. After a mere tap they never came, the lens had not looked at the skin yet.
- **Not good yet / not tested:** not on a phone; no really deep fold among the test faces (the deepest is a middling one); the smile was painted, no real one was filmed; under a thick moustache the lower part of the fold is left alone.
- Published Dec 25 (gh-pages 579afa5), run online incl. photo. First phone test: "I see no difference", and the
  saved pictures are the same beside the nose to 0.01 (log). The same picture in the lens on the laptop: both folds clearly lighter. Most likely cause, rebuilt here with
  the same result: new page with the old engine. GitHub Pages lets the browser keep files for ten minutes, the speed test had just loaded the old engine, and `sw.js` did
  not ask again. `sw.js` now asks for every file anew (`no-cache`); checked with a server that sends the same header. Published (gh-pages f643dfd). Phone test again: smile and
  let go, talking, a deep fold.

### Where the lens stands (end of Dec 25), for the next session
- Seven tabs: lips, lipstick, brows (with the temples), lids (with the hollow under the eye), cheeks (with the cheek fat), chin, jaw (with the slimmer lower face), and the camera moved back. All good on the phone, the temples too (Dec 25), the cheek fat too. The fold from nose to mouth (with the chin) is built and not published.
- The six procedures of the first plan after the nose are done. Left on the list given to the owner on Dec 25, the next one is the owner's choice:
  - middling: the double chin (the tracker has no points on the neck);
  - needs a decision: lines of forehead, frown and eyes after botulinum (against the rule that skin is never smoothed); whiter teeth (load not measured);
  - not for the lens: ears, hair transplant (photo and AI instead); face lift is hard and shows little on young faces.
- Not decided: whether the lens goes into the Android app.
- An eighth tab is too narrow on a 360 px phone: new areas go into an existing tab as a second slider (class `apart`), or the tabs have to scroll.

## Dec 25: a learned nose lens, step 1: speed test (`pwa/nose/`)

The owner wants the nose in the lens with a form that anyone would call operated, and put earlier limits on the method aside. Moving pixels
keeps the skin but gives no operated form; one AI picture carried onto the live face breaks at 28 degrees of turn. Plan: a small network on
the phone, trained for this one job. Steps: (1) speed on the owner's phone with an untrained network, (2) the owner approves the operated
form on made-up faces, (3) pilot with 2-3 thousand pairs, (4) full training. Each step that costs money needs the owner's yes.
- Done: the test page. Sizes S/M/L/XL = 24/110/332/712 million multiplications per picture. The answer on the graphics chip agrees with sums
  done on the processor (mean difference 0.2 %). Runs to the end with the published lens as well as with the local one.
- On the laptop alone: 3 / 6 / 13 / 25 ms per picture; says nothing about the phone.
- Not measured: the phone, the lens with all areas on, iPhone.
- Published Dec 25 (gh-pages b902d1c, https://danial954.github.io/nice/nose/), run online to the end.
- **Phone result (Dec 25, owner's phone, 720x1280, tracker CPU2), pictures a second / delay ms / network alone ms:** lens alone 23.2 / 102 / -;
  S 23.1 / 130 / 12; M 14.3 / 240 / 34; L 6.2 / 601 / 121; XL 5.0 / 741 / 159. S with the tracker on the graphics chip: 9.8. S for two
  minutes: 21.9 at the start, 21.7 at the end, so no slowing down by heat.
- Reading: only S (24 M) runs live as net.js stands. The rate is only 2 to 4.5 thousand million multiplications a second and L to XL costs 1.3
  times the time for 2.1 times the work, so the way of running it probably wastes much of the time. Not proven; next: compare several ways on the phone.
- Open: what size a good nose needs is unknown until step 3.

### Dec 25: laugh line on the phone, and step 1b of the nose lens
- **Laugh line:** works on the owner's phone after the browser memory fix; "good and without a problem" below the end of the slider, at the end the rim of the lit
  skin shows. Now what is added beyond the middle (0.6) is softened and runs out slowly (`foldLight`), and the end is 1.4 instead of 1.55 treatments. Up to the middle
  nothing changed. On the owner's own picture at the end: steepest rim -23 %, most light 0.33 -> 0.26. Published (gh-pages ec7a5ae).
- **Step 1b, faster ways to run the network (page `pwa/nose/` is now this comparison, about two minutes):** Arm's guide (101897, "Uniforms") advises against looking
  up uniforms by a changing number, which is what the first version did. Ways: `loop` (as before), `fixed` (known addresses), `quad` (four pixels for each
  reading of the weights), `gpu` (WebGPU, 16-bit numbers if the phone has them, 32-bit otherwise or after an error). Then live with the fastest WebGL way: S, M, L, and M and L spread over 2 or 3 pictures.
- All ways agree with sums done on the processor (0.2 %, WebGPU 0.03 %). WebGPU was only checked on a software device with 32-bit numbers: the laptop's
  graphics chip offers none, so the 16-bit version has never run. WebGPU is timed alone, not with the lens.
- On the laptop no new way is faster; its chip is built differently. Only the phone can tell. Published (gh-pages ec7a5ae); waits for the table.
- **Phone result of step 1b (Dec 25), network alone in ms, S / M / L:** loop 6.1 / 31.9 / 48.2; fixed 8.6 / 24.4 / 114.7; **quad 7.2 / 9.1 / 15.7**; WebGPU with
  16-bit numbers 2.4 / 10.5 / 36.9. So `quad` runs L (332 M) about three times as fast as the first way. The live table was missing: the phone
  had an old `index.html` from the browser's memory with the new `app.js` (rebuilt here with the same picture).
- Step 1c: the page now measures `quad` live with M, L, XL, whole or spread over two pictures, then one minute with the best (`?ways` compares all ways
  again). To be published under a new address (`nose3/`), so that nothing old can be in the browser's memory. Published (gh-pages 80e3ead); waits for the table.
- **Phone result of step 1c (Dec 25), live with tracker CPU2, pictures a second / delay ms:** lens alone 24.8 / 81; M whole 21.4 / 111; **L over two pictures 24.6 / 112**;
  L whole 21.0 / 163; XL over two pictures 23.0 / 140; XL whole 16.1 / 228. One minute of XL over two: 21.1 at the start, 23.3 at the end, no loss by heat.
- **Speed is settled:** plan for L (332 M) spread over two pictures; XL is the reserve. Still open: with spreading the answer is one or two pictures old. The place
  follows the tracker, but light and form of the nose lag a little; whether that shows can only be seen with a trained network. Not measured: all areas of the lens on, other phones.
- Step 2 (Dec 25): the owner preferred Blender (free) to paid pictures, asked for all kinds of noses, and gave leave to go on alone without buying anything.
  - 240 of 385 Meshy credits went into 12 more heads (`gen_faces.py`) before the owner's word came to use Meshy only if really needed; no more since. Its "big" and
    "crooked" noses came out as cartoons and are not used: the forms made in `forms.py` look more natural.
  - What makes a nose look operated, measured: approved library noses are 1.3 cm wide at the tip and one width along the bridge (0.9 cm), ordinary ones 1.9 to 2.0 and
    getting wider downwards. `operate()` brings any face with an ordinary nose there. Waits for the owner's judgement.
  - 168 pictures of ten faces (18 forms, three views): with the library measures alone natural and fancy looked the same on all ten. Now natural is fuller and
    straighter, fancy narrower with the tip 2 mm (men) or 2.5 mm (women) further out and a deeper curve; reached within 0.06 cm on 15 of 16 heads. The broad head
    `x_flat` misses by up to 0.6 cm and was taken out of the training heads (`heads_cm/not_used/`); broad noses still come in as "before" forms on the other heads.
  - Tried and dropped: filling the groove between tip and wings afterwards (`soften`): hardly any change of form, new lines beside the wings.
  - `looks.py`: varied skin, freckles, moles, brows, lips, stubble, moustache and beard.
  - Output of the network is enough: 32 pairs on 15 heads, rebuilt from the exact shift, light and a little paint: error on the nose 2.7 to 14.5 before, 1.1 to 2.7 after (of 255).
  - PyTorch and the page's sums agree (3e-7). L has 322 thousand weights, about 1.3 MB.
  - Open: heads are bald, without glasses, with simple eyes and computer skin; whether a network trained on them works on camera pictures is the main risk of step 3. No training has been done.

### Dec 25 (evening): step 3 of the nose lens, pilot
- The owner approved the operated forms (natural and fancy). The pilot uses fancy only: the bigger change shows sooner whether the way works.
- Running on the laptop: 3000 fancy pairs (`make_pairs.py`, two Blenders, about 30 s a pair, about 25 hours), into `Nice-samples/nose_lens_pairs/fancy` (not in git).
- Then a rented server: proposed limit 2 M Toman (RTX 4090 92,850 T/h on Dec 25, 3090 72,850; stock unknown, only seen in the owner's panel). 10-20 hours for 2-3 runs is an estimate.
- Stop rule: after the first run (at most about 850 k Toman) look at unseen made-up faces and real test clips, the clips on the laptop only. Not good on real pictures: stop and tell the owner.
- Preparing a pair takes 0.155 s on the laptop's processor: store the prepared answers before renting, so that the graphics card does not wait.
- Server cost so far: 0 Toman.

### Dec 26: the pairs are ready, training prepared
- 3000 fancy pairs done in 22 hours, none missing or broken, 200 for each of 15 heads, 769 MB. Looked at 7 of every head (105): no broken picture.
- `pack.py` and a new `train.py`: the processor's work is done once before training. Tested on the laptop in three steps without a graphics card; speed on the card and whether the network learns are not measured.
- First on the server: a few minutes on a handful of pairs, to see that the error falls, before the long run.
- Next: the owner's yes for the server (limit 2 M Toman) and a card in stock. Server cost so far: 0 Toman.

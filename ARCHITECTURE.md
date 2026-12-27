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
:face:geometry            pure Kotlin: Vec2/Vec3/Mat4, falloff, angles, FacePose, profile outline,
                          grid warp, nose template method (template/)
:face:capture             pure Kotlin: guided-capture rules (views, quality checks, distance, sweep)
:face:engine              camera, MediaPipe, smoothing, mesh, shaders, export (no Compose!)
:procedures:api           pure Kotlin: the Procedure plugin contract + ProcedureRegistry
:procedures:rhinoplasty   the only MVP procedure (phase 3)
:feature:home             procedure catalogue, "My looks", entries
:feature:settings         theme, about, (debug) design-system gallery
:feature:clinics          Clinics tab (placeholder until phase 8)
:feature:info             "More" tab (placeholder) and procedure info (phase 7)
:feature:capture          guided capture: intro, camera sweep, review (phase B)
:feature:studio           photo studio (phase C); the live studio of phases 2–3 is in git history
:feature:onboarding|compare   placeholders, filled in later phases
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
  ─► Layer 2, RealismEngine (v2.1: a hosted image model via our relay server; on-device
     distillation postponed): refine only inside the nose mask, conditioned on the warp
  ─► composite inside the mask only ─► landmark check against the target shape
  ─► studio (styles, intensity, fine-tune, before/after) ─► looks / export / morph clip
```

Reused from phases 2–3: `FaceTracker` (capture checks), `RigidFit` / `FacePose`, the grid warp
and fold guard of `DeformationEngine`, procedure JSON and the rhinoplasty fields, `tools/lab`.
Still to come: the photo studio on stills (phase C) and the `RealismEngine` interface (phase D).

## Guided capture (phase B)

```
CaptureCamera (front or rear lens, zoom)          ── 4:3 preview ──► PreviewView (FILL_CENTER)
   ├─ 4:3 VGA analysis ─► FaceTracker (mirrorX for the front lens only, blendshapes, face-crop
   │                       light/sharpness) ─► FaceFrame
   └─ full-res 4:3 ImageCapture ─► JPEG (EXIF orientation, never mirrored) in CaptureStore
CaptureViewModel, every ~33 ms: FaceFrame ─► FaceMeasurer (yaw/pitch/roll, box, iris)
   + DistanceEstimator (iris 11.7 mm, focal length from the lens) ─► FrameSample
   ─► SweepController.onFrame ─► SweepStatus (target view, turn, issues, hold, trigger)
trigger ─► takePicture ─► StillAnalyzer (Face Landmarker IMAGE mode on the still, crop stats)
   ─► SweepController.onStill ─► accept / retry ─► next view … ─► review
```

- **`:face:capture`** (pure Kotlin, unit-tested on synthetic faces turned from the canonical
  mesh): `CaptureView` (named by the side of the face shown; right views have positive yaw =
  the subject turned to their own left), `CaptureSpec` (every threshold, from the resource
  `capture.json`: view yaw windows, pitch/roll, framing, distance per mode, light, expression,
  motion, profile fallback, still checks, lens + zoom per mode), `FaceMeasurer`,
  `DistanceEstimator`, `ImageQuality` (area-averaged luma crop → mean, left/right balance,
  Laplacian-variance sharpness), `QualityRules` (prioritised `CaptureIssue`s),
  `ViewClassifier` (gallery photos) and `SweepController` (the state machine).
- **Profile fallback**: Face Landmarker finds no face in a full profile (owner's sample photos,
  any crop or scale). If tracking is lost right after the head had turned ≥ 40° towards a
  profile target, the sweep holds for `profile.holdMillis` and shoots; the still is accepted
  unless a face turned less than the window is found in it, and is marked `poseVerified =
  false`. The photo studio refines the profile from the silhouette (phase C).
- **Stills**: the analysis frame and the still share the field of view, so the last tracked face
  box (un-mirrored) locates the face in a blind profile still for the sharpness check. A
  blurry still is retried; after `maxAttempts` the sharpest pose-correct one is kept
  (`lowQuality`).
- **Modes**: helper = rear camera, zoom 2×, about 1 m (recommended); alone = front camera with a
  perspective warning below the recommended distance. Instructions exist in both phrasings
  (to the user / to the helper). Feedback: haptics, beeps (`ToneGenerator`), Persian TTS only
  if the phone has a Persian voice.
- **Storage**: `CaptureStore` (`:core:data`) writes `files/captures/<id>/` (JPEGs + `set.json`
  with view, source, pose, distance, sharpness, flags). App-private only; backup excluded;
  unfinished sessions are deleted on the next start.
- **Gallery import**: per view slot via the system photo picker (no permission), checked with
  `ViewClassifier`; kept with a "lower accuracy" label, a mismatch is a warning.
- **Lab**: `tools/lab/capture_landmarks.py` + `CaptureLab` (`:face:capture`, `-PniceLab=<dir>`)
  run the real rules on photos off-device; photos and landmark files never enter git.

## Photo studio (phase C)

```
capture set (CaptureStore, latest) ─► StudioAnalyzer (per view, once; :face:engine/still)
   decode upright, long side 2048
   front / oblique ─► Face Landmarker IMAGE ─► 478 landmarks
   profile ─► Selfie Segmenter (whole still) ─► head box ─► Segmenter (head crop)
            ─► ProfileAnalyzer (:face:geometry/profile) ─► N, Prn, Cm, Sn, Ls, Pg, Me
─► StillGeometry ─► StillWarpBuilder(values)
   front / oblique ─► DeformationEngine (3D fields, as the live studio had)
   profile ─► Procedure as ProfileDeformable ─► ImageField ─► GridWarp (:face:geometry/warp)
─► WarpMesh (still pixels) ─► WarpedPhoto: still + region drawn with Canvas.drawBitmapMesh
```

- **`ProfileAnalyzer`** (pure, port of the lab's `silhouette.py`, identical on the owner's 17
  profile photos — `ProfilePortLab`): mask contour (Moore tracing) → smoothed, resampled →
  snapped along its normals to the strongest colour edge (no edge → no move) → the face-side
  chain → points by contour geometry with an anatomical plausibility filter (a wrong outline
  drops points instead of returning wrong ones).
- **`GridWarp`** (pure): an image-space field sampled on a grid over a square region, smoothed,
  border pinned, fold guard — always a bijection. Same rules as `DeformationEngine`'s grid.
- **Profile fields**: `ProfileDeformable.profileField(ProfileGeometry, values)` in
  `:procedures:api`; rhinoplasty implements hump reduction, tip rotation and projection in the
  image plane (`RhinoplastyProfile`, constants `profile_*` in its JSON). Profile scale: the
  soft-tissue nasion–subnasale distance is taken as 50 mm (`StillWarpConfig`).
- **Studio UI** (`:feature:studio`): view selector, style (= preset) + intensity, collapsible
  fine-tune sliders, press-and-hold original, scan animation while analysing, debug points and
  timings in debug builds. No measurement numbers until the accuracy lab passes.
- **Accuracy lab** `tools/lab/accuracy/` (Python, off-device): `mark.html` (hand marks, local
  only) → `detect.py` (MP / MPC / SIL) → `evaluate.py` (report vs thresholds fixed in
  `points.py`; reports with numbers only in `reports/`); `export_port.py` + `ProfilePortLab`
  check the Kotlin port against it.

### Nose library + image model (Dec 10, 2026) — front and profile

```
assets/noselib/<id>.json + <id>_front.png / _side.png   (tools/lab/nose_library/export_app_assets.py)
StudioViewModel ─► NoseLibraryEditor.edit (:face:engine/still)
   LibraryFitter (:face:geometry/library): profile outline N→tip→Sn onto the library midline,
   or front nose edges to the library widths ─► RbfField ─► FieldWarp  = instant preview
   + nose mask and normal map of the library nose
"make it real" ─► consent ─► NoseLibraryEditor.request (1024² photo, mask, normals)
   ─► ImageEditor (:core:data/ai, GapGPT images/edits; the user's key from Settings)
   ─► LibraryComposite.compose: aligned, feathered, inside the mask only
```

The three-quarter view still uses the template method below.

### Live lens for lips, cheeks, chin and jawline (Dec 24, 2026) — web, `pwa/lips/`

```
app.js (page: camera, controls, photo/video) ── VideoFrame ─► worker.js ─► lanes.js ─► tracker.js × 1–3 (own workers)
   tracker: FaceLandmarker (kind and number: whatever keeps up with the camera on this phone) ─► 478 landmarks of this very frame
   (runner.js: the same on one thread, for browsers without nested workers and for the tests; track.js: shared)
   engine.js (WebGL2 / GLSL ES 3.00): head pose ─► One Euro filter in the head's own frame ─► growth vectors per lip
     ─► patch.bin (15k triangles bound to landmarks) redrawn over the frame ─► relight from light measured on the skin
```

- `patch.bin/json` come from `tools/lab/lip_lens/build_patch.py` (canonical face mesh, subdivided; smooth growth and push fields).
- Texture coordinates are the undisplaced positions, so landmark noise shows only where filler adds volume.
- Engine settings: `volume` (upper lip) and `volumeLow` (lower lip), 0…1; `shape`; `stick` (make-up: `color`, `cover`, `shine`, `contour`, `gloss`; choices in `looks.js`, null = bare).
- A lip style is a target form, not a factor: `growth()` fills the gap between the person's own lip and the form, within what skin can stretch. `findEdge()` corrects the landmark lip line from the picture several times a second: the upper line is the step in colour, followed from side to side whatever the landmarks say (`upperEdge()`); the lower one the best split into lip and skin, ending above the shadow.
- Inside a lip the growth is graded in lip-shaped bands: most in the body, least at the mouth line and the outer line (`BODY` in `build_patch.py`), and it fades towards the corners (`BODY` in `engine.js`).
- A new lip shape = one entry in `SHAPES` (engine.js) + a button in index.html + its name in strings.js.
- Chin (`chin.js`: pure numbers, tested by `tools/lab/lip_lens/chin.test.mjs`): `CHINS` holds the forms, `chinWish()` what a form asks for at a slider position and for this person's chin height, `chinSites()` the seven places of injection (tip, below it, the fold below the lip, below both corners of the mouth, both sides), each with a vector and a reach in cm.
  - Drawing, shared with the cheeks: `drawSkin()` copies the frame into a texture, moves a net of small squares (`netBox()`: as large as the areas in use need) by the sum of the sites (so the neck and the background give way and the jaw outline is never cut), then draws the skin patch over it with the new slope under the measured light. The lips are drawn from that texture, with their landmarks moved by the same sum (`shift()`, the same in GLSL and JavaScript). With chin and cheeks at 0 none of this runs.
  - The skin patch is the second part of `patch.bin`: first the chin (skin below the lower lip plus a strip that curls under the jaw), then the cheeks from lower lids and temples down. It carries only the light, which fades out at the rim of the cheeks (`light`). `marks` stay where the camera saw them (the search for the lip line needs that); `packed` holds the moved ones.
  - Turned heads: the outline of a half-turned head runs below the corner of the mouth, not along the middle, so a form is checked on both (`state` in `bench.js` gives the head for such checks). The chin shows up to full profile, the lips fade between 48 and 68 degrees, the light on the chin between 50 and 64 (the patch then hangs over the wall).
  - `track.js` keeps unsure landmarks (presence 0.1): the model doubts every head turned more than about 60 degrees. Beyond 45 degrees `draw()` also bridges pictures without a face for 130 ms and then fades; from the front it stops at once, or lipstick would stay on the wall.
  - Engine settings: `chin` 0…1, `chinShape`. The middle of the slider is one full treatment as measured by face scanners, the end is overdone on purpose.
  - A new area of the face = its own sites and form table on top of `sites.js` (dose of the slider, reach of a site), triangles in `skin_patch()`, a line in `drawSkin()`, a tab in index.html, and checks with `tools/lab/lip_lens/skin.mjs`. A new chin form = one entry in `CHINS` + a button + its name.
- Cheeks (`cheek.js`, tested by `cheek.test.mjs`): `CHEEKS` holds the forms, `cheekSites()` four places a side (cheekbone, in front of the ear, beside the nose, the hollow below). The amount in front of the ear follows the person's own width at the cheekbones against the jaw, learnt only while the head faces the camera.
  - The nose stands in front of the far cheek on a turned head and must not move with it: `noseOutline()` finds the outlines of nose and cheek in the picture, `besideNose()` (GLSL: `clear()`) lets the share grow from one to the other. Where little of the cheek looks out it gets less:
  - How far the outline of the far cheek may come out is limited at seven heights (`outlineRoom()`: 30 % of the cheek that is seen there, changing gently with the height), and `cheekShares()` turns that into the share of the form each height gets (`uPart` in the shaders). One limit for the whole cheek made a knob above the tip of the nose. The light on the cheek towards the camera stays on longer than on the far one (`uSure`).
  - Light: the cheeks are shaded with their own, stronger light (`this.relief` → `reliefLight()`), a second fit of the same measurement that does not throw shade away as if it were a beard. `RELIEF` holds its limits, `GLEAM` the faint gleam on the raised skin; shade is redder than grey (`TINT` of jaw.js). Lips, chin and jaw keep `this.light`.
  - Settings: `cheek` 0…1, `cheekShape`.
- Brows (`brow.js`, tested by `brow.test.mjs`): `BROWS` holds the forms. Each aims at something measured on the person's own brow (`browForm()`, learnt slowly): its height over the eye, how much higher the tail runs than the head, or its arch; `browWish()` gives the lift at five places a side.
  - The skin only slides, so the brows bring no light and no triangles: their sites come last in the list (`LIT` in `engine.js`), the light in the skin shader stops before them, and with brows alone the skin patch is not drawn.
  - `browSites()`: the places lie at the lower edge of the brow, so all of its hair moves alike, and reach down only half of the way to the lashes of the open eye (`open`, learnt at rest, so a blink changes nothing). `browShares()` solves what each overlapping place must give in the picture, so the lift is the same on a turned head.
  - Settings: `brow` 0…1, `browShape`.
- Temples (`temple.js`, tested by `temple.test.mjs`, measured by `temple_check.mjs`): one place a side behind the tail of the brow, the same amount for everybody, as the landmarks do not know how hollow a temple is.
  - The skin there runs backwards, away from the camera. All other places take the picture for a plane through the place; here the plane leans like the skin (`templeTilt()`, `uTilt` in the shaders, `tilt` in `pictureShare()`), or brow and outline of the head would move along. `templeSeen()`: the far temple lets go within the first 15 degrees.
  - Light: triangles of their own at the end of the skin patch (`meta.skin.temple`) and a second column of `light`, so the other areas are drawn exactly as before; only the slope along the skin counts, with the limits in `TEMPLE`.
  - Setting: `temple` 0…1, the second slider in the panel of the brows; the forms of the brows do not change it.
  - The skin shader must stay below 224 uniform vectors, the least a phone has to offer; `temple.test.mjs` counts them. Each new place costs five.
- Slimmer lower face (`slim.js`, tested by `slim.test.mjs`, measured by `slim_check.mjs`): two places at the angle of the jaw that lose volume, with the same shaders as the places that gain it. A broad jaw loses more than a narrow one. Setting: `slim` 0…1, the second slider in the panel of the jaw; the three forms of the jawline do not change it.
- Cheek fat (`buccal.js`, tested by `buccal.test.mjs`, measured by `buccal_check.mjs`): two places in front of the chewing muscle that lose volume, the same amount for everybody. `buccalSeen()`: from the front only a part shows, the far cheek lets go within 30 degrees; fitted to 3D heads. `buccalWish()` also looks at `slim` and `cheek`, so the outline gets no waist. Setting: `buccal` 0…1, the second slider in the panel of the cheeks.
- Upper eyelids (`lid.js`, numbers and shaders, tested by `lid.test.mjs`): the landmarks do not know where the crease is, so the picture decides.
  - `lidShape()` lays each lid flat (along the edge x height above it). `flatLids()` in `engine.js` reads that small picture back with the light probe, only while the lids are in use, the eye is open and faces the camera; `findCrease()` takes the lashes out first and then follows the dark line. Learnt slowly, eased in.
  - `lidPlan()` / `lidFrom()`: edge and lashes stay, the crease moves up with its shade, the fold above gets lower. Where the fold hangs down to the lashes (`seen` near 0) the shader makes lid skin from the skin of the fold and draws a new crease. A lid that hangs in places gets one even arch.
  - Drawn first, in a copy of the frame of its own (`drawLids()`); brows, cheeks and the rest are then drawn from that copy. A blink is followed by the landmarks of the lid (`atRest()`); the far lid fades before the nose covers it.
  - Settings: `lid` 0…1, `lidShape`.
- Hollow under the eye (`hollow.js`, numbers and shaders, tested by `hollow.test.mjs`): a treatment moves next to nothing towards the camera, what is seen is the shade. So nothing moves here, only the shade gets lighter.
  - `hollowNet()` lays the skin below each eye flat; `flatShade()` in `engine.js` reads it back with the light probe, only while the slider is in use, the eye is open and all of that skin shows. `findHollow()` takes the mean of the last few pictures (`settle()`): what is darker than the lowest line over the way from the lid to the cheek is the hollow (`map`), and the colour of that shade is the person's own (`tint`). `skinShade()` leaves the rim of a pair of glasses alone: it has sharp edges, a hollow gets dark gently however deep it is.
  - The map is broad and smooth, so pores and lines stay. `hollowFill()` never takes more than all of the shade found.
  - `hollowClear()`: places behind the nose or past the edge of the face on a turned head get no light. Drawn in the same copy of the frame as the lids (`drawEyes()`).
  - Setting: `hollow` 0…1, the second slider in the panel of the lids. `noHollow` in the statistics tells the page why there is nothing to take away (`noHollow` or `glasses`, names of the words in `strings.js`); it then says so.
- Fold from nose to mouth (`fold.js`, tested by `fold.test.mjs`): only the shade gets lighter, with the finder, the shaders and the drawing of the hollow. `HOLLOWS` and `FOLDS` in `engine.js` say what differs; `flatShade()`, `findShade()` and `drawShade()` serve both.
  - `foldNet()` lays the skin from the nose to the corner of the mouth flat, across the fold from the cheek to the lip. Hair may lie there: `bareShade()` in `hollow.js` compares what is lost of red and of blue, because black hair takes as much from both and shade on skin takes more from blue.
  - A smile makes the fold deeper and lets go within a third of a second: `follow()` takes a real change of the skin over at once and only averages grain; light that is no longer needed goes within `LET_GO`.
  - Setting: `fold` 0…1, the second slider in the panel of the chin. `noFold` in the statistics: there is no fold to speak of, the page says so.
- Close camera (`camera.js`, tested by `camera.test.mjs`): takes away part of what a phone held close does to a face. It is the last step of `draw()`: everything else is made in the picture as the camera sees it, into `finished()`, and `fromAway()` draws that onto the screen through a net. "Before" goes through the same step. With `camera: false` the lens draws exactly as without it.
  - A ball grows out of the lens, and what it has swallowed shrinks on its skin step by step (the owner's idea). The sum of all steps is `moved()`: a place at its distance along its ray, and the lens moved back from it, less what the skin of the ball itself would move: what the ball has not reached rests, wherever the face is in the picture. Exact if the distance is. Depth comes from a 128 x 128 map of the person's landmarks (`patch.bin` ends with the 898 triangles of the whole face, `meta.face`), set upright by `upright()`, because the tracker sees every face lean back.
  - Held back on purpose: the ball stops at `CAMERA.stop`, before the rim of the face; from closer than `CAMERA.strongest` it takes away no more; background, hair and outline rest, only the neck under the chin gives way; it fades on heads turned beyond 30 degrees (`turnShare()`) and on faces that leave the picture (`roomShare()`).
  - Everything shrinks towards the middle of the face. The middle of the picture, and sides of the face that are not held, were built and compared by the owner on the phone and left out (6abd0e1 has them; PROGRESS.md says why).
  - It has its own, slower filter (`calmShape()`): it may come late, it must not tremble. `shownAt()` tells where a landmark ends up; `mouth()` uses it.
  - The distance is a guess from the size of the face and `CAMERA.focal`; browsers do not tell the angle of view. `camera_check.py` measures the result on whole 3D heads, where the answer is known, with the numbers from `camera.js`: from 20 to 45 cm, beside the middle of the picture, how wide the sides of the face get, and how far the background moves.
  - Settings: `camera` true/false (off in the engine, on in the page: button `#away`).
- Jawline (`jaw.js`, tested by `jaw.test.mjs`): `JAWS` holds the forms, `jawSites()` four places a side (angle, in front of the ear, behind and before the jowl). The amount at the angle follows the person's own width of the jaw against the face (the same number the cheeks learn from the front). `jawSeen()` lets go of the places that turn away behind the face.
  - The skin patch ends at the edge of the jaw, so its light cannot show what makes a jawline clear: darker skin below it. `jawEdges()` gives six places on the edge, `jawShade()` puts them into the picture, `under()` in the shaders (JavaScript twin: `shadeAt()`) darkens the skin below, on the neck only (`NECK`), redder than grey (`TINT`). With the jaw at 0 nothing gets darker.
  - Settings: `jaw` 0…1, `jawShape`. The jaw needs the whole skin patch, chin part and cheek part. The skin shader drops the far side of the head, which used to be drawn over the front of a turned chin.
- Page: the picture stands above the controls and is never covered by them; each tab is an `.area` of the same height; `.clean` on the body hides all but the shutter row.
- Shaders and patch are plain OpenGL ES 3 so the Android app can reuse them.

### Template method (phase C2)

The studio's nose edit since C2 (the C1 grid warp remains only as a fallback when the template
cannot be fitted). Port of the lab `tools/lab/nose_relight` (the reference implementation;
`TemplateRelightLab` checks the port on the owner's photos: mean difference 0.3–0.4 grey levels).

```
nose_template.bin (engine assets; MPFB face, CC0; built by mpfb_template.py + template_asset.py)
StillTemplateEditor.prepare (once per still, :face:engine/still)
   front / oblique ─► FrontFit: affine + Gaussian RBF of the template's 468 landmarks onto the
                      photo's (outliers left out)
   profile        ─► ProfileFit: the template's side outline (in the asset) matched to the
                      photo's N → Prn → Sn outline (similarity + 2D RBF)
   ─► canvas at the processing scale (nose as long as in the lab photos: every lab constant holds)
   ─► normal map of the placed template (z-buffered splat) ─► SH light fitted on the skin
StillTemplateEditor.edit (per set of values)
   TemplateDeformable.deformTemplate (rhinoplasty: RhinoplastyTemplate, constants "template_*")
   ─► FrontRelight / ProfileRelight.edit: forward field splat → inverted; target normal map;
      gain = S_target / S_current (brightness only); nostrils/underside keep the photo
   ─► RelightEdit (ROI of the canvas) ─► NoseComposite: still pixels at full resolution
   ─► EditedPatch ─► PhotoPatch drawn over the still (WarpedPhoto)
```

- `:face:geometry/template` (pure Kotlin): `NoseTemplate`, `FrontFit` / `ProfileFit`,
  `Planes` (OpenCV-equivalent blur, morphology, remap, field inversion, distance transform),
  `Splat`, `ShLight`, `FrontRelight` / `ProfileRelight` (`RelightConfig`: lab tunables),
  `NoseComposite`.
- `:procedures:api` `TemplateDeformable`: target positions of the template vertices (template
  space: x right, y down, z towards the camera, metres). Presets are the lab's calibrated styles.
- `ProfileAnalyzer.trace` keeps the outline (`ProfileTrace` in `StillGeometry.profileTrace`).
- Debug line: `size · analysis ms · pts · tpl ms (fit) · edit ms`.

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
- (Until phase C) `:feature:studio` owned the tracker; that UI was removed with the photo studio
  and is in git history. `FaceTracker` now serves guided capture.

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
- (Until phase C) the live studio hosted `LiveFaceView`; removed with the photo studio (git
  history). `LiveFaceView` / `LiveDeformer` stay in `:face:engine` unused for now;
  `DeformationEngine` is reused on stills by `StillWarpBuilder`.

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
- Network only for remote config, clinic catalogue and contact requests, and — after the user's
  consent — the mid-face crop sent to the image service (HTTPS).
- Face images never leave the device except on explicit consent (a clinic, or the image service).

## Speed test for a learned nose lens (`pwa/nose/`)

A page of its own that answers one question: how large a network can a phone run live next to the lens? It loads tracker and drawing from
`pwa/lips/` unchanged and runs an untrained network on every picture (`worker.js` wraps `engine.draw`).
- `plan.js`: the network as data (U-net of MobileNet blocks, four sizes), its work, its use of textures, the square around the nose. No graphics; tested by `tools/lab/nose_lens/plan.test.mjs`.
- `net.js`: runs such a plan in WebGL2 in the context of the lens, without any library and without copying pictures out of the graphics chip.
- `net.js` knows three ways to do the same sums (`loop`, `fixed`, `quad`) and can spread one run over several pictures (`cuts()` in `plan.js`); `gpu.js` is
  a fourth way with WebGPU, only for the comparison.
- A picture counts when the graphics chip has finished it (fence), not when it was handed over.
- `tools/lab/nose_lens/check.mjs` compares the network's answer with the same sums done on the processor.

### Training pairs and training (`tools/lab/nose_lens/`)
- `heads.py`: generated head (GLB) to centimetres, tip of the nose at (0, 0, 4), eyes/brows/lips coloured, cheeks smoothed. Heads stay out of git (`Nice-samples/nose_library/heads_cm`).
- `forms.py`: `change()` moves the points of a nose by named amounts (hump, drop, alae, flat, root, bend, ...); `FORMS` has 18 named "before" noses, `mixed()` draws a random
  one; `operate()` brings any nose to the measures of `STYLES` (man/woman, natural/fancy), which start from the library noses the owner approved, set apart so that the two styles differ clearly. Tests: `forms_test.py`.
- `looks.py`: skin of a made-up face: tone, redness, freckles, moles, brows, lips, stubble, moustache, beard. Tests: `looks_test.py`.
- `pair.py` (runs inside Blender): one seed = one pair with the same camera, light and skin, and the exact place of every piece of skin in the "before" picture.
- `make_pairs.py`: runs several Blenders at low priority for thousands of pairs, goes on after an interruption, ends when a file `STOP` is in the out dir.
- `answer.py`: the 8 values the network has to give for a pair, and what the lens would draw from them: the best any training can reach. Tests: `answer_test.py`.
- `model.py`: the network of `plan.js` in PyTorch, with `export()` in the order the shaders read; `Net` in `pwa/nose/net.js` takes such a list as `weights`.
  `parity.py` + `parity.mjs` check that both give the same answer (`sums.mjs` is the slow reference).
- `pack.py`: works out the exact answer of every pair once and packs all pairs in a few files (30 s on 16 cores, minutes on the laptop).
- `train.py`: training on the packed pairs, only on a rented graphics card (`--try` = three steps on the processor). All pairs lie on the card, changes (mirror, colour, blur, noise) are made there; `--hours` stops it by itself; run again to go on after an interruption. Two heads are kept back for judging; `held.png` shows them.

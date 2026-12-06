# Nice — MVP Product & Technical Spec (for Claude Code)

Dec 5, 2026 · @Danial

> Stored verbatim from the owner's spec (tables converted to Markdown). Owner decisions made
> after the spec are recorded in PROGRESS.md, docs/design/DESIGN_DIRECTION.md and
> docs/B2B_PROVIDERS.md.
>
> **Dec 6, 2026: docs/REVISION_V2.md overrides this spec where they conflict** (no live
> simulation; capture → photo studio; on-device distilled realism refiner; new roadmap).

Nice is an Android app for the Iranian market that shows a realistic, live preview of a cosmetic procedure on the user's own face and connects them with licensed clinics. The MVP covers rhinoplasty only, but every layer is built so new procedures and features can be added without rewriting the core.

## Overview and working rules

You (Claude Code) are the senior Android engineer on this project. The product goal is a tool that feels like a premium clinical consultation instrument, not a toy beauty filter. Every technical and design decision should reinforce trust: only the operated region changes, skin and lighting stay untouched, nothing jitters, and every result is surgically plausible.

Working rules:

1. Work strictly phase by phase, in the order of the "Phases" section. Each phase must build and produce an installable APK through CI.
2. Before each phase, write a short plan. After each phase, update PROGRESS.md with what was done, what is open, and any assumptions you made.
3. When the spec is ambiguous, choose the simplest reasonable interpretation, note it in PROGRESS.md, and continue.
4. Use only open-source dependencies with permissive licenses (Apache 2.0, MIT, BSD, OFL). No paid SDKs, no analytics/ads/crash-reporting SDKs, and no services that are unavailable from Iran.
5. No image of the user's face may leave the device, except when the user explicitly consents to send a simulation to a clinic.
6. Write unit tests for all geometry, measurement, and parameter logic.
7. Keep ARCHITECTURE.md current: modules, key interfaces, and how to add a new procedure.
8. Never hard-code user-facing strings, colors, dimensions, or procedure limits in code; they belong in resources, the theme, or config files.

## Brand and design system

Nice should look like a 2026 premium product: calm, confident, and precise, closer to a high-end camera or health app than to a beauty-filter app. Attractiveness comes from polish, motion, and restraint, not from stickers, gradients everywhere, or loud colors.

### Brand

- Name: Nice. Latin wordmark "Nice" in the app bar and splash; launcher label "Nice". The Persian tagline under the wordmark goes in strings.xml (placeholder: "قبل از تصمیم، ببین").
- Tone: honest, reassuring, never pushy. No urgency tactics, no "fix your nose" language.
- App icon: a single continuous line drawing of a face profile, as an adaptive icon with monochrome layer (Android 13+ themed icons).

### Color tokens

Dark theme is the default and the hero experience; light theme must also be complete. All colors live in one NiceColors token set; components never use raw hex values.

| Token | Dark | Light | Use |
|---|---|---|---|
| background | #0E0F12 | #FAF8F6 | App background |
| surface | #17191E | #FFFFFF | Cards, sheets |
| surfaceElevated | #1F2228 | #F2EEEA | Raised panels, slider tracks |
| primary | #F2B8A2 | #C9785F | Main accent (warm champagne-rose): primary buttons, active states |
| onPrimary | #1A1110 | #FFFFFF | Text/icons on primary |
| measure | #7FD1C7 | #2E8F84 | Measurement lines, angles, data overlays |
| textPrimary | #F5F5F7 | #16171A | Main text |
| textSecondary | #A1A4AB | #5D6068 | Secondary text, captions |
| outline | #2C2F36 | #E2DDD8 | Dividers, borders |
| success / warning / error | #6FCF97 / #F2C94C / #EB5757 | #2F9E5F / #B98A0E / #C93C3C | Capture quality states, validation |

All text must meet WCAG AA contrast (4.5:1) on its background in both themes.

### Typography

- Persian: Vazirmatn (OFL), weights 300/400/500/700, bundled in res/font.
- Latin and numbers in technical readouts (angles, mm): Inter (OFL). Persian UI text uses Persian digits; measurement readouts may use Latin digits for precision feel. This is a theme switch, not hard-coded.
- Scale: Display 32/40, Title 22/28, Body 16/24, Label 14/20, Caption 12/16 (sp, size/line-height). Generous line height for Persian.

### Layout and shape

- 8dp spacing grid; screen padding 20dp; corner radius 20dp for cards, 28dp for bottom sheets, full pill for primary buttons.
- Full edge-to-edge with proper insets; camera screens are immersive (system bars hidden, content behind cutouts handled).
- Minimum touch target 48dp.

### Motion and feel

- Use Compose animation APIs with spring specs (medium-low stiffness, no bouncy overshoot on functional elements).
- Shared-element transitions (SharedTransitionLayout) from procedure card to camera, and from captured photo to comparison view.
- Signature moment: when the face is first detected, an animated mesh of landmark dots sweeps across the face and fades out (drawn in Compose Canvas or the GL layer, about 900 ms). This communicates "the app is measuring", which builds trust.
- Parameter sliders animate the face change smoothly (interpolate values over about 150 ms; never snap).
- Haptic ticks on slider detents, preset changes, and capture.
- Frosted-glass control panels over the camera using RenderEffect blur on API 31+, translucent surface fallback below.
- Skeleton shimmer for loading clinic lists; no spinners on main flows.
- Respect the system "remove animations" setting.

### Core components (build as a small design-system package)

- NiceButton (primary, secondary, ghost), NiceCard, NiceBottomSheet, NiceSlider (labeled, with unit, min/max, detents at preset values), PresetSegmentedControl, BeforeAfterSlider (draggable divider with handle, spring release), MeasurementOverlay, CaptureGuideOverlay (face silhouette frame that animates from neutral to green), InfoTimeline (recovery stages), ClinicCard, DisclaimerBanner, Watermark.
- Every component has a Compose @Preview in dark and light, RTL and LTR.

## Tech stack and architecture

The app is fully native Android: Kotlin and Jetpack Compose. The face engine lives in its own UI-free module so it can later be reused by an iOS or cross-platform shell.

| Area | Choice | Notes |
|---|---|---|
| Language / UI | Kotlin, Jetpack Compose, Material 3 (heavily themed) | Persian first, RTL; localization-ready |
| Camera | CameraX (Preview + ImageAnalysis + ImageCapture) | Front camera; analysis around 640x480, capture at full resolution |
| Face detection | MediaPipe Tasks Vision — Face Landmarker | LIVE_STREAM mode, GPU delegate with CPU fallback; landmarks, facial transformation matrix, and blendshapes enabled; .task model in assets |
| Rendering / warp | OpenGL ES 3.0 (GLSurfaceView or TextureView + EGL) | Triangle mesh over landmarks, deformation in the vertex shader |
| Architecture | MVVM + unidirectional data flow, Coroutines/Flow | One UiState per screen |
| DI | Hilt | |
| Navigation | Navigation Compose with type-safe routes | |
| Local storage | DataStore (settings), Room (saved simulations, from phase 5) | Saved images in app-private storage |
| Networking | Retrofit + OkHttp + kotlinx.serialization | Only clinic catalogue, remote config, contact requests |
| Images | Coil 3 | Clinic photos |
| Build | Gradle Kotlin DSL, version catalog, minSdk 26, latest stable targetSdk | |

Module layout:

- :app — entry point, navigation graph, DI wiring.
- :core:designsystem — theme, tokens, fonts, Nice components.
- :core:common — result types, dispatchers, utilities.
- :core:data — repositories, network, DataStore, Room.
- :core:config — remote config and feature flags (see Extensibility).
- :face:engine — camera pipeline, MediaPipe, smoothing, mesh, shaders, offscreen render, export. No Compose dependency.
- :face:geometry — pure-Kotlin math: vectors, face coordinate frame, falloff functions, measurements. Fully unit-tested.
- :procedures:api — the Procedure contract and parameter model.
- :procedures:rhinoplasty — the only procedure in the MVP.
- :feature:onboarding, :feature:capture, :feature:studio (live + photo simulation), :feature:compare, :feature:info, :feature:clinics, :feature:settings.

Live frame pipeline (all native, frames never cross into Compose):

1. CameraX delivers a frame.
2. MediaPipe returns 3D landmarks and the face transformation matrix.
3. A One Euro filter smooths landmarks over time.
4. Active procedures compute 3D displacements from the current parameter values.
5. The shader renders the camera texture through the deformed mesh to the screen.

## Extensibility

More procedures and features will be added after the MVP. Adding a new procedure must mean adding one module plus one config file, with no changes to the engine, the studio screen, or the comparison screen.

### Procedure plugin contract

```kotlin
interface Procedure {
    val id: ProcedureId                       // e.g. "rhinoplasty", later "lip_filler", "chin"
    val category: ProcedureCategory           // SURGICAL, INJECTABLE, NON_INVASIVE
    val region: FaceRegion                    // landmark indices + falloff radius
    val parameters: List<ParameterSpec>       // loaded from config
    val presets: Map<PresetLevel, ParameterValues>
    val requiredViews: Set<CaptureView>       // FRONT, PROFILE, THREE_QUARTER
    val measurements: List<MeasurementSpec>   // which readouts this procedure shows
    fun displacements(face: FaceGeometry, values: ParameterValues): Displacements
}
```

- Procedures register themselves through a Hilt multibinding (@IntoSet). The UI discovers them from a ProcedureRegistry; nothing lists procedures by hand.
- Parameters, limits, presets, display names, units, and info content come from assets/procedures/<id>.json, with an optional remote override (see below). Surgeons can change limits without a code change.
- Each JSON file has a schemaVersion; the loader validates it and refuses invalid values (e.g. a preset outside min/max).
- Text in procedure JSON is a localization key, never raw text.

### Combining procedures

The engine must support several active procedures at once (e.g. nose + chin later). Displacements from each procedure are summed per vertex, and each procedure's region falloff keeps effects local. The MVP UI exposes only one procedure, but the engine, the saved-simulation model, and the comparison screen must already handle a list of (procedureId, parameterValues).

### Remote config and feature flags

- A small JSON file on a self-hosted server (URL in BuildConfig) provides: enabled procedures, feature flags, procedure-parameter overrides, minimum supported app version, and clinic-catalogue URL.
- Cached locally; the app must work fully offline with the bundled defaults.
- New features ship behind a flag (e.g. generative_preview, clinic_consult_mode, lip_filler).

### Planned future features to leave room for

Do not build these now, but do not make design choices that block them:

- Additional procedures: lip filler, chin augmentation, jawline contouring, blepharoplasty, brow lift, cheek filler.
- Server-side generative "high-realism" render of a captured photo (open-source model on an Iranian GPU server). The engine's export pipeline should accept an optional post-process step.
- Clinic consultation mode: a clinic opens a user's saved simulation (with consent) and adjusts it together with the patient.
- User accounts with phone-number OTP; sync of saved simulations.
- iOS version reusing :face:geometry logic and the procedure JSON files.
- English UI (all strings already externalized; layout already mirror-safe).

## Features and screens

All user-facing text is Persian in strings.xml. Medical text (procedure info, recovery, risks) is placeholder content marked TODO_MEDICAL_REVIEW until a consulting surgeon approves it.

### 1. Splash and onboarding

- Animated splash: the "Nice" wordmark draws in as a single line, then fades to onboarding (under 1.2 s; skipped on later launches).
- Three short onboarding pages with large illustrations and one sentence each: see it on your face, decide with real information, your photos never leave your phone.
- Age gate: the user confirms they are 18 or older; otherwise the app does not continue.
- Disclaimer: the result is a simulation, not a guarantee and not medical advice; accepted with a checkbox. Acceptance and its version are stored.
- Camera permission request with a clear reason screen before the system dialog.

### 2. Home

- A procedure catalogue built from ProcedureRegistry: large, visual cards. In the MVP only rhinoplasty is active; future procedures can appear as "coming soon" cards controlled by remote config.
- A "My looks" row with recent saved simulations (from phase 5).
- Entry to clinics and settings.

### 3. Guided capture

- Captures the views the selected procedure needs (rhinoplasty: front, profile left or right, three-quarter).
- CaptureGuideOverlay shows the target framing for each view, with live checks and short Persian hints: face inside the frame, distance, head angle within range (from the transformation matrix), enough light (mean luminance), neutral expression (smile blendshapes low).
- When all checks pass, the guide turns green with a haptic tick and the photo is taken automatically (manual shutter also available).
- A progress indicator shows which views are done.

### 4. Studio (live and photo)

- Live mode: front camera with the procedure applied in real time.
- Photo mode: the same simulation applied to captured photos at full resolution; swipe between views and the change stays consistent across angles.
- Preset control: Natural, Moderate, Pronounced.
- "Fine-tune" bottom sheet with one NiceSlider per parameter, showing value and unit (mm, degrees, %).
- Press-and-hold anywhere to see the original.
- Save up to three variants ("looks") with different parameters for side-by-side comparison.

### 5. Compare

- BeforeAfterSlider with a draggable divider, side-by-side view, and quick toggle.
- Compare up to three saved looks.
- Optional measurement overlay (see Face engine), with values before and after, labeled "approximate".
- Neutral language only: numbers and lines, never "ideal", "flaw", or "disproportionate".

### 6. Export and share

- Save to gallery via MediaStore; share via the standard Android share sheet.
- Every exported image carries a small, legible watermark: "Nice · شبیه‌سازی" plus the short disclaimer.
- A designed before/after composite image (with the Nice wordmark) for sharing.

### 7. Procedure info

- For each procedure: short description, typical duration, recovery timeline (week 1, month 1, month 6, year 1) shown with InfoTimeline, common risks, and questions to ask a surgeon.
- Content loaded from the procedure JSON and string resources.

### 8. Clinics

- Clinic list loaded from a JSON catalogue on the server, with a bundled fallback.
- Each ClinicCard: name, neighborhood, doctor(s), specialty, price range in Toman for the selected procedure, date the price was last updated, and a "licensed" badge.
- Sort by distance (only if the user grants location; otherwise by neighborhood), price, or name. Default order never depends on payment; any paid placement appears separately with a clear "Ad" label.
- "Request a call" form: name, mobile number (Iranian format validation), optional note, and a separate, unchecked-by-default checkbox to attach the chosen simulation image. Submits to a configurable endpoint; in the MVP a stub implementation logs the request.

### 9. Settings

- Theme: system, dark, light.
- Delete all data (saved looks, cached photos, settings) with confirmation.
- View disclaimer and privacy policy again.
- About: version, open-source licenses screen.

## Face engine

The engine's quality decides whether users trust Nice. Core rule: only the procedure region moves. No skin smoothing, no color or lighting change, no other beautification of any kind.

### Landmarks

- Face Landmarker output: 478 3D landmarks, facial transformation matrix, and blendshapes; all three enabled.
- Landmark index sets per region (nose: dorsum, hump, tip, alae, columella, radix) are defined as named constants in the procedure module, each with a comment explaining it.

### Temporal smoothing

- One Euro filter per landmark coordinate, tunable (defaults around minCutoff 1.0, beta 0.01).
- Goal: the new nose is rock-steady when the head is still and does not lag during fast movement.
- If detection is slower than rendering, keep rendering with the last smoothed landmarks; never block the render thread.

### Mesh and rendering

- Triangle mesh from the landmarks (standard Face Mesh triangulation or Delaunay on projected points), plus fixed anchor points along the image border so nothing outside the face moves.
- Subdivide triangles inside the procedure region so curves stay smooth.
- Texture coordinates = original landmark positions in the camera image; vertex positions = displaced positions.
- Displacement falls off smoothly from the region center (e.g. a Gaussian or smoothstep on distance) to avoid visible seams.
- Camera frames are fed to the shader as an OES external texture.

### 3D consistency

- Displacements are defined in a face-local 3D coordinate frame (from the transformation matrix), not in image pixels, then projected back. Turning the head keeps the change consistent from every angle.
- Scale: one "face millimeter" is calibrated from the inter-canthal distance (default assumption 32 mm, configurable). All parameters are in these mm or in degrees.

### Rhinoplasty parameters (MVP)

The values below are temporary defaults, to be replaced by the consulting surgeon via assets/procedures/rhinoplasty.json. Sliders can never exceed min/max; this is what separates Nice from a toy filter.

| Parameter | Unit | Min | Max | Natural | Moderate | Pronounced |
|---|---|---|---|---|---|---|
| Dorsal hump reduction | mm | 0 | 4 | 1 | 2 | 3.5 |
| Tip rotation (upward) | degrees | -5 | 15 | 3 | 7 | 12 |
| Tip projection change | mm | -3 | 2 | -0.5 | -1 | -2 |
| Alar width reduction | % | 0 | 20 | 5 | 10 | 16 |
| Dorsal width reduction | % | 0 | 25 | 5 | 12 | 20 |
| Tip refinement | % | 0 | 30 | 8 | 15 | 25 |

### Measurements

- Each measurement is a pure function in :face:geometry that takes landmarks and returns a value with a confidence flag.
- MVP measurements: nasolabial angle and nasofrontal angle (profile view only), alar width to inter-canthal distance ratio (front view), facial thirds (front view).
- Unit tests with synthetic landmark sets that have known answers.

### Photo export

- For photo mode, render the same mesh and shader at full resolution into an offscreen framebuffer.
- Output JPEG quality 92 with watermark; the export pipeline exposes an optional post-process hook for the future server-side realism step.

## Performance, privacy, localization and build

### Performance

- At least 25 fps in live mode on a mid-range phone from the last few years (e.g. Samsung Galaxy A-series or Xiaomi Redmi Note); target 30 fps.
- Cold start to home screen under 2 s on the same class of device.
- A debug-only overlay shows fps, detection time per frame, and active delegate (GPU/CPU).
- GPU delegate with automatic CPU fallback; the app must never crash because a delegate is unavailable.
- When no face is visible, show the unmodified feed and a gentle hint.
- Watch thermals: if fps drops for a sustained period, lower analysis resolution automatically.

### Privacy and security

- No analytics, ads, or crash-reporting SDKs in the MVP.
- Temporary images in cacheDir, cleared when the session ends; saved looks only in app-private storage.
- Network access only for remote config, clinic catalogue, and contact requests, all over HTTPS.
- android:allowBackup="false"; screenshots are allowed (users will share).
- A privacy-policy screen bundled in the app.

### Localization and RTL

- Persian is the default and only shipped language in the MVP; an English values-en placeholder folder exists so the structure is ready.
- Every screen must render correctly in both RTL and LTR (check with Compose previews).
- Use Persian digits in Persian UI text via a formatter, not by hard-coding.

### Build, CI and APK delivery

- The project lives in a GitHub repository.
- .github/workflows/android.yml runs on every push to main and every pull request: JDK 17, Gradle cache, unit tests, lint, ./gradlew assembleDebug, then uploads the APK with actions/upload-artifact.
- A second job, triggered manually (workflow_dispatch) or by a v* tag, builds a release APK and publishes it on GitHub Releases so it can be downloaded directly on a phone.
- Release signing uses a keystore stored in GitHub Secrets; never commit keys.
- If the MediaPipe model file is not committed, a Gradle task downloads it at build time and verifies its checksum.
- README.md explains how to build locally in Android Studio and how to download the APK from GitHub Actions or Releases.

## Phases and acceptance criteria

Do the phases in this order. Start the next phase only after the project owner has installed and approved the previous phase's APK on their own phone.

1. Skeleton and CI: all modules, design-system package with theme tokens and fonts, an empty Persian RTL home screen in Nice styling, and the CI workflow. Accept: APK downloads from GitHub Actions and installs; dark and light themes both look finished.
2. Camera and landmarks: CameraX + MediaPipe with nose landmarks drawn over the feed, smoothing, and the debug fps overlay. Accept: landmarks track the face without visible jitter.
3. Deformation engine: mesh, shaders, procedure plugin contract, rhinoplasty with raw debug sliders. Accept: at least 25 fps on a mid-range phone, no visible seams, the new nose stays consistent when the head turns.
4. Studio: presets, fine-tune sheet, press-and-hold original, the landmark "scan" animation, haptics. Accept: the experience feels premium and smooth.
5. Guided capture, photo mode, compare, saved looks.
6. Measurements, export, watermark, share composite.
7. Onboarding, age gate, disclaimer, procedure info, settings, remote config.
8. Clinics and contact form with sample data.
9. Polish: test on several phones, performance tuning, accessibility pass, open-source licenses screen, release build for Cafe Bazaar.

## Out of scope for the MVP

Build none of these now, but keep the architecture ready for them (see Extensibility):

- Procedures other than rhinoplasty.
- Server-side generative realism.
- Accounts, login, payments.
- Clinic panel or booking.
- iOS.

## Never build

- Any feature where the app suggests which procedure a user needs or labels a facial feature as a flaw. The user always chooses the procedure.

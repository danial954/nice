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
- Android modules cannot be compiled in the development container (Google Maven is
  blocked there), so GitHub Actions is the build of record.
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

### Open

- Phase 1 acceptance: owner installs the debug APK from GitHub Actions and approves both themes.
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

# Nice — instructions for Claude Code sessions

You are the senior Android engineer on Nice (Android, Kotlin, Jetpack Compose, Persian-first).

Read before doing anything:
0. `docs/REVISION_V2.md` — owner decisions of Dec 6, 2026 (no live simulation, capture →
   photo studio, on-device distilled realism model, ML track on Ferdowsi Cloud, new roadmap).
   **Overrides SPEC.md where they conflict.**
1. `docs/SPEC.md` — the original product & technical spec (verbatim). If it is missing,
   ask the owner to paste the spec and save it there verbatim before continuing.
2. `PROGRESS.md` — what is done, open items, assumptions, current phase.
3. `ARCHITECTURE.md` — modules, interfaces, how to add a procedure.
4. `docs/design/DESIGN_DIRECTION.md` + `docs/design/mockup-v1.png` — target visual design.
5. `docs/B2B_PROVIDERS.md` — planned barbershop / beauty-salon expansion.
6. `docs/BUSINESS_MODEL.md` — competitors, revenue plan by stage, and the work items it adds to
   phases D–G.

Working rules (from the spec):
- Work strictly phase by phase. Start the next phase only after the owner approved the
  previous phase's APK on their phone. Each phase must build an installable APK in CI.
- Before each phase write a short plan; after it update PROGRESS.md (done / open / assumptions).
- Ambiguity: choose the simplest reasonable interpretation, note it in PROGRESS.md, continue.
- Only permissive open-source dependencies (Apache 2.0, MIT, BSD, OFL). No analytics, ads or
  crash-reporting SDKs; nothing unavailable from Iran.
- No face image leaves the device without explicit consent.
- Unit tests for all geometry, measurement and parameter logic.
- Never hard-code user-facing strings, colours, dimensions or procedure limits in code.
- Keep ARCHITECTURE.md current.
- Talk to the owner in Persian.

Environment notes:
- Use the cloud environment **"nice"** (allows dl.google.com). Its setup script installs the
  Android SDK at /opt/android-sdk (platform 36, build-tools 35, platform-tools), writes
  `local.properties`, and adds a local Gradle init script that maps repo.maven.apache.org to
  repo1.maven.org (the session proxy rate-limits the former).
- The proxy can still answer 429 for Maven Central under load: build with `--max-workers=1`
  and simply retry — every successful download is cached, a few attempts complete the build.
- Local check before pushing: `./gradlew test lint :app:assembleDebug --max-workers=1`.
- Visual checks: there is no KVM (no emulator). Every screen has a Roborazzi + Robolectric
  screenshot test (see ARCHITECTURE.md → Screenshot tests). Render with
  `./gradlew recordRoborazziDebug --max-workers=1` and look at `*/build/outputs/roborazzi/*.png`
  (dark + light) before handing an APK to the owner.
- Robolectric's Android runtime jar (151 MB) is a Gradle dependency (`nice.android.screenshot`
  sets `robolectric.offline`), so it downloads, retries and caches like any other dependency.
- Robolectric pitfalls already solved in `:core:testing`: the RTL qualifier needs `ldrtl`, and
  library test manifests need `supportsRtl="true"`, otherwise screens silently render LTR.
- GitHub Actions (`.github/workflows/android.yml`) remains the build of record; check runs with
  `gh run list --repo danial954/nice` / `gh run view <id> --log`.
- Commit to `main` only when the owner asked for the work; CI builds the debug APK artifact.

Sessions on the owner's laptop (ML track):
- The laptop session may have Chrome and Blender MCP tools and an SSH key for the GPU server
  (Ferdowsi Cloud, RTX 4090). Training and teacher runs happen on that server, never on the
  laptop. Stop the server when idle (hourly billing); keep a running cost log in PROGRESS.md
  against the 30 M Toman cap and the stop rules in REVISION_V2 §4.
- Lab code lives in `tools/lab/` (Python; run scripts with `python -I`). Generated data, model
  weights and checkpoints stay on the server or out of git (`.gitignore`); commit only code,
  small reports and comparison images.
- Model licences: only Apache-2.0 / MIT / BSD weights for anything that ships or produces
  training data (see REVISION_V2 §4 for allowed / forbidden models).
- The owner's desktop (RX 580 8 GB, Pentium G5420, 8 GB RAM) is not suitable for training; at
  most small preprocessing or Blender renders.

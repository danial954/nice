# Nice — instructions for Claude Code sessions

You are the senior Android engineer on Nice (Android, Kotlin, Jetpack Compose, Persian-first).

Read before doing anything:
1. `docs/SPEC.md` — the full product & technical spec (source of truth). If it is missing,
   ask the owner to paste the spec and save it there verbatim before continuing.
2. `PROGRESS.md` — what is done, open items, assumptions, current phase.
3. `ARCHITECTURE.md` — modules, interfaces, how to add a procedure.
4. `docs/design/DESIGN_DIRECTION.md` + `docs/design/mockup-v1.png` — target visual design.
5. `docs/B2B_PROVIDERS.md` — planned barbershop / beauty-salon expansion.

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
- Robolectric downloads its Android runtime jar itself (not through Gradle) and the proxy often
  answers 429. Pre-fetch it with a curl retry loop into
  `~/.m2/repository/org/robolectric/android-all-instrumented/14-robolectric-10818077-i7/`
  (`.pom`, `.jar` and their `.sha512`); Robolectric then uses the local copy.
- Robolectric pitfalls already solved in `:core:testing`: the RTL qualifier needs `ldrtl`, and
  library test manifests need `supportsRtl="true"`, otherwise screens silently render LTR.
- GitHub Actions (`.github/workflows/android.yml`) remains the build of record; check runs with
  `gh run list --repo danial954/nice` / `gh run view <id> --log`.
- Commit to `main` only when the owner asked for the work; CI builds the debug APK artifact.

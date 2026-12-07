# Nice v2 — architecture revision (owner decisions, Dec 6, 2026)

> This document **overrides docs/SPEC.md wherever they conflict**. SPEC.md stays the verbatim
> original; everything not mentioned here (brand, design system, module rules, privacy defaults,
> procedure JSON, clinics, B2B notes) still applies.

## 1. Why the revision

The owner tested the phase-3 rework build (live GL grid warp with anatomical rhinoplasty fields):
"not bad, but not acceptable as a real app", clearly behind results from generative image AI.
Root causes, agreed with the owner:

1. A geometric warp only moves existing pixels. A new nose needs new pixels: changed
   shading/highlights, nostril areas that were hidden, background where a hump was removed.
   Generative models re-synthesise these; a warp cannot.
2. Live mode forces a 640×480 analysis image and a ~30 ms budget per frame, and Face Landmarker
   is weakest in full profile — the view that matters most for rhinoplasty.
3. Rhinoplasty is mostly a profile story (hump, tip rotation/projection, nasolabial angle); the
   front selfie shows little of it.
4. Arm's-length selfies enlarge the nose by roughly 30 % versus a 1.5 m portrait (perspective).
5. General image AIs look "better" partly because they also smooth skin and relight the face —
   which must not happen in Nice outside the nose.

## 2. Decisions

| # | Decision |
|---|---|
| D1 | **No live simulation.** The live camera is used only for guided capture (framing, distance, yaw, light, expression). All simulation runs on captured still images at full resolution. Spec's live-mode fps targets no longer apply. |
| D2 | **Capture = short guided video sweep** (3–5 s head turn, voice/haptic prompts); the app picks the best frames for front, three-quarter (L/R) and profile. Modes: "with a helper" (rear camera ~1 m, 2× zoom, recommended) and "alone" (front camera, distance warning). Gallery import allowed with a lower-accuracy label. |
| D3 | **Output = stills** (front / ¾ / profile) + an optional 2–3 s "morph" clip (original → result) for sharing. No simulated video in v2. |
| D4 | **Two-layer engine.** Layer 1: our geometry (landmarks on the full-res crop, profile silhouette snapping, styles + sliders → target shape, instant warp preview). Layer 2: a **realism refiner** that repaints only inside the nose mask, conditioned on the warped image (**method B**: geometry decides the shape, AI makes it photoreal). Result is composited back inside the mask only — pixels outside the mask are always the original. Output is re-checked with landmarks; a result that drifts from the target shape is rejected. |
| D5 | **Layer 2 runs on the phone** via a distilled model (see §4). A server (Ferdowsi Cloud GPU, Iran) running the open "teacher" model is the **fallback** (weak phones, or if the quality gate fails). Behind a provider-agnostic `RealismEngine` interface so the backend can change without touching the studio. Foreign AI APIs (fal.ai, Gemini, OpenAI) are *not* used in production: sanctions/payment/ToS risk, cost, privacy. |
| D6 | **Nose styles**: طبیعی / نیمه‌فانتزی / فانتزی (+ possibly a straight "male" style). A style is a parametric template (dorsal profile curve, nasolabial angle range, tip projection/definition, alar base ratio), fitted to the user's own anatomy and kept within surgical limits; defined by the consulting surgeon in procedure JSON; male/female defaults. Users pick a style, then an intensity slider; the six surgical sliders move into a collapsible "fine-tune" section (all parameters in a future clinic mode). |
| D7 | **Beauty tolerance**: results may look slightly better than reality (owner decision; the disclaimer says results are not guaranteed). The hard rule remains: **nothing changes outside the nose mask** (no skin smoothing, no relighting). |
| D8 | **Privacy**: with on-device layer 2 the spec promise holds — the face image does not leave the phone. If the server fallback is used, only a mid-face crop is sent, after consent (terms checkbox at first launch + one-line notice at first use), processed in Iran and not stored. |
| D9 | **App size**: under 100 MB total is acceptable (base app ~25–40 MB + distilled model ≤ 60 MB, bundled or downloaded on first use from a host in Iran). |

## 3. Cost analysis (summary of the discussion)

- Foreign API per edit (2026 prices): cheap ≈ $0.01, mid ≈ $0.04 (FLUX Kontext pro, Gemini 2.5
  Flash Image), premium $0.08–0.15. With ~6.5 renders per session, a viral day (10 k users) would
  cost $1.2 k–10 k without a cap → rejected as the production path.
- Self-hosted teacher on Ferdowsi Cloud RTX 4090 (≈ 93 k Toman/h): ≈ 100–200 Toman per render
  (500–1000 renders/h, to be measured) → a viral day ≈ $25–50. Always-on fallback card
  ≈ 57–67 M Toman/month (half if only daytime).
- On-device distilled model: zero marginal cost.
- Slider economy (only relevant for server/API backends): sliders never call the backend directly;
  instant geometric preview, refine after release, cache by (photo, style, params) hash, daily
  budget cap + per-install quota on the server.

## 4. Distillation plan

- **Teacher**: open, commercially licensed edit model on Ferdowsi Cloud — candidates
  Qwen-Image-Edit (Apache 2.0, ~20 B, fp8 on a 24 GB 4090) and FLUX.1-schnell (Apache 2.0) for
  synthetic base faces / img2img. **Not allowed**: FLUX.1-dev / Kontext-dev (non-commercial),
  SD 1.5 / SDXL (OpenRAIL, outside the permissive list), FFHQ-trained weights / FLAME / BFM
  (non-commercial). Re-check licences at decision time.
- **Data**: fully synthetic faces (diverse, Iranian features, front/¾/profile, thick/thin skin,
  beards, glasses) → our geometry warp → teacher refine (method B) → filtered by landmark check.
  Optional auxiliary pairs rendered in Blender from CC0 MakeHuman heads (exact nose changes with
  physically correct shading). No real user photos.
- **Student**: small image-to-image refiner (crop 512–768 px, mask-conditioned), ≤ 60 MB,
  LiteRT (TFLite) with GPU delegate, CPU fallback.
- **Quality gate before shipping on-device** (owner-approved): ≤ **5 s** per refine on the
  owner's Redmi Note 12 Pro (Dimensity 1080), ≤ 60 MB, passes a blind A/B test against the
  teacher. Otherwise ship with the server fallback and keep training.

### Budget and timeline (owner cap: 30 M Toman on Ferdowsi Cloud)

| Step | Time | Cost (Toman) | Stop rule |
|---|---|---|---|
| Phase A — teacher selection, blind test A vs B, throughput | 1–2 wk | 1–2 M | teacher quality not acceptable → rethink before spending more |
| Distill 1 — pilot (~3 k pairs, one run) | 1–2 wk | 3–4 M | student far from teacher → stop (≤ 6 M spent in total) |
| Distill 2 — full (~15 k faces, ~30 k teacher edits, 3–4 runs) | 2–4 wk | 12–20 M | |
| Convert + gate on the phone | 1–2 wk | ~0 | |
| Reserve | | ~4 M | |

Estimated chance of passing the 5 s gate: ~65–75 % (judgement, not measured). Main risks:
profile-view quality, GPU-delegate op support on Mali/Adreno.

## 5. New roadmap (replaces spec phases 3–9)

Two parallel tracks; phases 1–2 and the phase-3 engine code are reused (grid warp, rigid fit,
procedure JSON, rhinoplasty fields, lab).

**ML track (Ferdowsi Cloud, from the owner's laptop session):** Phase A → Distill 1 → Distill 2 →
on-device gate (≈ 6–10 weeks).

**App track (repo):**
1. **B — Guided capture**: video sweep, best-frame selection, quality checks, helper/alone modes.
2. **C — Photo studio**: full-res landmarks + silhouette snapping, styles, intensity + fine-tune
   sliders, `RealismEngine` (geometry-only preview first), before/after, press-and-hold original,
   "analysing" scan animation.
3. **D — Looks, compare, measurements, export** (watermark, share composite, morph clip).
4. **E — Onboarding, age gate, disclaimer/terms (incl. processing consent), procedure info,
   settings, remote config.**
5. **F — Clinics / providers** (sample data, contact form).
6. **G — Polish, multi-phone tests, licences screen, Cafe Bazaar release.**

Each app phase still ends with an APK the owner approves on the phone. Estimated ~3–4 months to
release; the ML gate result is known around week 8–10.

## 6. Ferdowsi Cloud (ferdowsi.cloud) — facts from the owner's page snapshots (Dec 6, 2026)

- RTX 4090 24 GB, Ubuntu, hourly: 8c/16 GB/100 GB 79,300 T/h · **16c/32 GB/150 GB 92,850 T/h
  (recommended: 16 GB RAM is too little to load a 20 B model)** · 32c/64 GB/200 GB 119,200 T/h ·
  2×4090 184,200 T/h. A100 40 GB 16c/32 GB 197,850 T/h; 2×A100 390,250 T/h.
- Stop/start keeping data; API for automation; "anti-sanction" unlimited internet with own DNS
  for packages; free test + 100 k Toman credit; refund guarantee; 50 % prepay instalments;
  grants (national AI HQ up to 200 M Toman, LabZent up to 100 %, students 30 %). Data centres at
  Ferdowsi University and Khajeh Nasir University.
- **To verify in the free test**: `nvidia-smi`; access to huggingface.co and PyPI
  (`curl -sI https://huggingface.co | head -3`, `pip download numpy`); whether a stopped server
  still bills for disk; real 4090 stock.
- Other Iranian providers seen (search snippets only): gpu24.ir (4090 from 141 k T/h),
  IranServer (4090 189 k T/h, Shiraz, out of stock), Lexoya (suspiciously cheap monthly price —
  ask), GPURUN.

## 7. Open items for the owner

1. Free test on Ferdowsi Cloud + the three checks above.
2. 5–10 sample photos (front / ¾ / profile) with consent; ideally a couple of real post-op pairs.
3. The generative-AI images the owner compared against (tool name + samples) as a quality
   reference for phase A.
4. Consulting surgeon for the style definitions (and later real before/after data).
5. Whether to apply for the AI-HQ / LabZent grants.

## 8. Revision v2.1 (Dec 6, 2026, owner decision) — overrides D5, part of D8 and §4–§5 above

- **Distillation is postponed.** No Ferdowsi GPU in stock and no sign it frees up. Launch with a
  hosted generative image model; revisit distillation (§4) only once there are enough users,
  API cost exceeds a ceiling, or the provider proves unstable. Training GPUs may then be rented
  abroad (training only; synthetic data; never user photos).
- **Layer 2 (D4) via an API** behind `RealismEngine`. The owner has an API key for an **Iranian
  provider that offers GPT Image 2.6** (Rial billing). Start with that provider; keep the
  interface provider-agnostic and allow a second provider as fallback.
  - The API key never goes into the APK or the repository. Requests go through a small relay
    server of ours (VPS in Iran, no GPU): auth (e.g. SMS code), per-user daily quota, provider
    fallback, no image storage.
  - Sliders never call the API: the instant preview is our on-device warp; only "make it real"
    sends one request. Cache results.
- **Privacy (replaces D8's server clause):** the provider likely forwards to a foreign model, so
  the consent text must say the mid-face crop may be processed outside Iran by a third party and
  is not stored by Nice. Send only the crop, after explicit consent.
- **Findings from manual tests on Infinall (owner account, synthetic faces, Low quality):**
  - GPT Image 2 makes a visible, natural nose change but **re-renders the whole image** (mean
    abs pixel diff vs. input: 22 global, 30 background — framing shift, lighter background,
    smoother skin, iris/lip colour changes).
  - FLUX.2 Pro keeps the image intact (diff ≈ 3) but **barely changes the nose** (nose diff ≈
    background noise), even with a firm prompt (not measured).
  - ⇒ D4 is confirmed: our geometry sets the target shape; the model output is used **only
    inside the nose mask** and composited onto the original; then the landmark check.
  - Infinall has no public API → not usable in production. Samples (not in git):
    `Documents\Nice-samples\infinall-test`.
- **Roadmap v2.1 (app track only):** B guided capture → C photo studio (warp on stills, styles,
  sliders; demoable without AI) → D realism via API (`RealismEngine`, relay server, consent,
  mask composite, landmark check; pick the model with ~20 of the owner's own samples) →
  E compare / save / export → F clinics → G polish + Cafe Bazaar release.

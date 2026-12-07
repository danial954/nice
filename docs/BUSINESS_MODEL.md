# Nice — business model plan (Dec 7, 2026)

> Status: **plan agreed in principle with the owner**, not yet final. Prices, free quotas and the
> clinic-lead model are decided only after the measurements and the legal check listed below.
> Rules from CLAUDE.md / SPEC still apply: no ads, no analytics or ad SDKs, no face image leaves
> the device without explicit consent, no selling or sharing of user data.

## 1. Market snapshot (Cafe Bazaar, Myket, web — Dec 7, 2026)

- **Warp photo editors** (mostly foreign, also on Bazaar/Myket): manual pixel push, no geometry,
  no AI. High demand, low quality. E.g. Tooska "ویرایشگر عکس صورت" ~460 k installs, Face Warp
  ~100 k, "Rhinoplasty" (Selfie Photo Apps) ~80 k, smaller nose editors 2–11 k (install counts
  from the store pages).
- **Rhinobot (Pezeshk24)**: the most relevant Iranian competitor. Not an app: users send photos
  via Bale or Instagram and receive a "design"; styles طبیعی / نیمه‌فانتزی / فانتزی (the same
  vocabulary as Nice). Business = leads for its own surgeons. Compares itself with ChatGPT /
  Gemini, so users already try general image AIs for this.
- **Foreign rhinoplasty apps** (not in Iranian stores): MyNose (whole journey, has Persian),
  ProNose AI, NoseLook, FaceTouchUp, Perfect Corp (B2B for clinics).
- Nothing found on Bazaar/Myket that does guided multi-view capture + surgeon-defined styles +
  nose-only realism. Myket search is weak; small apps may have been missed.

**Positioning:** instant, on your own phone, nose only (the rest of the face untouched), no
photos sent over Instagram; quality bar = better than ChatGPT / Gemini edits.

## 2. Principles

1. The main variable cost is the realism API ("make it real"). Everything free runs on the phone
   (capture, styles, sliders, geometric preview, compare, save).
2. The money in this market is in connecting a user to a surgeon; seeing the result is a small
   purchase, the operation is a large one.
3. Revenue must fit the product rules: no ads, no data sales, clinic sharing only with explicit,
   per-clinic consent.

## 3. Revenue streams (in order of time)

| Stream | Who pays | What |
|---|---|---|
| 1. Realism credits (freemium) | user | a few free realism renders, then credit packs via Cafe Bazaar in-app billing |
| 2. Clinic referral | clinic | consultation requests (with photos/design only on the user's consent) to member clinics |
| 3. Clinic edition (B2B) | clinic / later salon | subscription: in-office use on a tablet, clinic branding, surgeon-defined styles, higher render quota |

## 4. Stages

### Stage 0 — now (app phases C, D)
- Build, do not charge yet: per-user render counter and daily quota in the relay server; phone
  number + SMS-code login (needed for quota and for leads).
- **Measure the real cost per render**: provider price in Rial × (1 + share of renders rejected
  by the landmark check). No pricing before this number exists.
- Draft terms of use, privacy policy, "results are not guaranteed" text.

### Stage 1 — first release (after phase G, ~3 months)
- Free: capture, styles, sliders, geometric preview, before/after, save.
- Free but limited: e.g. 3 realism renders per user (final number after the cost measurement).
- Credit packs via Bazaar in-app billing, e.g. 10 / 30 renders and a "consultation pack" with a
  PDF to take to the surgeon. Price ≥ 3 × API cost (store fee, tax, overheads; check Bazaar's
  current fee first).
- Goal of this stage is measurement, not profit: installs → complete capture → first render →
  purchase.

### Stage 2 — clinic referral (phase F, weeks after release)
- "Request a consultation with this design" on the result screen; the user explicitly chooses
  what is sent (photos, design, phone number) and to which clinic.
- Start with 3–5 clinics in one or two cities. Contract options:
  - A: fixed fee per verified lead (preferred start, low price, a few free leads for trust);
  - B: fee only for consultations that happened in person;
  - C (fallback if per-patient fees are not allowed): monthly listing subscription.
- **Before this stage**: legal check of the Medical Council rules on physician advertising and
  paid patient referral.

### Stage 3 — clinic edition (B2B, ~6 months after release)
- Office mode on a tablet: the surgeon captures and designs in front of the patient, all
  parameters open (same core as the app).
- Paid features: clinic logo/watermark, surgeon-defined styles (procedure JSON), patient archive
  on the clinic's device, high render quota, consultation PDF.
- Monthly / yearly tiers by render volume. Value: what Rhinobot does by messenger and staff,
  instant and in the office.
- Later: barbershops / beauty salons (`docs/B2B_PROVIDERS.md`) as a separate product once the
  market is proven.

### Stage 4 — cost optimisation (when volume is high)
- If API cost exceeds an agreed ceiling, restart on-device distillation (REVISION_V2 §4); renders
  become nearly free and the free quota can grow.

## 5. Not doing
- Banner ads or ad SDKs; selling or sharing user data or photos (also not anonymised).
- A monthly subscription for consumers (rhinoplasty users are one-off; credits fit better).
- Pricing before the real API cost is measured.

## 6. Numbers to record from day one
Only in our relay server, aggregated, never images: renders and cost per render; share of users
who buy after the free quota; consultation requests and conversion to in-person visits (from
clinic reports).

## 7. Work items added to the app roadmap

| Phase | Item |
|---|---|
| D (realism via API) | relay server: SMS-code login, per-user daily quota, render counter and cost log; cost-per-render measurement |
| E (compare / save / export) | consultation PDF (photos, design, parameters, disclaimer) |
| F (clinics) | "request a consultation with this design", per-clinic consent of what is sent, clinic list for the pilot clinics |
| G (polish + release) | Cafe Bazaar in-app billing (credit packs), terms/privacy/disclaimer screens, free-quota UI |
| later | clinic edition (office mode, branding, surgeon styles, archive), salon product |

## 8. Owner decisions pending
1. Legal advice on paid leads in medicine (before stage 2).
2. Clinics / surgeons for the pilot (the consulting surgeon for the styles is a natural first B2B
   customer).
3. The provider's Rial price per GPT Image render (needed for pack prices).

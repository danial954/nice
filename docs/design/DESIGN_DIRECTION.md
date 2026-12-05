# Design direction (owner feedback, after phase 1)

Reference mockup from the owner: [`mockup-v1.png`](mockup-v1.png). It is the target look for
the whole app. It refines — does not replace — the spec's design system (dark hero theme,
champagne-rose primary, Vazirmatn, calm motion). Apply what belongs to the current phase;
later screens follow it when their phase comes.

## What the mockup establishes

General
- Dark, warm, glossy: near-black background with soft rose-gold light sweeps behind content.
- The "Nice" wordmark is drawn in the **primary (rose) colour**, light/regular weight, larger
  than in phase 1. Tagline "قبل از تصمیم ببین" under it in textSecondary.
- App icon: rose-gold **single-line portrait of a woman's profile with flowing hair** on a dark
  rounded square (more elegant/feminine than the phase-1 bare profile line).
- Large rounded cards (≈20dp), pill primary buttons with an arrow/chevron, thin outline icons.
- **Bottom navigation bar** on main screens: خانه · کلینیک‌ها · تنظیمات · بیشتر, active item in
  primary with label; inactive textSecondary.

Screens (phase in brackets)
- Onboarding/splash [7]: full-bleed portrait photo, wordmark + tagline over it, page dots,
  full-width pill "شروع کنید".
- Home [1 revision → 3/5]: header wordmark + bell icon; hero card "شبیه‌سازی جراحی بینی / با
  جزئیات واقعی" with a profile photo and pill CTA "مشاهده شبیه‌سازی"; "کارهای من" (my looks)
  row of square thumbnails with "مشاهده همه"; two tiles: کلینیک‌ها and اطلاعات جراحی.
- Capture [5]: face frame with **corner brackets** and a centre guide line; hint pill at the
  top ("صورت خود را در کادر قرار دهید"); three green check chips under the frame
  (نور روبه‌رو، نور کافی، چهره معمولی); round white shutter, gallery thumbnail, camera switch.
- Studio [4]: top segmented control قبل / بعد; vertical before/after divider with a round
  handle; preset segmented control طبیعی / متوسط / مشخص; "تنظیمات پیشرفته" panel with sliders
  showing value + unit (mm, °); pill "ذخیره نتیجه".
- Compare [5]: profile split view with divider handle; toggle "مقایسه بدل / قبل و بعد".
- Procedure info [7]: soft 3D render of a nose on a grid; recovery timeline as a vertical
  line with dots (هفته اول، ماه اول، ماه ششم).
- Clinics [8]: search field with filter icon; filter chips همه / نزدیک من / قیمت مناسب;
  rows with photo, name, neighbourhood, price range in Toman, green "مجاز" (licensed) badge.
- Settings [7]: grouped list rows with outline icon at the start and chevron at the end
  (ظاهر برنامه، حریم خصوصی، درباره نایس، سوالات متداول، مجوزهای برنامه، حذف همه داده‌ها),
  version card at the bottom.
- Success [5/6]: large outlined check with sparkle, "شبیه‌سازی شما با موفقیت ذخیره شد",
  primary "اشتراک‌گذاری" + outlined "بازگشت به صفحه اصلی".

## Live camera landmarks (owner request)

In live camera / scan mode show **more landmark points** so the app looks precise and
intelligent: render a dense dot field from the full 478-point Face Landmarker mesh (small dots,
`measure` colour, low alpha), with the procedure region's points slightly brighter. The signature
"scan" sweep (≈900 ms) passes over the full mesh, then the dense field settles to a subtle level.
Must stay rock-steady (One Euro filtered) and must never hide the nose result itself.

## Imagery

The mockup uses photographs of a real-looking woman. Shipping such photos needs images the
project is licensed to use (owner-provided or properly licensed); until then use line-art
placeholders in the same composition. Do not use AI-generated faces presented as real
patients/results.

## Rules that still apply

- Neutral language: no "ideal", "flaw", "fix your nose"; no urgency.
- The studio never changes skin, colour or lighting for medical procedures.
- All text in strings.xml, all colours/sizes in theme tokens.

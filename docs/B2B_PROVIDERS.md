# Planned expansion: barbershops and beauty salons (B2B)

Owner decision (after phase 1): besides licensed clinics, **men's barbershops** (آرایشگاه
مردانه) and **women's beauty salons** (سالن زیبایی زنانه) will become B2B customers.

Status: **not in the MVP phases yet** — scope, timing and which services to simulate are still
to be decided with the owner. Until then, build the MVP so this needs no rewrite:

## Architecture consequences

1. **Generic providers instead of clinics-only** (phase 8): the catalogue model is a
   `Provider` with `type: CLINIC | BARBERSHOP | BEAUTY_SALON` (string key from JSON, so new
   types need no code change), services offered per provider, price ranges per service,
   licence/verification badge per type. The clinic list UI is a filtered provider list.
   Contact/"request a call" flow is shared.
2. **Procedure categories**: the plugin contract stays the same; future categories such as
   `GROOMING` (beard, hairline) and `MAKEUP`/`HAIR` are added to `ProcedureCategory` when the
   first such procedure ships. Medical-only behaviour (age gate wording, medical disclaimer,
   recovery timeline) is keyed off the category, not hard-wired.
3. **Rendering kinds**: medical procedures are pure geometric warps (no colour/lighting change
   — a core trust rule). Salon services (hair colour, makeup, beard shape) need appearance
   changes. Keep the engine's render pipeline open for an additional, per-procedure
   **appearance pass** (masked recolour/overlay) and the planned post-process hook; the
   "no colour change" rule stays mandatory for SURGICAL/INJECTABLE procedures.
4. **Separate trust language**: salon looks are styling previews, not medical simulations;
   watermark/disclaimer text comes from the procedure category.
5. Ranking rule stays: default order never depends on payment; paid placement clearly "Ad".

## Open questions for the owner

- Which salon/barbershop services should be simulated first (beard styles, haircut, hair
  colour, brows, makeup)?
- Is this before or after the rhinoplasty MVP ships on Cafe Bazaar?
- B2B side: do providers get a panel (out of MVP scope today) or is it catalogue + leads only?

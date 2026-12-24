// The chin of the lens: which form it aims at, and how the face gives way. Pure numbers, no drawing: engine.js draws it, chin.test.mjs checks it.
//
// Measured on real people (VYC-25L, 33 people, 4 mL each, PMC12310882): one month after a full treatment the chin stands 3.75 mm further
// out and the scanner counts 6.3 cc more. That is the middle of the slider. Its end is overdone on purpose.
// Injectors work at a few places (PMC12310882, PMC9241653, PMC11452099): the tip for projection, below it for length, both sides for width.
// A man's chin is about as wide as his mouth, a woman's as wide as the space between her eyes; hence the forms.
//
// All lengths are cm on a face of average size, in the head's own frame: x to the side, y up, z out of the face.

export const MEDIUM = 0.6; // slider position of one full treatment
const softMax = (a, b, k) => k * Math.log(Math.exp(a / k) + Math.exp(b / k));

/**
 *   push   : how far the tip comes forward. The same for everybody: from the front the landmark model reports nearly the same chin for all.
 *   height : chin height the form aims at (lower edge of the mouth line to below the chin), which the landmarks do show; a chin that has it gets `least`.
 *   side   : what both sides get, and where they are: 0 = as far apart as the inner corners of the eyes, 1 = as the corners of the mouth.
 *   wide   : how far the push spreads to the sides.
 */
export const CHINS = {
  natural: { push: 0.36, height: 4.9, least: 0.08, most: 0.28, side: 0.12, place: 0.7, wide: 2.3 },
  slim: { push: 0.33, height: 5.2, least: 0.2, most: 0.42, side: 0, place: 0, wide: 1.95 },
  square: { push: 0.31, height: 4.8, least: 0.05, most: 0.2, side: 0.3, place: 1.05, wide: 2.5 },
};
// The fold below the lip is filled along with the chin (injectors fan some into it too, PMC10980616), in the middle and below both corners of the mouth:
// on a half-turned head the outline runs there. It keeps the depth it had; without this the chin looks like a ball. Share of the push (and of what the sides get) at the fold; less
// beyond the middle of the slider, because a fold filled up altogether (usual depth: 4 +- 2 mm) looks unnatural.
const FILL = 0.47, FILL_BOLD = 0.37, WITH_SIDES = 0.3, BELOW_CORNER = 0.43;
const BOLD = { push: 2.4, height: 0.35, least: 2.2, most: 2.1, side: 2.4 }; // end of the slider, against the middle

/** Added height for a chin `have` cm high. */
export const chinGrowth = (have, { height, least, most }) => -softMax(-softMax(height - have, least, 0.03), -most, 0.02);

/** What a form asks for at one position of the slider. */
export function chinWish(form, volume, have) {
  const c = CHINS[form] || CHINS.natural, past = Math.max(0, (volume - MEDIUM) / (1 - MEDIUM)), part = Math.min(1, volume / MEDIUM);
  const bold = { height: c.height + BOLD.height, least: c.least * BOLD.least, most: c.most * BOLD.most };
  const long = chinGrowth(have, c), more = Math.max(chinGrowth(have, bold), long);
  return {
    push: c.push * (part + past * (BOLD.push - 1)), fold: (c.push + WITH_SIDES * c.side) * (part * FILL + past * (BOLD.push - 1) * FILL_BOLD), long: long * part + (more - long) * past, side: c.side * (part + past * (BOLD.side - 1)),
    place: c.place, wide: c.wide,
  };
}

/** Height of the person's own chin; an open mouth changes nothing. `f`: landmarks in the head's frame. */
export const chinHeight = (f) => Math.hypot(f[14 * 3 + 1] - f[152 * 3 + 1], f[14 * 3 + 2] - f[152 * 3 + 2]);

export const SITES = 7;
/** The places of injection: where, what they add (a vector), and how far each reaches: sideways, up, down, forward and back. */
export function chinSites(f, { push, fold: fill, long, side, place, wide }) {
  const mark = (i) => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]], mean = (a, b, t) => a.map((v, q) => v + (b[q] - v) * t);
  const tip = mean(mark(200), mark(199), 0.75), low = mark(152), fold = mean(mark(18), mark(200), 0.35);
  const room = Math.max(0.6, Math.min(1.5, (f[17 * 3 + 1] - tip[1]) / 2.4)); // the lower lip must stay where it is
  const eyes = Math.abs(f[362 * 3] - f[133 * 3]) / 2, mouth = Math.abs(f[291 * 3] - f[61 * 3]) / 2, x = eyes + (mouth - eyes) * place;
  const beside = (s) => ({ at: [low[0] + s * x, low[1] + 0.75, low[2] - 0.05 * x * x], give: [s * 0.55 * side, -0.35 * side, 0.75 * side], reach: [1.35, 1.25 * room, 1.7, 2.2] });
  const corner = (i) => { const c = mean(mark(18), mark(i), 0.8); return { at: [f[i * 3], c[1] - 1.1, c[2]], give: [0, 0, BELOW_CORNER * fill], reach: [0.85, 0.85, 0.85, 2.2] }; };
  return [
    { at: tip, give: [0, 0, push], reach: [wide, 1.08 * room, 3.6, 2.8] }, // reaches far down: the lower edge comes forward with the tip, so the front stays flat
    { at: low, give: [0, -long, 0.15 * long], reach: [wide * 0.95, 1.9 * room, 2.6, 2.6] },
    { at: fold, give: [0, 0, fill], reach: [wide, 0.76 * room, 0.75, 2.3] }, // ends short of the lower lip, which stays where it is
    corner(61), corner(291),
    beside(-1), beside(1),
  ];
}

/** Share of a site's effect at a place `d` (cm) away from it. bump() in the shaders is the same. */
export function siteShare([dx, dy, dz], [side, up, down, depth]) {
  const t = Math.min(1, Math.max(0, (dy + 0.6) / 1.2)), high = down + (up - down) * t * t * (3 - 2 * t);
  return Math.exp(-((dx / side) ** 2 + (dy / high) ** 2 + (dz / depth) ** 2));
}

/** What all sites together add at a place of the face. */
export function chinShift(p, sites) {
  const sum = [0, 0, 0];
  for (const { at, give, reach } of sites) {
    const k = siteShare(p.map((v, q) => v - at[q]), reach);
    for (let q = 0; q < 3; q++) sum[q] += k * give[q];
  }
  return sum;
}

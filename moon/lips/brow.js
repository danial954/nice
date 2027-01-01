// The brows of the lens: which form it aims at, and how the skin around them gives way. Pure numbers, no drawing: engine.js draws it, brow.test.mjs checks it.
//
// Measured on real people: long after an endoscopic brow lift the brow stands 3.3 mm higher above the inner corner of the eye, 3.9 above its middle and
// 4.4 above the outer corner (12 studies put together, PMC11834984). Botulinum toxin under the tail alone lifts 1.0 mm above the pupil and 4.8 above the
// outer corner (22 people, PMID 10724275). That is the middle of the slider. Its end is overdone on purpose.
// The skin only slides over the bone, nothing is added: no new light, the eye itself stays as it is, the forehead takes up what comes from below.

import { dose, facing, fillUp, mean, pictureShare } from './sites.js';

// landmarks from the head of the brow to its tail (lower and upper edge), and the corners and the top of the eye below it
const SIDES = [
  { side: -1, low: [55, 65, 52, 53, 46], high: [107, 66, 105, 63, 70], inner: 133, outer: 33, lid: 159 },
  { side: 1, low: [285, 295, 282, 283, 276], high: [336, 296, 334, 293, 300], inner: 362, outer: 263, lid: 386 },
];

/**
 * What a form aims at is measured on the person's own brow (browForm), all in cm:
 *   of    : 'height' of the brow above the eye, 'tail' = how much higher its tail runs than its head, 'arch' = how far its top stands above both.
 *   aim   : the value aimed at; the brow gets what is missing, between `least` and `most`.
 *   along : how the lift is shared from the head of the brow to its tail.
 *   out   : share of the lift that goes to the side at the tail.
 */
export const BROWS = {
  natural: { of: 'height', aim: 2.57, least: 0.27, most: 0.46, along: [0.84, 1, 1.12, 1.14, 1.08], out: 0.1 },
  long: { of: 'tail', aim: 0.46, least: 0.3, most: 0.5, along: [0, 0.09, 0.68, 1.06, 1.12], out: 0.3 },
  arched: { of: 'arch', aim: 0.74, least: 0.26, most: 0.46, along: [0.1, 0.66, 1.16, 0.74, 0.2], out: 0.05 },
};
const BOLD = 1.9, SPREAD = 0.12; // end of the slider against the middle; what is overdone also spreads further

const mark = (f, i) => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]];
const middle = (f, S, k) => mean(mark(f, S.low[k]), mark(f, S.high[k]), 0.5);

/** The person's own brow, both sides together, and how far the open lid stands above the corners of the eye. `f`: landmarks in the head's frame. */
export function browForm(f) {
  const sum = { height: 0, tail: 0, arch: 0, open: 0 };
  for (const S of SIDES) {
    const eye = (f[S.inner * 3 + 1] + f[S.outer * 3 + 1]) / 2, [head, a, b, tail] = [0, 1, 2, 3].map((k) => middle(f, S, k)[1] - eye);
    sum.height += (a + b) / 4; sum.tail += (tail - head) / 2; sum.arch += (b - (head + tail) / 2) / 2; sum.open += (f[S.lid * 3 + 1] - eye) / 2;
  }
  return sum;
}

/** What a form asks for at one position of the slider: the lift at five places from the head of the brow to its tail, cm. */
export function browWish(form, volume, have) {
  const c = BROWS[form] || BROWS.natural, { part, past } = dose(volume), k = fillUp(c.aim - have[c.of], c) * (part + past * (BOLD - 1));
  return { ...Object.fromEntries(c.along.map((v, i) => [`at${i}`, v * k])), out: c.out, wide: 1 + SPREAD * past };
}
/** The largest lift in a wish. */
export const browLift = (w) => Math.max(w.at0, w.at1, w.at2, w.at3, w.at4);

const WAYS = [[0.2, 0.2, 0.96], [0.3, 0.2, 0.93], [0.5, 0.2, 0.84], [0.68, 0.18, 0.71], [0.8, 0.15, 0.58]]; // where the skin faces along the brow
const UP = 2.4, DOWN = [0.53, 0.53, 0.53, 0.53, 0.66], BESIDE = 0.95; // reach: up the forehead (cm), down (share of the way to the lashes; beside the eye there is more room) and along the brow (cm)
const EDGE = 0.1; // the places lie at the lower edge of the brow (0 = on it, 1 = on the upper one): all of its hair moves alike, or it would look thicker

export const BROW_SITES = 10;
/** The places that are lifted, five a side; `open`: how far the open lid stands above the corners of the eye, so that a blink changes nothing. */
export function browSites(f, wish, open) {
  return SIDES.flatMap((S) => {
    const a = mark(f, S.inner), b = mark(f, S.outer);
    return S.low.map((_, k) => {
      const low = mark(f, S.low[k]), high = mark(f, S.high[k]), at = [(low[0] + high[0]) / 2, low[1] + (high[1] - low[1]) * EDGE, (low[2] + high[2]) / 2], t = Math.min(1, Math.max(0, (at[0] - a[0]) / (b[0] - a[0]))), lash = a[1] + (b[1] - a[1]) * t + open * 4 * t * (1 - t);
      const lift = wish[`at${k}`], room = Math.max(0.7, at[1] - lash);
      return { at, brow: S.side, way: WAYS[k].map((v, q) => (q ? v : v * S.side)), give: [S.side * wish.out * lift * k / 4, lift, 0], reach: [BESIDE * wish.wide, UP * wish.wide, DOWN[k] * room, 2.6] };
    });
  });
}

/** How much of a site shows on a head that is turned: like jawSeen(). */
export const browSeen = (way, x, y, z) => facing(way, x, y, z, -0.3, 0.1);

const ROUNDS = 8;
/** The places of one brow overlap, on a turned head more than from the front. What each must give, as a share of its lift, so that all together lift every place as much as was asked for. */
export function browShares(sites, head) {
  const near = sites.map((s) => sites.map((o) => (o.brow === s.brow ? pictureShare(o, s.mid[0], s.mid[1], head) : 0))), sum = near.map((row) => row.reduce((q, v) => q + v, 0));
  const want = sites.map((s) => s.give[1]);
  let give = want.map((v, i) => v / sum[i]);
  for (let round = 0; round < ROUNDS; round++) { // never below nothing, so it stays calm where two places lie nearly on top of each other
    const off = near.map((row, i) => { const got = row.reduce((q, v, j) => q + v * give[j], 0); return got > 1e-6 ? want[i] / got : 1; });
    give = give.map((v, j) => v * near.reduce((q, row, i) => q + row[j] * off[i], 0) / near.reduce((q, row) => q + row[j], 0));
  }
  return give.map((v, i) => (want[i] > 1e-6 ? v / want[i] : 0));
}

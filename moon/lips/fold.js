// The fold from the nose to the corner of the mouth (nasolabial fold): how dark it is, and how much of that goes. engine.js draws it, fold.test.mjs checks the numbers.
//
// Measured on real people: 0.9 mL a side takes 1.0 of 5 grades off a fold of 3.6 (45 people, PMC11288387), 1.4 of 5 grades off moderate and severe ones (123 people, PMC6221389):
// about half of what lies above "no fold". Skin that is 0.2 mm thicker (mdpi.com/2075-4418/13/17/2761) moves nothing in the picture; on photographs after six months (PMC10929562) the bright
// edge of the cheek and the dark band beside it are gentler and the fine line is still there. So nothing moves here and nothing is smoothed: broad shade gets lighter, pores
// and lines stay. That is the middle of the slider, its end is overdone on purpose.
//
// The person's own fold is looked for in the picture, as the hollow under the eye is (hollow.js): the skin beside the fold is laid flat, `t` runs along the fold from the
// nose (0) to the corner of the mouth (1), rows run across it from the cheek to the lip.

import { NET, PATCH, blur, findHollow, settle } from './hollow.js';
import { dose, facing } from './sites.js';

const step = (a, b, v) => { const q = Math.min(1, Math.max(0, (v - a) / (b - a))); return q * q * (3 - 2 * q); };
const FILL = 0.55, BOLD = 1.4; // share of the shade that goes with one treatment, and the end of the slider against it
export const foldFill = (volume) => { const { part, past } = dose(volume); return FILL * (part + past * (BOLD - 1)); };


// Up to the middle of the slider the light is the shade itself, place by place. Beyond it the rim of the lit skin began to show on a phone (hard light from above, a frown), so what
// is added there is softened and runs out slowly: over this share of the net from every rim.
const SOFT = 2, OUT = 0.42;
const slow = (n, share) => Float32Array.from({ length: n }, (_, i) => step(0, share, i / (n - 1)) * step(0, share, 1 - i / (n - 1)));
/** How much lighter each place of the net gets (log). `map`: from findFold(), `fill`: from foldFill(). */
export function foldLight(map, fill) {
  const [C, R] = NET, more = Math.max(0, fill - FILL);
  if (!more) return map.map((v) => v * fill);
  const wide = blur(blur(Float32Array.from(map), C, 1, SOFT), C, C, SOFT), along = slow(C, OUT), across = slow(R, OUT);
  return map.map((v, k) => v * FILL + Math.min(v, wide[k]) * more * along[k % C] * across[Math.floor(k / C)]);
}

// Stations along the fold; each has a place on the cheek, one on the fold and one above the lip: two landmarks and how far from the first to the second. Right side of the picture.
const RIGHT = [
  [[371, 266, 0.55], [371, 423, 0.55], [358, 423, 0.3]],
  [[266, 425, 0.05], [358, 423, 0.95], [327, 423, 0.5]],
  [[266, 425, 0.6], [423, 426, 0.45], [327, 322, 0.45]],
  [[425, 427, 0.1], [426, 436, 0], [391, 322, 0.9]],
  [[427, 434, 0], [436, 432, 0], [322, 410, 0.9]],
  [[427, 434, 0.75], [436, 432, 0.8], [410, 287, 0.75]],
];
const TWIN = { 371: 142, 266: 36, 358: 129, 423: 203, 327: 98, 425: 205, 426: 206, 322: 92, 427: 207, 436: 216, 391: 165, 434: 214, 432: 212, 410: 186, 287: 57 };
const SIDES = [{ side: -1, rows: RIGHT.map((s) => s.map(([a, b, t]) => [TWIN[a], TWIN[b], t])) }, { side: 1, rows: RIGHT }];

/** The skin beside both folds in the head's frame: NET places each, row by row from the cheek to the lip. `f`: landmarks. */
export function foldNet(f) {
  const [C, R] = NET, at = ([a, b, t], q) => f[a * 3 + q] + (f[b * 3 + q] - f[a * 3 + q]) * t;
  return SIDES.map(({ rows }) => {
    const net = new Float32Array(C * R * 3);
    for (let c = 0; c < C; c++) {
      const s = c / (C - 1) * (rows.length - 1), k = Math.min(rows.length - 2, Math.floor(s));
      for (let q = 0; q < 3; q++) {
        const [cheek, fold, lip] = [0, 1, 2].map((p) => at(rows[k][p], q) + (at(rows[k + 1][p], q) - at(rows[k][p], q)) * (s - k));
        for (let r = 0; r < R; r++) { const h = 2 * r / (R - 1); net[(r * C + c) * 3 + q] = h < 1 ? cheek + (fold - cheek) * h : fold + (lip - fold) * (h - 1); }
      }
    }
    return net;
  });
}

const BESIDE_NOSE = { high: 2.2, ends: (t) => step(0, 0.15, t) * (1 - step(0.8, 1, t)), hair: true }; // about 2.2 cm from the cheek to the lip
/** From the flat picture of one side: the shade of the fold, see findHollow(). */
export const findFold = (px) => findHollow(px, BESIDE_NOSE);

// A smile makes the fold deeper in a third of a second and lets go as fast. Light for the deep fold on skin that is smooth again is a bright stripe, so what has really
// changed is taken over at once: grain is gone in the mean of a BLOCK of the flat picture, a fold is not.
const BLOCK = 5, CHANGE = [0.03, 0.08]; // change of a block (log): grain up to here, another face from there on
/** Like settle(), but quick when the skin itself has changed. */
export function follow(mean, px) {
  if (!mean) return settle(mean, px);
  const [w, h] = PATCH;
  let most = 0;
  for (let y = 0; y < h; y += BLOCK) for (let x = 0; x < w; x += BLOCK) {
    let a = 0, b = 0;
    for (let r = y; r < y + BLOCK; r++) for (let c = x; c < x + BLOCK; c++) { const i = (r * w + c) * 4 + 1; a += mean[i]; b += px[i]; }
    most = Math.max(most, Math.abs(Math.log((b / BLOCK ** 2 + 8) / (a / BLOCK ** 2 + 8))));
  }
  return settle(mean, px, 0.25 + 0.75 * step(...CHANGE, most));
}
export const LET_GO = 0.06; // seconds in which light goes that the fold no longer needs

/** Mean shade of one side below which there is no fold worth a treatment to see: 0.003 to 0.018 on faces without one. */
export const FAINT_FOLD = 0.02;

/** How much of each side shows on a turned head. */
export const foldSeen = (x, y, z) => SIDES.map(({ side }) => facing([side * 0.45, 0, 0.89], x, y, z, 0.25, 0.55));

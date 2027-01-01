// The temples of the lens: a hollow beside the brow is filled up. Pure numbers, no drawing: engine.js draws it, temple.test.mjs checks it.
//
// Measured on real people: 1 mL a side left 0.86 mL more by a 3D scanner after three months; the filler was 3.0 mm thick there by ultrasound, and the hollow
// under a ruler went from 4.3 to 0.7 mm (PMC11392494). 1.8 mL a side (median) left 1.1 cc after one month (pivotal trial of VYC-20L, PMC12184970). On the
// photographs of that trial the skin beside the eye reaches 1 to 3 mm further out, each side. That is the middle of the slider. Its end is overdone on
// purpose; as much is only given as fat (5.5 to 5.9 mL a side injected, PMC9428844).
//
// Everybody gets the same: the landmark model does not see a hollow. One of 4.3 mm, pressed into two 3D heads, moved its points by 0.2 mm from the front.

import { dose, facing, mean } from './sites.js';

// fill: cm added at the deepest place; bright, dark: how much lighter and darker one place of the skin gets at most
export const TEMPLE = { fill: 0.28, bright: 0.13, dark: 0.08 };
const BOLD = 1.85, SPREAD = 0.15;     // end of the slider against the middle; what is overdone also spreads further, or it would stand out like a knob

/** What one position of the slider asks for. */
export function templeWish(volume) {
  const { part, past } = dose(volume);
  return { fill: TEMPLE.fill * (part + past * (BOLD - 1)), wide: 1 + SPREAD * past };
}

// Place, form and when it shows were fitted to two 3D heads with a hollow of 4.3 mm where the papers draw it (1.6 cm behind the tail of the brow, level with
// it, PMC12184970 and PMC12371837), filled up by 2.9 mm and seen from 0 to 60 degrees: what is left wrong in the picture is a quarter of the change itself.
const SIDES = [{ side: -1, tail: 70, behind: 156 }, { side: 1, tail: 300, behind: 383 }]; // landmarks at the tail of the brow and behind it
const BACK = 0.88;                   // so far from the first to the second
const WAY = [0.97, 0.22, 0.1];       // where the skin is pushed to: out, a little up
const REACH = [0.5, 1.6, 1.6, 1.3];  // sideways, up, down, forward and back, cm; small sideways, as the skin there runs backwards

export const TEMPLE_SITES = 2;
/** The two places that are filled; `way`: where the skin is pushed to, for templeSeen() and templeTilt(). */
export function templeSites(f, { fill, wide }) {
  const spot = (i) => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]];
  return SIDES.map(({ side, tail, behind }) => {
    const way = [WAY[0] * side, WAY[1], WAY[2]];
    return { at: mean(spot(tail), spot(behind), BACK), way, seen: templeSeen, temple: side, give: way.map((v) => v * fill), reach: REACH.map((r) => r * wide) };
  });
}

/** How much of a temple shows on a head that is turned: the far one soon goes behind the brow, and must not push the brow out in front of it. */
export const templeSeen = (way, x, y, z) => facing(way, x, y, z, -0.1, 0.45);

// From the front the skin of the temple is seen at a slant: two centimetres of it are one in the picture. Taken as flat as the picture, the brow and the
// outline of the head moved along, which they do not on a real head.
const STEEP = 2.7; // as much as it may lean, or the last of the far temple would become a line
/** How the skin leans away from the camera: what it goes further away for every step to the side and down in the picture. `way`: where it faces, in the picture's frame. */
export function templeTilt([a, b, c]) {
  const s = -1 / Math.min(c, -1e-3), lean = [a * s, b * s], n = Math.hypot(...lean);
  return n > STEEP ? lean.map((v) => v * STEEP / n) : lean;
}

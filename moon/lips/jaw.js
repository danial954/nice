// The jawline of the lens: which form it aims at. Pure numbers, no drawing: engine.js draws it, jaw.test.mjs checks it.
//
// Measured on real people: a full treatment of the whole jawline took 6.2 mL (156 people, PMC11565862), and a 3D scanner counted 6.0 mL more after six
// months (PMC11634383): about 3 a side, before and behind the jowl and at the angle of the jaw. Treated for a masculine jaw (7.1 mL) the face became 5.0 mm
// wider from angle to angle (24 people, PMC13490759): 2.5 mm a side. That is the middle of the slider. Its end is overdone on purpose.
// A soft, feminine line takes the filler higher and further in, with less at the angle; a square, masculine one takes it to the angle (PMC10120162).
//
// How wide the jaw is against the face the landmark model does show: 0.77 to 0.83 on the test faces. That is what the forms aim at.

import { dose, facing, fillUp, mean } from './sites.js';

/**
 *   broad  : width of the jaw the form aims at, as a share of the face's; the angle gets what is missing, between `least` and `most` (cm a side).
 *   ramus  : how much of that the edge in front of the ear gets along with it.
 *   body, front : cm added behind and before the jowl.
 *   sharp  : how closely the filler keeps to the edge of the jaw; more makes a clearer line.
 *   bold   : the end of the slider against the middle; a square jaw overdone any further looks swollen, not sharp.
 */
export const JAWS = {
  natural: { broad: 0.8, least: 0.05, most: 0.15, ramus: 0.6, body: 0.18, front: 0.15, sharp: 1, bold: 2.2 },
  slim: { broad: 0.77, least: 0.02, most: 0.08, ramus: 0.2, body: 0.21, front: 0.2, sharp: 1.1, bold: 2.2 },
  square: { broad: 0.86, least: 0.2, most: 0.28, ramus: 0.85, body: 0.13, front: 0.08, sharp: 1, bold: 1.75 },
};
const SPREAD = 0.15; // what is overdone also spreads further
const FACE = 14.4; // usual width of the face in front of the ears, cm

/** What the angle of the jaw gains (cm a side) on a jaw `have` as wide as the face. */
export const angleGrowth = (have, form) => fillUp((form.broad - have) * FACE / 2, form);

/** What a form asks for at one position of the slider. */
export function jawWish(form, volume, have) {
  const c = JAWS[form] || JAWS.natural, { part, past } = dose(volume), k = part + past * (c.bold - 1), angle = angleGrowth(have, c) * k;
  return { angle, ramus: c.ramus * angle, body: c.body * k, front: c.front * k, tight: (1 + SPREAD * past) / c.sharp };
}

// landmarks along the edge of the jaw, one row a side, and just above it
const SIDES = [
  { side: -1, ear: 132, over: 177, angle: 58, next: 172, body: 136, above: 135, front: 149, chin: 140 },
  { side: 1, ear: 361, over: 401, angle: 288, next: 397, body: 365, above: 364, front: 378, chin: 369 },
];

const WAYS = [[0.88, -0.28, 0.38], [0.66, -0.36, 0.66], [0.42, -0.36, 0.83]]; // where the skin faces at the angle, behind and before the jowl
const turned = (k, side) => [WAYS[k][0] * side, WAYS[k][1], WAYS[k][2]];

export const JAW_SITES = 8;
/** The places of injection of the jawline, four a side; `way`: where the skin faces there. */
export function jawSites(f, { angle, ramus, body, front, tight }) {
  const mark = (i) => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]];
  return SIDES.flatMap(({ side: s, ...L }) => {
    const site = (at, amount, way, up, reach, down = 0.95) => ({ at, way, give: way.map((v) => v * amount), reach: [reach, up * tight, down * tight, 2] });
    return [
      site(mean(mark(L.angle), mark(L.next), 0.4), angle, turned(0, s), 1.5, 1.5),
      site(mean(mark(L.ear), mark(L.over), 0.5), ramus, [s * 0.94, 0, 0.34], 1.5, 1.4),
      site(mean(mark(L.body), mark(L.above), 0.3), body, turned(1, s), 1.5, 1.7),
      site(mean(mark(L.front), mark(L.chin), 0.4), front, turned(2, s), 1.6, 1.7, 1.25),
    ];
  });
}

/** How much of a site shows on a head that is turned: the far angle of the jaw goes behind the face, and must not push out the cheek in front of it. x, y, z: the head's axes in the picture's frame, its z pointing away from the camera. */
export const jawSeen = (way, x, y, z) => facing(way, x, y, z, -0.3, 0.1);

// ---------------------------------------------------------------- the shade under the edge

// What makes a jawline look clear is the darker skin right below it: 0.65 to 0.85 of the neck's brightness on the test photos. An edge that stands out
// further takes more light from the neck, and no slope of the skin patch can show it: the patch ends at the edge. How much is a judgement by eye, not a measurement.
const DARK = 0.7, MOST = 0.3;       // share of the brightness lost for every cm the edge stands out, and what one place never gets beyond
const BEYOND = [-0.12, -0.3, -0.7]; // cm from the landmarks to the edge that is really seen (compared on six photos): inwards, down, back
export const SHADE = { from: -0.4, to: 0.35, deep: 1.2, long: 1.9 }; // cm below the edge where the shade sets in and is full, how far it goes down, and along the edge
export const TINT = [0.8, 1, 1.13]; // skin gets redder in its own shade: measured under the jaws of the test photos, red loses 0.8 and blue 1.13 of what green does
export const NECK = { at: [0, -9, -4.5], in: 3.6, out: 5 }; // the shade falls on the neck only, not on the wall beside it: its middle in the head's frame, and half its width, cm

const PLACES = [
  { side: -1, rows: [[58, 172, 136], [136, 150, 149], [149, 176, 148]] },
  { side: 1, rows: [[288, 397, 365], [365, 379, 378], [378, 400, 377]] },
];

export const JAW_EDGES = 6;
/** The edge of the jaw at three places a side, in the head's frame: `at`, the landmarks before and after it, `way` for jawSeen(), and the share of light lost below. */
export function jawEdges(f, { angle, body, front }) {
  const mark = (i) => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]], all = (angle + body + front) / 3;
  return PLACES.flatMap(({ side: s, rows }) => rows.map(([a, i, b], k) => ({
    at: mark(i).map((v, q) => v + BEYOND[q] * (q ? 1 : s)), before: mark(a), after: mark(b), way: turned(k, s),
    dark: MOST * Math.tanh(DARK * (all + [angle, body, front][k]) / 2 / MOST), // half its own, half that of the whole line: a line, not spots
  })));
}

const step = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Share of the light lost `d` cm below an edge and `t` cm along it. under() in the shaders is the same. */
export const shadeAt = (d, t) => Math.exp(-((t / SHADE.long) ** 2) - (Math.max(0, d) / SHADE.deep) ** 2) * step(SHADE.from, SHADE.to, d);

// The cheeks of the lens: which form they aim at. Pure numbers, no drawing: engine.js draws it, cheek.test.mjs checks it.
//
// Measured on real people: a full treatment took 3.3 mL a side, spread evenly over cheekbone, front and the hollow below (pivotal trial of VYC-20L,
// FDA P110033); a 3D scanner counted 2.8 mL more a side one month and 3.3 mL three months after 2.1 mL (PMC10521772), about as much as was injected
// in PMC5444429. That is the middle of the slider. Its end is overdone on purpose. Nobody has published how many mm that is.
// Where the cheek stands out most (PMC9764947, PMC11452099): in men lower, closer to the nose and flat, about where the lines canthus - corner of the
// mouth and wing of the nose - ear cross (Hinderer); in women higher, further out and round, a third of the way from canthus to jaw angle (Wilkinson).
//
// How far a cheek stands forward the landmark model reports nearly the same for everybody, so that amount is the same for all. How wide the face is at the
// cheekbones, against the jaw, it does show: 1.2 to 1.3 on the test faces. That is what the forms aim at.

import { dose, fillUp, mean, pictureShare } from './sites.js';

/**
 *   apex  : where the cheek stands out most: 0 = Hinderer's crossing, 1 = Wilkinson's point.
 *   bone, front, under : cm added at that point, beside the nose, and in the hollow below.
 *   wide  : width at the cheekbones the form aims at, as a share of the jaw's; the bone in front of the ear gets what is missing, between `least` and `most`.
 *   tall  : how far the cheekbone's share spreads up and down; less makes an edge.
 */
export const CHEEKS = {
  natural: { apex: 0.5, bone: 0.19, front: 0.09, under: 0.08, wide: 1.28, least: 0.05, most: 0.14, tall: 1 },
  high: { apex: 0.9, bone: 0.29, front: 0.08, under: 0.02, wide: 1.29, least: 0.05, most: 0.14, tall: 1 },
  angular: { apex: 0.6, bone: 0.22, front: 0, under: 0, wide: 1.33, least: 0.15, most: 0.25, tall: 0.78 },
};
const BOLD = 2.1, SPREAD = 0.2; // end of the slider, against the middle; what is overdone also spreads further up and down, or it would stand out like a horn

/** Width of the face at the cheekbones as a share of the jaw's; only a face seen from the front shows it. `f`: landmarks in the head's frame. */
export const cheekWidth = (f) => Math.abs(f[454 * 3] - f[234 * 3]) / Math.max(1, Math.abs(f[397 * 3] - f[172 * 3]));

/** What the bone in front of the ear gains (cm a side) on a face `have` wide: nearly all of what is missing, never less than `least` or more than `most`. */
export const archGrowth = (have, form) => fillUp((form.wide - have) * JAW / 2, form);
const JAW = 11.4; // usual width of the jaw, cm

/** What a form asks for at one position of the slider. */
export function cheekWish(form, volume, have) {
  const c = CHEEKS[form] || CHEEKS.natural, { part, past } = dose(volume), k = part + past * (BOLD - 1);
  return { bone: c.bone * k, arch: archGrowth(have, c) * k, front: c.front * k, under: c.under * k, apex: c.apex, tall: c.tall * (1 + SPREAD * past) };
}

// landmarks of the skin over the cheek, one row a side; none of them is at the mouth, so speech hardly moves the cheek
const SIDES = [
  { side: -1, beside: 101, low: 205, out: 117, mid: 50, arch: 116, edge: 123, wing: 36, hollow: 187 },
  { side: 1, beside: 330, low: 425, out: 346, mid: 280, arch: 345, edge: 352, wing: 266, hollow: 411 },
];

export const CHEEK_SITES = 8;
/** The places of injection of both cheeks, four a side. `side` tells the drawing which side of the nose they belong to. */
export function cheekSites(f, { apex, bone, arch, front, under, tall }) {
  const mark = (i) => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]];
  return SIDES.flatMap(({ side: s, ...L }) => {
    const site = (at, amount, way, reach) => ({ at, give: way.map((v) => v * amount), reach, side: s });
    const hinderer = mean(mark(L.beside), mark(L.low), 0.35), wilkinson = mean(mark(L.out), mark(L.mid), 0.4);
    return [
      site(mean(hinderer, wilkinson, apex), bone, [s * (0.35 + 0.3 * apex), 0.15, 0.92 - 0.17 * apex], [1.8, 1.25 * tall, 1.6 * tall, 2]),
      site(mean(mark(L.arch), mark(L.edge), 0.25), arch, [s * 0.7, 0.1, 0.65], [1.5, 1.35 * tall, 1.5 * tall, 2]),
      site(mean(mark(L.beside), mark(L.wing), 0.4), front, [s * 0.2, 0.1, 0.97], [1, 0.95, 1.3, 1.8]),
      site(mean(mark(L.low), mark(L.hollow), 0.4), under, [s * 0.5, 0, 0.86], [1.3, 1.2, 1.2, 2]),
    ];
  });
}

// ---------------------------------------------------------------- light

// Light on the cheeks, reliefLight(). above, front, most: shares of the light that comes from all around; bright, dark: what one place gains or loses at most;
// turned: how much sooner the light ends on the cheek that is turned from the camera.
export const RELIEF = { above: -0.45, front: [-0.6, -0.3], most: 0.9, bright: 0.09, dark: 0.22, turned: 1.0 };
export const GLEAM = { narrow: 12, share: 0.06 }; // how small the gleam on a cheek is, and how bright against the skin

/**
 * The light the cheeks are shaded with. On nine test photos the brightness of real cheeks varies 2 to 5 times as much as `light` says, in the direction it
 * says; `relief` comes close. In flat light nothing would show what a cheek gained, so some light from above and in front is always taken for granted.
 */
export function reliefLight([x, y, z]) {
  const v = [x, Math.min(y, RELIEF.above), Math.min(RELIEF.front[1], Math.max(RELIEF.front[0], z))], cap = Math.min(1, RELIEF.most / Math.hypot(...v));
  return [...v.map((q) => q * cap), 1];
}

// ---------------------------------------------------------------- the nose stands in front

// On a head half turned the far cheek looks out from behind the nose. The nose must not move with it: between the nose's outline and the cheek's the
// share grows from nothing to all. Where little of the cheek looks out its outline may come out only a little, or the narrow strip that is seen would be
// drawn out like dough. That differs with the height: beside the tip of the nose the cheek is hidden first, below the eye last. A limit for the whole cheek
// failed on the owner's phone: at 38 degrees a knob stood out above the tip, a few degrees further everything was gone.
export const NOSE_ROWS = 7;  // the outlines are kept at so many heights from between the eyes to below the nose
const MARGIN = [0.08, 0.3];  // cm the nose's outline is set further out, at the top and at the bottom: around the tip the landmarks lie inside the real nose
const LEAN = 0.6;            // how fast an outline may come in again above and below a landmark, cm per cm
const STRIP = [0.6, 1.4];    // cm over which the share grows, at least and at most
const MORE = 0.45;           // cm of cheek that are really seen beyond what the landmarks say: on a turned head they lie inside the far outline
const DRAW = 0.3;            // cm the outline may come out for every cm of cheek that is seen …
const BEND = 0.08;           // … and how fast that limit may change with the height, cm per cm: with 0.2 a small knob was left on the owner's face at 37 degrees
const NOSE = [
  [168, 193, 122, 188, 196, 174, 3, 236, 51, 134, 198, 131, 45, 220, 115, 48, 49, 218, 64, 98, 97],
  [168, 417, 351, 412, 419, 399, 248, 456, 281, 363, 420, 360, 275, 440, 344, 278, 279, 438, 294, 327, 326],
];
const CHEEK = [
  [111, 116, 117, 118, 119, 101, 50, 123, 36, 205, 187, 147, 207, 206],
  [340, 345, 346, 347, 348, 330, 280, 352, 266, 425, 411, 376, 427, 426],
];
/**
 * Nose and cheeks in the picture. `m`: landmarks in pixels; `x`: the head's x axis; `scale`: pixels per cm.
 * across, along: direction and offset of the nose's middle line; edge, strip: cm from it to the nose's outline and from there to where the cheek has its
 * full share, both sides one after the other; seen: cm of cheek that look out there; rim: the outline of the cheek, pixels; out: direction in which
 * each cheek stands out; row: cm from one height to the next.
 */
export function noseOutline(m, x, scale) {
  const top = 168 * 3, low = 2 * 3, d = [m[low] - m[top], m[low + 1] - m[top + 1]], n = Math.max(1e-6, Math.hypot(...d)), sign = -d[1] * x[0] + d[0] * x[1] < 0 ? -1 : 1;
  const across = [-d[1] * sign / n / scale, d[0] * sign / n / scale], along = [d[0] / n / n, d[1] / n / n], cm = n / scale, right = across.map((v) => v * scale);
  across.push(across[0] * m[top] + across[1] * m[top + 1]);
  along.push(along[0] * m[top] + along[1] * m[top + 1]);
  const at = (v, i) => v[0] * m[i * 3] + v[1] * m[i * 3 + 1] - v[2], edge = [], strip = [], seen = [], rim = [];
  for (const k of [0, 1]) {
    const [nose, cheek] = [NOSE[k], CHEEK[k]].map((marks) => marks.map((i) => [at(across, i) * (k ? 1 : -1), at(along, i)]));
    const outline = (points, t) => Math.max(...points.map(([s, u]) => s - LEAN * Math.abs(u - t) * cm));
    for (let r = 0; r < NOSE_ROWS; r++) {
      const t = r / (NOSE_ROWS - 1), from = outline(nose, t) + MARGIN[0] + (MARGIN[1] - MARGIN[0]) * t, to = outline(cheek, t), room = to - from + MORE;
      edge.push(from);
      strip.push(Math.min(STRIP[1], Math.max(STRIP[0], room)));
      seen.push(room);
      rim.push([0, 1].map((q) => m[top + q] + d[q] * t + right[q] * to * (k ? scale : -scale)));
    }
  }
  return { across, along, edge, strip, seen, rim, out: [right.map((v) => -v), right], row: cm / (NOSE_ROWS - 1) };
}

/** cm the outline of a cheek may come out at each height, of which `seen` cm look out there. */
export const outlineRoom = (seen, row) => seen.map((_, r) => Math.min(...seen.map((v, q) => Math.max(0, v) * DRAW + BEND * row * Math.abs(r - q))));

/**
 * Share of its form that each cheek gets at each height, both sides one after the other: all of it, unless its outline would come out too far.
 * sites: with `mid` and `move` in the picture (pixels); head: axes and scale.
 */
export function cheekShares({ seen, rim, out, row }, sites, head) {
  return [0, 1].flatMap((k) => {
    const most = outlineRoom(seen.slice(k * NOSE_ROWS, (k + 1) * NOSE_ROWS), row), own = sites.filter((p) => p.side === (k ? 1 : -1));
    return most.map((cm, r) => {
      const asked = own.reduce((sum, p) => sum + pictureShare(p, ...rim[k * NOSE_ROWS + r], head) * (p.move[0] * out[k][0] + p.move[1] * out[k][1]), 0) / head.scale;
      return asked > 1e-4 ? cm / (cm ** 4 + asked ** 4) ** 0.25 : 1; // levels off softly: nothing jumps where the limit begins
    });
  });
}

/** Share of a cheek's effect at a place of the picture: 0 on the nose, 1 where the cheek is free. clear() in the shaders is the same. */
export function besideNose({ across, along, edge, strip, share }, side, gx, gy) {
  const s = (gx * across[0] + gy * across[1] - across[2]) * side, t = Math.min(1, Math.max(0, gx * along[0] + gy * along[1] - along[2])) * (NOSE_ROWS - 1);
  const r = Math.min(NOSE_ROWS - 2, Math.floor(t)), from = (side > 0 ? NOSE_ROWS : 0) + r, row = (v) => v[from] + (v[from + 1] - v[from]) * (t - r);
  const w = Math.min(1, Math.max(0, (s - row(edge)) / row(strip)));
  return w * w * (3 - 2 * w) * (share ? row(share) : 1);
}

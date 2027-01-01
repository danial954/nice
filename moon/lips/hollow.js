// The hollow under the eye (tear trough): how dark it is, and how much of that goes. engine.js draws it, hollow.test.mjs checks the numbers.
//
// Measured on real people: a treatment adds 0.86 mL a side after three months (PMC8520027). That is one to two millimetres towards the camera, which moves
// nothing in the picture; what is seen is the shade, which gets lighter. Nobody has published by how much, so it was measured on published photographs of nine
// people before and one to three months after (PMC8520027, PMC10575619, PMC10045888, PMC11334209): 45 % of the shade is gone (median; from nothing to 72 %). The rest is
// colour of the skin and shade that stays. That is the middle of the slider. Its end is overdone on purpose.
//
// The landmarks do not know the hollow, so the person's own is looked for in the picture. The skin below each eye is laid flat: `t` runs from the inner corner
// (0) to the outer one (1), `h` is cm below the edge of the lower lid. The hollow is what is darker than a straight way from the lid down to the cheek.
// Nothing moves and nothing is smoothed: only broad shade gets lighter, pores and lines stay.

import { dose, facing } from './sites.js';

// rows of landmarks from the edge of the lower lid down to the cheek, each from the nose outwards; the middle of both lids
const EYES = [
  { side: -1, rows: [[133, 155, 154, 153, 145, 144, 163, 7, 33], [244, 233, 232, 231, 230, 229, 228, 31, 226], [128, 121, 120, 119, 118, 117, 111, 116], [47, 100, 101, 50, 123]] },
  { side: 1, rows: [[362, 382, 381, 380, 374, 373, 390, 249, 263], [464, 453, 452, 451, 450, 449, 448, 261, 446], [357, 350, 349, 348, 347, 346, 340, 345], [277, 329, 330, 280, 352]] },
];
const NOSE = [[168, 6, 197, 195, 5, 4], [[122, 196, 3, 51, 45], [351, 419, 248, 281, 275]]]; // down the ridge, and down each side of it
export const NET = [27, 15], PATCH = [40, 45]; // places that are drawn, and pixels of the flat picture: along t, down h
const T0 = -0.22, T1 = 1.15, H0 = 0.25, H1 = 2.45; // below the lashes, down to where the cheek is full
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), step = (a, b, v) => { const q = clamp((v - a) / (b - a), 0, 1); return q * q * (3 - 2 * q); };

// Share of the shade found here that goes with one treatment, and the end of the slider against it. It is more than the 45 % above because that ruler also counts
// pores and grain, which stay: laid on the pictures of the lens (tools/lab/lip_lens, three faces with a hollow) it says 43 % with this. Never above 1, or the hollow turns into a bag.
const FILL = 0.7, BOLD = 1.42;
export const hollowFill = (volume) => { const { part, past } = dose(volume); return FILL * (part + past * (BOLD - 1)); };

/** y and z of a row of landmarks at `x` cm from the middle of the face. */
function rowAt(f, row, side, x) {
  let k = 1;
  while (k < row.length - 1 && x > side * f[row[k] * 3]) k++;
  const a = row[k - 1] * 3, b = row[k] * 3, s = clamp((x - side * f[a]) / Math.max(1e-3, side * (f[b] - f[a])), 0, 1);
  return [f[a + 1] + (f[b + 1] - f[a + 1]) * s, f[a + 2] + (f[b + 2] - f[a + 2]) * s];
}

/** The skin below both eyes in the head's frame: NET places each, row by row down from the lid. `f`: landmarks. */
export function hollowNet(f) {
  return EYES.map(({ side, rows }) => {
    const [C, R] = NET, inner = side * f[rows[0][0] * 3], outer = side * f[rows[0].at(-1) * 3], net = new Float32Array(C * R * 3);
    for (let c = 0; c < C; c++) {
      const x = inner + (outer - inner) * (T0 + (T1 - T0) * c / (C - 1)), way = rows.map((r) => rowAt(f, r, side, x));
      for (let r = 0; r < R; r++) {
        const y = way[0][0] - H0 - (H1 - H0) * r / (R - 1);
        let k = 1;
        while (k < way.length - 1 && y < way[k][0]) k++;
        const [a, b] = [way[k - 1], way[k]], s = clamp((a[0] - y) / Math.max(1e-3, a[0] - b[0]), 0, 1);
        net.set([side * x, y, a[1] + (b[1] - a[1]) * s], (r * C + c) * 3);
      }
    }
    return net;
  });
}

/** How much of each side shows on a turned head: the far one goes before the nose covers it. */
export const hollowSeen = (x, y, z) => EYES.map(({ side }) => facing([side * 0.35, 0, 0.94], x, y, z, 0.3, 0.58));

/** How much of each place shows: nothing where the skin turns away from the camera or the nose stands before it. `nets`: from hollowNet(), `f`: landmarks. */
export function hollowClear(nets, f, x, y, z) {
  const [C, R] = NET, ahead = Math.max(0.2, -z[2]), across = -x[2] / ahead, up = -y[2] / ahead; // the way to the camera, against one cm forward
  return nets.map((net, i) => {
    const { side } = EYES[i], out = new Float32Array(C * R);
    const lines = [NOSE[0], NOSE[1][i]].map((l) => l.map((k) => [side * (f[k * 3] - f[k * 3 + 2] * across), f[k * 3 + 1] - f[k * 3 + 2] * up])); // as the camera sees it: all on one plane
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const k = r * C + c, o = k * 3, w = (c ? k - 1 : k) * 3, e = (c < C - 1 ? k + 1 : k) * 3, n = (r ? k - C : k) * 3, s = (r < R - 1 ? k + C : k) * 3;
      const ax = net[e] - net[w], ay = net[e + 1] - net[w + 1], az = net[e + 2] - net[w + 2], bx = net[n] - net[s], by = net[n + 1] - net[s + 1], bz = net[n + 2] - net[s + 2];
      const wx = ay * bz - az * by, wy = az * bx - ax * bz, wz = ax * by - ay * bx, looks = -side * (wx * x[2] + wy * y[2] + wz * z[2]) / Math.sqrt(wx * wx + wy * wy + wz * wz + 1e-9);
      if (looks < 0.15) continue;
      const q = side * (net[o] - net[o + 2] * across), h = net[o + 1] - net[o + 2] * up;
      let nose = -99;
      for (const l of lines) {
        let j = 1;
        while (j < l.length - 1 && h < l[j][1]) j++;
        const a = l[j - 1], b = l[j];
        nose = Math.max(nose, a[0] + (b[0] - a[0]) * clamp((a[1] - h) / Math.max(1e-3, a[1] - b[1]), 0, 1));
      }
      out[k] = step(0.15, 0.45, looks) * step(0.05, 0.4, (q - nose) * ahead);
    }
    return out;
  });
}

/** Softens `v` (rows of `w`) along the rows (`along` 1) or across them (`along` w), in place. */
export function blur(v, w, along, sigma) {
  const n = v.length / w, [long, lines, jump] = along === 1 ? [w, n, w] : [n, w, 1], r = Math.ceil(2.5 * sigma), k = new Float32Array(r + 1), line = new Float32Array(long);
  let sum = 0;
  for (let i = 0; i <= r; i++) { k[i] = Math.exp(-((i / sigma) ** 2) / 2); sum += i ? 2 * k[i] : k[i]; }
  for (let l = 0; l < lines; l++) {
    const from = l * jump;
    for (let i = 0; i < long; i++) line[i] = v[from + i * along];
    for (let i = 0; i < long; i++) {
      let s = k[0] * line[i];
      for (let j = 1; j <= r; j++) s += k[j] * (line[i < j ? 0 : i - j] + line[i + j < long ? i + j : long - 1]);
      v[from + i * along] = s / sum;
    }
  }
  return v;
}

/** Mean shade of one side; below FAINT there is nothing worth a treatment to see. */
export const FAINT = 0.015, hollowDepth = (map) => map.reduce((a, b) => a + b, 0) / map.length;

/** The lowest line that lies nowhere below `v` and never bends upwards. */
export function cover(v) {
  const n = v.length, s = new Int32Array(n), out = new Float32Array(n);
  let m = 0;
  for (let i = 0; i < n; i++) {
    while (m > 1 && (v[s[m - 1]] - v[s[m - 2]]) * (i - s[m - 2]) <= (v[i] - v[s[m - 2]]) * (s[m - 1] - s[m - 2])) m--;
    s[m++] = i;
  }
  for (let k = 0; k < m - 1; k++) for (let i = s[k]; i <= s[k + 1]; i++) out[i] = v[s[k]] + (v[s[k + 1]] - v[s[k]]) * (i - s[k]) / (s[k + 1] - s[k]);
  return out;
}

const MOST = 0.9; // shade (log) one place can have
// The rim of a pair of glasses is no shade of the skin. It is dark with sharp edges, while a hollow, however deep, gets dark gently: a round one of 5 mm to either side has
// a slope of 1.2 times its depth per cm, a very tight one 3, an edge as the lens sees it 4 to 6. DARK: from here on (log) the edges are looked at. BLACK: no hollow is as dark.
const DARK = [0.2, 0.32], EDGE = [3.6, 4.8], BLACK = [0.8, 1.05];
/** How sure it is that the deepest place of a column is skin; `line`: cover() of the column. */
function skinShade(column, line, high) {
  const n = column.length, cm = high / n;
  let at = 0, from = 0, to = n - 1, slope = 0;
  for (let r = 1; r < n; r++) if (line[r] - column[r] > line[at] - column[at]) at = r;
  const deep = line[at] - column[at];
  if (deep <= DARK[0]) return 1;
  for (let r = at; r > 0; r--) if (line[r] - column[r] < 1e-6) { from = r; break; }
  for (let r = at; r < n; r++) if (line[r] - column[r] < 1e-6) { to = r; break; }
  for (let r = from + 1; r <= to; r++) slope = Math.max(slope, Math.abs(column[r] - column[r - 1]) / cm);
  return (1 - step(...DARK, deep) * step(...EDGE, slope / deep)) * (1 - step(...BLACK, deep));
}

/** One more flat picture of a side into the mean of the last few. The mean is taken here and not of what is found: the grain of a dim camera looks like shade. */
export function settle(mean, px, share = 0.25) {
  if (!mean) return Float32Array.from(px);
  for (let i = 0; i < px.length; i++) mean[i] += share * (px[i] - mean[i]);
  return mean;
}

// The hollow is mostly redder than the skin around it: of the shade in all colours together red has 0.7, green 1.1 and blue 1.4 (the nine people above). They differ
// a lot, and in grey shade this would leave a blue stain, so the person's own colours are taken as soon as there is enough shade to see them.
const TINT = [0.7, 1.1, 1.4], RANGE = [[0.55, 1.15], [0.9, 1.2], [0.8, 1.5]], ENOUGH = 0.15;
const SHARE = [0.42, 0.33, 0.25]; // of each colour in the brightness of skin: the tint must change the colour of the light, not how much there is

// Hair is no shade either. Skin in the shade gets redder, so blue loses more than red; black hair on skin takes more from red.
const HAIR = [0.68, 0.86]; // loss of red against loss of blue: skin up to here, hair from there on
/** How sure it is that what is dark in a column (`one(k, r)`: log of a colour) is not hair. */
function bareShade(column, line, one) {
  const loss = [0, 0], n = column.length;
  for (let r = 1, a = 0; r < n; r++) if (line[r] - column[r] < 1e-6) {
    for (let q = a + 1; q < r; q++) [0, 2].forEach((k, i) => { loss[i] += one(k, a) + (one(k, r) - one(k, a)) * (q - a) / (r - a) - one(k, q); });
    a = r;
  }
  return 1 - step(...HAIR, Math.max(0, loss[0]) / Math.max(1e-3, loss[1]));
}

const UNDER_EYE = { high: H1 - H0, ends: (c) => { const t = T0 + (T1 - T0) * c; return step(T0, 0.02, t) * (1 - step(0.86, T1, t)); }, hair: false };

/** `area`: height of the flat picture (cm), how much counts along it (0…1), and whether hair may lie in it. From the flat picture of one side (`px`: PATCH pixels, RGBA, rows down from the lid): `map`, how much darker the skin is than without the hollow (log), at the NET places, `tint`, the share each colour has in it, and `skin`: how much of it is skin, 0 behind glasses. */
export function findHollow(px, area = UNDER_EYE) {
  const [W, N] = PATCH, [C, R] = NET, v = new Float32Array(W * N), column = new Float32Array(N), own = TINT.map((k) => k * ENOUGH);
  for (let i = 0; i < W * N; i++) v[i] = Math.log((px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]) / 3 + 8);
  blur(blur(v, W, 1, 1.2), W, W, 1.2);
  const lines = [], sure = [];
  for (let c = 0; c < W; c++) {
    for (let r = 0; r < N; r++) column[r] = v[r * W + c];
    sure.push(skinShade(column, lines[c] = cover(column), area.high) * (area.hair ? bareShade(column, lines[c], (k, r) => Math.log(px[(r * W + c) * 4 + k] + 8)) : 1));
  }
  for (let c = 0; c < W; c++) {
    for (let r = 0; r < N; r++) column[r] = v[r * W + c];
    const line = lines[c], trust = Math.min(...sure.slice(Math.max(0, c - 2), c + 3)); // a rim does not end between two columns
    if (trust > 0.5) for (let k = 0; k < 3; k++) {
      const one = (r) => Math.log(px[(r * W + c) * 4 + k] + 8);
      for (let r = 1, a = 0; r < N; r++) if (line[r] - column[r] < 1e-6) { // from one place the line rests on to the next
        for (let q = a + 1, from = one(a), to = one(r); q < r; q++) { const d = line[q] - column[q]; own[k] += d * (from + (to - from) * (q - a) / (r - a) - one(q)); }
        a = r;
      }
    }
    for (let r = 0; r < N; r++) v[r * W + c] = trust * MOST * Math.tanh((line[r] - column[r]) / MOST);
  }
  blur(v, W, 1, 1.6); // neighbours agree, or the light would come in stripes
  const out = new Float32Array(C * R);
  for (let c = 0; c < C; c++) {
    const side = area.ends(c / (C - 1)), q = clamp(c * W / (C - 1) - 0.5, 0, W - 1), a = Math.min(W - 2, Math.floor(q));
    for (let r = 0; r < R; r++) {
      const p = clamp(r * N / (R - 1) - 0.5, 0, N - 1), b = Math.min(N - 2, Math.floor(p)), row = (j) => v[j * W + a] + (v[j * W + a + 1] - v[j * W + a]) * (q - a);
      out[r * C + c] = side * Math.min(1, r / 1.5, (R - 1 - r) / 2) * (row(b) + (row(b + 1) - row(b)) * (p - b)); // nothing at the rim of the patch
    }
  }
  const all = own.reduce((a, s, k) => a + SHARE[k] * s, 0);
  return { map: out, tint: own.map((s, k) => clamp(s / all, ...RANGE[k])), skin: hollowDepth(sure) };
}

// ---------------------------------------------------------------- shaders

/** Corners of the triangles of one side. */
export const netTriangles = (from = 0) => {
  const [C, R] = NET, out = [];
  for (let r = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++) { const a = from + r * C + c; out.push(a, a + 1, a + C, a + 1, a + C + 1, a + C); }
  return out;
};

export const HOLLOW_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPlace; // where it is in the picture, texture space; how much lighter it gets (log)
uniform int uFlat;                   // 1: lay the skin flat, 0: draw it where it is
out vec2 vUv;
out float vMore;
void main() {
  vec2 flat_ = vec2(gl_VertexID % ${NET[0]}, (gl_VertexID / ${NET[0]}) % ${NET[1]}) / vec2(${NET[0] - 1}.0, ${NET[1] - 1}.0);
  vUv = aPlace.xy;
  vMore = aPlace.z;
  gl_Position = vec4((uFlat == 1 ? flat_ : vUv) * 2.0 - 1.0, 0.0, 1.0);
}`;

export const HOLLOW_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec3 uTint;
in vec2 vUv;
in float vMore;
out vec4 color;
void main() { color = vec4(texture(uTex, vUv).rgb * exp(vMore * uTint), 1.0); }`;

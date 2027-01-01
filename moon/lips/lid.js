// The upper eyelids of the lens: where their crease is, where it should be, and the shaders that move it. engine.js draws it, lid.test.mjs checks the numbers.
//
// Measured on real people: the lid seen between lashes and crease grew from 1.2 to 2.1 mm (25 people, PMC13049709) and from 2.35 to 4.09 mm (with a lifting
// suture, PMC13697022). So one treatment adds 0.9 to 1.7 mm: the middle of the slider. Its end is overdone on purpose. Women on "most beautiful" lists show
// 3.9 mm, men 2.5 (PMC8376344).
//
// A lid is laid flat: `t` runs from the inner corner of the eye (0) to the outer one (1), `h` is the height above the edge of the lid, cm in the head's frame.
// The edge and its lashes never move. Where the crease can be seen, it moves up with the skin around it, the lid below it stretches and the fold above it
// gets lower. Where the fold hangs down to the lashes there is nothing to stretch: lid skin is made from the skin of the fold, with a new crease above it.

import { dose, facing, fillUp } from './sites.js';

// the edge of the upper lid and the brow above it, from the inner corner outwards; the middle of the lower lid
const EYES = [
  { side: -1, edge: [133, 173, 157, 158, 159, 160, 161, 246, 33], brow: [55, 65, 52, 53, 46], top: 159, low: 145 },
  { side: 1, edge: [362, 398, 384, 385, 386, 387, 388, 466, 263], brow: [285, 295, 282, 283, 276], top: 386, low: 374 },
];
export const STRIP = [72, 60]; // the flat picture of one lid in which the crease is looked for: columns along t, rows down from TOP to LOW
const TOP = 1.1, LOW = -0.1, T0 = -0.02, T1 = 1.12;
export const COLS = 36; // columns of the lid as it is drawn
const spread = (n) => Array.from({ length: n }, (_, i) => T0 + (T1 - T0) * i / (n - 1));
export const STRIP_T = spread(STRIP[0]), T = spread(COLS), H = Array.from({ length: STRIP[1] }, (_, i) => TOP + (LOW - TOP) * i / (STRIP[1] - 1));

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), step = (a, b, v) => { const q = clamp((v - a) / (b - a), 0, 1); return q * q * (3 - 2 * q); };

/**
 * Forms, cm at the middle of the slider:
 *   aim   : height of the crease above the edge of the lid; the lid gets what is missing, between `least` and `most`.
 *   along : how much of it, from the inner to the outer corner.
 */
export const LIDS = {
  natural: { aim: 0.46, least: 0.09, most: 0.17, along: (t) => step(-0.05, 0.42, t) * (1 - step(0.72, 1.14, t)) },
  open: { aim: 0.6, least: 0.15, most: 0.25, along: (t) => step(-0.08, 0.4, t) * (1 - step(0.7, 1.14, t)) },
  long: { aim: 0.5, least: 0.13, most: 0.21, along: (t) => step(0.1, 0.82, t) * (1 - step(0.92, 1.14, t)) },
};
const BOLD = 1.9; // end of the slider against the middle
const ROOM = 0.6; // share of the way to the brow that the crease may reach

/** What a form asks for at one position of the slider, as numbers that can glide from one form to the next. */
export function lidWish(form, volume) {
  const c = LIDS[form] || LIDS.natural, { part, past } = dose(volume);
  return { aim: c.aim, least: c.least, most: c.most, gain: part + past * (BOLD - 1), ...Object.fromEntries(T.map((t, i) => [`a${i}`, c.along(t)])) };
}

/** A smooth curve through points, at shares `ts` of its length; straight on beyond the ends. */
export function curveThrough(P, ts) {
  const n = P.length, u = [0];
  for (let i = 1; i < n; i++) u.push(u[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  for (let i = 0, l = u[n - 1] || 1; i < n; i++) u[i] /= l;
  const slope = P.map((p, i) => p.map((_, c) => {
    if (i === 0) return (P[1][c] - P[0][c]) / (u[1] || 1e-3);
    if (i === n - 1) return (P[i][c] - P[i - 1][c]) / (u[i] - u[i - 1] || 1e-3);
    const a = u[i] - u[i - 1] || 1e-3, b = u[i + 1] - u[i] || 1e-3;
    return (a * a * P[i + 1][c] + (b * b - a * a) * p[c] - b * b * P[i - 1][c]) / (a * b * (a + b));
  }));
  let k = 0;
  return ts.map((t) => {
    while (k < n - 2 && t >= u[k + 1]) k++;
    const h = u[k + 1] - u[k] || 1e-3, s = (t - u[k]) / h, c = clamp(s, 0, 1), c2 = c * c, c3 = c2 * c;
    return P[k].map((p, q) => (2 * c3 - 3 * c2 + 1) * p + (c3 - 2 * c2 + c) * h * slope[k][q] + (3 * c2 - 2 * c3) * P[k + 1][q] + (c3 - c2) * h * slope[k + 1][q] + (s - c) * h * slope[s > 1 ? k + 1 : k][q]);
  });
}

const mark = (f, i) => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]];

/** Both lids in the head's frame at places `ts`: points on the edge, the way up over the skin (1 cm high), and how far it is to the brow. `f`: landmarks. */
export function lidShape(f, ts) {
  return EYES.map(({ side, edge, brow }) => {
    const base = curveThrough(edge.map((i) => mark(f, i)), ts), over = brow.map((i) => mark(f, i)).sort((a, b) => side * (a[0] - b[0]));
    const up = [], room = [];
    base.forEach((p, i) => {
      const x = side * p[0];
      let k = 1;
      while (k < over.length - 1 && x > side * over[k][0]) k++;
      const a = over[k - 1], b = over[k], s = clamp((x - side * a[0]) / Math.max(1e-3, side * (b[0] - a[0])), 0, 1), high = a[1] + (b[1] - a[1]) * s - p[1];
      room.push(high);
      up.push([side * 0.1 * Math.max(0, ts[i] - 0.3), 1, (a[2] + (b[2] - a[2]) * s - p[2]) / Math.max(0.5, high)]);
    });
    return { base, up, room };
  });
}

/** How far each upper lid stands above the corners of its eye, and above the lower lid, cm. */
export const lidOpen = (f) => EYES.map(({ edge, top, low }) => ({ high: f[top * 3 + 1] - (f[edge[0] * 3 + 1] + f[edge[8] * 3 + 1]) / 2, gap: f[top * 3 + 1] - f[low * 3 + 1] }));

/** How much of each lid shows on a turned head. The far one goes before the bridge of the nose covers it. */
export const lidSeen = (x, y, z) => EYES.map(({ side }) => facing([side * 0.35, 0.1, 0.93], x, y, z, 0.3, 0.58));

function blur(v, sigma) {
  const r = Math.ceil(3 * sigma), w = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-(((i - r) / sigma) ** 2) / 2)), sum = w.reduce((a, b) => a + b, 0), n = v.length;
  return Array.from(v, (_, i) => { let s = 0; for (let j = -r; j <= r; j++) s += w[j + r] * v[clamp(i + j, 0, n - 1)]; return s / sum; });
}
const median = (a) => a.slice().sort((p, q) => p - q)[a.length >> 1];
const DEEP = 0.03, FIRST = 6, LAST = 62, SWING = 6; // a crease is at least this much darker than its surroundings (log); the columns searched; rows it may jump per column

/**
 * The crease in the flat picture of one lid (`px`: STRIP pixels, RGBA, rows from the top). `room`: way to the brow, one number per column.
 * Returns three curves over T: top of the lashes and height of the crease (cm above the edge), and how surely there is a crease (0: the fold hangs down to the lashes).
 */
export function findCrease(px, room) {
  const [W, N] = STRIP, g = [], dh = H[0] - H[1];
  for (let r = 0; r < N; r++) g.push(blur(Float32Array.from({ length: W }, (_, c) => { const k = (r * W + c) * 4; return Math.log((px[k] + px[k + 1] + px[k + 2]) / 3 + 8); }), 2));
  for (let c = 0; c < W; c++) { const col = blur(g.map((row) => row[c]), 0.7); for (let r = 0; r < N; r++) g[r][c] = col[r]; }
  // the lashes: from the darkest place near the edge up to where the skin has its own brightness again
  const lash = STRIP_T.map((_, c) => {
    let d = -1;
    const skin = [];
    for (let r = 0; r < N; r++) {
      if (H[r] > -0.06 && H[r] < 0.2 && (d < 0 || g[r][c] < g[d][c])) d = r;
      if (H[r] > 0.3 && H[r] < Math.max(0.4, 0.8 * room[c])) skin.push(g[r][c]);
    }
    const want = g[d][c] + 0.55 * (median(skin) - g[d][c]);
    while (d > 0 && g[d][c] < want && H[d] < 0.45) d--;
    return H[d];
  });
  const top = lash.map((_, c) => median(lash.slice(Math.max(0, c - 5), c + 6)));
  // the crease: a line darker than the skin on both sides of it, followed from one corner to the other
  const n = Math.max(2, Math.round(0.08 / dh)), sum = g.map(() => new Float64Array(W));
  const total = Array.from({ length: W }, (_, c) => { const s = [0]; for (let r = 0; r < N; r++) s.push(s[r] + g[r][c]); return s; }), mean = (c, a, b) => (total[c][b + 1] - total[c][a]) / (b - a + 1);
  const valley = sum.map((row, r) => row.map((_, c) => (r < 2 * n || r >= N - 2 * n ? -1 : Math.min(mean(c, r - 2 * n, r - n), mean(c, r + n, r + 2 * n)) - mean(c, r - 1, r + 1))));
  const score = (r, c) => (H[r] < top[c] + 0.03 || H[r] > 0.72 * room[c] ? -3 : clamp(14 * valley[r][c], -0.5, 1.5) - 0.5 * ((H[r] - 0.4) / 0.45) ** 2);
  let best = Array.from({ length: N }, (_, r) => score(r, FIRST));
  const back = [];
  for (let c = FIRST + 1; c < LAST; c++) {
    const from = new Int16Array(N), next = [];
    for (let r = 0; r < N; r++) {
      let q = -1e9;
      for (let m = Math.max(0, r - SWING); m <= Math.min(N - 1, r + SWING); m++) { const v = best[m] - 0.15 * (r - m) ** 2; if (v > q) { q = v; from[r] = m; } }
      next.push(q + score(r, c));
    }
    back.push(from); best = next;
  }
  const path = [best.indexOf(Math.max(...best))];
  for (const b of back.reverse()) path.unshift(b[path[0]]);
  const at = (c) => path[clamp(c, FIRST, LAST - 1) - FIRST];
  const seen = blur(STRIP_T.map((_, c) => (valley[at(c)][clamp(c, FIRST, LAST - 1)] > DEEP ? 1 : 0)), 8).map((v) => step(0.3, 0.75, v));
  const low = blur(top, 4).map((v) => Math.min(v, 0.3)), line = blur(STRIP_T.map((_, c) => H[at(c)]), 2), hung = blur(STRIP_T.map((_, c) => Math.min(H[at(c)], low[c] + 0.05)), 6);
  const over = (v) => T.map((_, i) => { const q = i * (W - 1) / (COLS - 1), k = Math.min(W - 2, Math.floor(q)); return v[k] + (v[k + 1] - v[k]) * (q - k); });
  return { lash: over(low), crease: over(line.map((v, c) => seen[c] * v + (1 - seen[c]) * hung[c])), seen: over(seen) };
}

const FOLLOW = 0.85; // a lid that closes leaves its crease behind: the way from edge to crease grows by this share of the way the edge goes down
/** Height of the crease over the open lid from the height seen now. `down`: how far the middle of the lid stands below its usual place, cm. */
export const atRest = (crease, down) => crease.map((v, i) => v - FOLLOW * down * Math.max(0, 4 * T[i] * (1 - T[i])));

const THIN = 0.07, SOFT = 6 * (COLS - 1) / (STRIP[0] - 1);
/** What is drawn on one lid, per column: top of the lashes, crease, how far it goes up, how surely it is seen; and where the skin of the fold comes to rest. */
export function lidPlan(known, wish, room, down, on) {
  const middle = median(known.crease.filter((_, i) => T[i] > 0.3 && T[i] < 0.82)), most = fillUp(wish.aim - middle, wish) * wish.gain;
  const crease = atRest(known.crease, -down).map((v, i) => Math.max(v, known.lash[i] + 0.02 + THIN)), inner = known.seen.filter((_, i) => T[i] > 0.15 && T[i] < 0.9);
  // a lid that hangs in places gets one even arch: where its crease already shows it is high enough and hardly moves
  const whole = step(0.35, 0.85, inner.reduce((a, b) => a + b, 0) / inner.length), base = Math.min(middle + FOLLOW * down, median(crease));
  const want = crease.map((v, i) => { const add = most * wish[`a${i}`]; return v + add * whole + (1 - whole) * Math.max(0, base + add - v); }), even = blur(want, SOFT);
  return T.map((_, i) => {
    const own = known.seen[i] * whole, goal = own * want[i] + (1 - own) * even[i], free = Math.max(0, ROOM * room[i] - crease[i]), lift = Math.max(0, goal - crease[i]);
    const up = on * free * Math.tanh(lift / Math.max(free, 1e-3));
    return { low: known.lash[i] + 0.02, crease: crease[i], up, seen: known.seen[i], rest: Math.max(0.85 * room[i], crease[i] + up + 0.25) };
  });
}

const BAND = 0.05; // half the width of the crease with the shade beside it: moves in one piece
/** Which place of the lid as it was is seen at height `h` of the new one; `from` in the shader is the same. */
export function lidFrom(h, { low, crease, up, rest }) {
  const now = crease + up;
  if (h <= low || h >= rest) return h;
  if (h < now - BAND) return low + (crease - BAND - low) * (h - low) / (now - BAND - low);
  return h < now + BAND ? h - up : crease + BAND + (rest - crease - BAND) * (h - now - BAND) / (rest - now - BAND);
}

// ---------------------------------------------------------------- shaders

/** Lays one lid flat. */
export const FLAT_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uCol[${STRIP[0]}]; // per column: the edge of the lid, and 1 cm up from it, texture space
uniform float uFrom;            // first column of this lid in the picture
out vec4 color;
void main() {
  vec4 c = uCol[int(gl_FragCoord.x - uFrom)];
  color = texture(uTex, c.xy + c.zw * mix(${TOP.toFixed(2)}, ${LOW.toFixed(2)}, (gl_FragCoord.y - 0.5) / ${STRIP[1] - 1}.0));
}`;

export const LID_VS = `#version 300 es
precision highp float;
uniform vec4 uCol[${COLS}];
uniform vec4 uFit[${COLS}];  // top of the lashes, crease, how far it goes up, how surely it is seen
uniform float uRest[${COLS}];
out vec2 vUv, vUp, vAlong;
out float vH, vRest;
out vec4 vFit;
void main() {
  int c = gl_VertexID / 2, a = max(c - 1, 0), b = min(c + 1, ${COLS - 1});
  vH = gl_VertexID % 2 == 0 ? 0.0 : uRest[c];
  vUp = uCol[c].zw;
  vAlong = (uCol[b].xy - uCol[a].xy) / float(b - a);
  vUv = uCol[c].xy + vUp * vH;
  vFit = uFit[c];
  vRest = uRest[c];
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;

export const LID_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
in vec2 vUv, vUp, vAlong;
in float vH, vRest;
in vec4 vFit;
out vec4 color;
const float BAND = ${BAND.toFixed(3)};
vec3 at(float s) { return texture(uTex, vUv + vUp * (s - vH)).rgb; }
vec3 soft(float s) { // the colour there without lines and hairs
  vec2 p = vUv + vUp * (s - vH), u = vUp * 0.045, a = vAlong * 1.3;
  return (texture(uTex, p).rgb * 2.0 + texture(uTex, p + a).rgb + texture(uTex, p - a).rgb + texture(uTex, p + u).rgb + texture(uTex, p - u).rgb
    + texture(uTex, p + a + u).rgb * 0.5 + texture(uTex, p - a + u).rgb * 0.5 + texture(uTex, p + a - u).rgb * 0.5 + texture(uTex, p - a - u).rgb * 0.5) / 8.0;
}
float tone(vec3 c) { return dot(c, vec3(0.3333)) + 0.03; }
void main() {
  float h = vH, low = vFit.x, crease = vFit.y, up = vFit.z, seen = vFit.w, now = crease + up, rest = vRest;
  float from = h <= low || h >= rest ? h : h < now - BAND ? low + (crease - BAND - low) * (h - low) / (now - BAND - low)
    : h < now + BAND ? h - up : crease + BAND + (rest - crease - BAND) * (h - now - BAND) / (rest - now - BAND);
  vec3 c = at(from);
  if (seen < 0.996) {
    float k = clamp(up / 0.12, 0.0, 1.0), d = h - now;
    vec3 own = at(h), made;
    // sharp on the lid's side, the fold above it rounds off
    float line = 1.0 - k * (d < 0.0 ? 0.15 * exp(-d * d / 0.0025) + 0.07 * exp(d / 0.1) : 0.15 * exp(-d * d / 0.0036) + 0.07 * exp(-d / 0.12));
    if (d < 0.0) {
      float s = crease + 0.1 + 0.8 * (h - low); // a place of the fold, for the grain of its skin
      vec3 plain = soft(crease + 0.16) * 0.97 + 0.6 * (at(s) - soft(s));
      float hair = min(1.0, tone(own) / tone(soft(crease + 0.14)));
      made = plain * (1.0 - (1.0 - hair) * (1.0 - smoothstep(low + 0.02, low + 0.14, h)));
    } else made = at(mix(crease + 0.07, rest, clamp((h - now) / (rest - now), 0.0, 1.0)));
    c = mix(mix(own, made * line, k * smoothstep(low - 0.02, low + 0.05, h)), c, seen);
  }
  color = vec4(c, 1.0);
}`;

// The network of the speed test as plain data, and the numbers around it. No graphics here: see net.js.
// Shape: a U-net of MobileNet blocks (depthwise 3x3, then 1x1), input = the square around the nose, output = 8 values for every second pixel.

/** Sizes to try, small to large. side: pixels of the input square, width: channels at the finest level, blocks: per level, down and up. */
export const SIZES = [
  { name: 'S', side: 128, width: 16, blocks: 2 },
  { name: 'M', side: 192, width: 24, blocks: 2 },
  { name: 'L', side: 256, width: 32, blocks: 2 },
  { name: 'XL', side: 256, width: 48, blocks: 2 },
];
export const LEVELS = 4, INPUT = 12, OUTPUT = 8; // input: 2 x 2 pixels of 3 colours each; output: shift x y, two unused, colour difference r g b, cover

/**
 * Steps of the network in order. Channels are kept in groups of four ("tiles"). Every step makes tensor `out` (a number) from `a` and maybe `b`:
 *   pw   1x1, all channels to all channels; b = added at the end (the short cut of a block)
 *   dw   3x3 within each channel; stride 2 halves the side; beyond the rim the picture is mirrored (-1 is 1)
 *   up   twice the side, plus b
 * Tensor 0 is the input.
 */
export function network({ side, width, blocks, input = INPUT, output = OUTPUT }) {
  const steps = [], shapes = [{ side: side / 2, channels: input }];
  const add = (step, s, channels) => { shapes.push({ side: s, channels }); steps.push({ ...step, out: shapes.length - 1 }); return shapes.length - 1; };
  const pw = (a, channels, b = null, last = false) => add({ op: 'pw', a, b, last }, shapes[a].side, channels);
  const dw = (a, stride = 1) => add({ op: 'dw', a, b: null, stride }, shapes[a].side / stride, shapes[a].channels);
  const block = (t) => pw(dw(t), shapes[t].channels, t);
  const skips = [];
  let t = pw(0, width);
  for (let l = 0; l < LEVELS; l++) {
    if (l) t = pw(dw(t, 2), width << l);
    for (let i = 0; i < blocks; i++) t = block(t);
    skips.push(t);
  }
  for (let l = LEVELS - 2; l >= 0; l--) {
    t = pw(t, width << l);
    t = add({ op: 'up', a: t, b: skips[l] }, shapes[t].side * 2, width << l);
    for (let i = 0; i < blocks; i++) t = block(t);
  }
  pw(t, output, null, true);
  return { steps, shapes };
}

/** Multiplications for one picture. */
export function work({ steps, shapes }) {
  return steps.reduce((sum, s) => {
    const from = shapes[s.a], to = shapes[s.out], px = to.side * to.side;
    return sum + (s.op === 'pw' ? px * from.channels * to.channels : s.op === 'dw' ? px * 9 * to.channels : 0);
  }, 0);
}

/** Where to cut the steps so that each of `n` pictures in a row gets about the same share of the work: [0, ..., number of steps]. */
export function cuts(plan, n) {
  const all = work(plan), at = [0];
  let sum = 0;
  plan.steps.forEach((s, i) => {
    sum += work({ steps: [s], shapes: plan.shapes });
    if (at.length < n && sum >= all * at.length / n) at.push(i + 1);
  });
  return [...at, plan.steps.length];
}

export const KEEPS = 0.9; // share of the lens' own speed that a network has to leave
/** The best of `live` (small to large, first one without a network): the last that keeps up, or the fastest if none does. */
export function best(live) {
  const [bare, ...rest] = live, good = rest.filter((r) => r.fps >= bare.fps * KEEPS);
  return good.at(-1) ?? rest.reduce((a, b) => (b.fps > a.fps ? b : a));
}

/** Which texture each tensor lives in: a texture is used again once nobody needs its tensor any more. */
export function places({ steps, shapes }) {
  const last = shapes.map(() => 0), at = shapes.map(() => -1), slots = [], free = [];
  steps.forEach((s, i) => { last[s.a] = i; if (s.b !== null) last[s.b] = i; });
  last[shapes.length - 1] = Infinity;
  const take = (t) => {
    const { side, channels } = shapes[t], k = free.findIndex((n) => slots[n].side === side && slots[n].channels === channels);
    at[t] = k < 0 ? slots.push({ side, channels }) - 1 : free.splice(k, 1)[0];
  };
  take(0);
  steps.forEach((s, i) => {
    take(s.out);
    for (const t of new Set([s.a, s.b])) if (t !== null && last[t] === i) free.push(at[t]);
  });
  return { at, slots };
}

const TOP = 10, CHIN = 152, ROOT = 168, BASE = 2, SHARE = 0.7;
/**
 * The square around the nose in pixels of the picture: middle, half side, and the direction of its right edge. marks: x, y, z as shares (z of the width).
 * Its size comes from forehead to chin in space: in the picture that way shrinks to half when the head looks up by 55 degrees, and the nose filled the square.
 */
export function square(marks, W, H) {
  const p = (i) => [marks[i * 3] * W, marks[i * 3 + 1] * H, marks[i * 3 + 2] * W], [a, b, r, n] = [TOP, CHIN, ROOT, BASE].map(p);
  const down = [b[0] - a[0], b[1] - a[1]], high = Math.hypot(...down) || 1, long = Math.hypot(high, b[2] - a[2]);
  return { middle: [(r[0] + n[0]) / 2, (r[1] + n[1]) / 2], half: long * SHARE / 2, right: [down[1] / high, -down[0] / high] };
}

/** On a still head the answers are averaged over time, or camera noise makes the nose quiver; a head that moves must not wait. share: how much a new answer counts. */
export const STILL = { share: 0.18, from: 0.006, to: 0.04 };
/** How much a new answer counts, by how far the square moved since the last run (shares of its half side). */
export function trust(before, now, { share: least, from, to } = STILL) {
  if (!before) return 1;
  const far = Math.hypot(now.middle[0] - before.middle[0], now.middle[1] - before.middle[1]) / now.half + Math.abs(now.half / before.half - 1) + Math.hypot(now.right[0] - before.right[0], now.right[1] - before.right[1]);
  return least + (1 - least) * Math.min(1, Math.max(0, (far - from) / (to - from)));
}

export const REST = { share: 0.12, from: 0.008, to: 0.022 };
/** The square of the picture before drawn towards the new one: in weak light the tracker wanders by a pixel or so on a head that is still. */
export function rest(before, now, how = REST) {
  const k = trust(before, now, how), mix = (a, b) => a + (b - a) * k;
  if (k === 1) return now;
  const right = [mix(before.right[0], now.right[0]), mix(before.right[1], now.right[1])], n = Math.hypot(...right);
  return { middle: [mix(before.middle[0], now.middle[0]), mix(before.middle[1], now.middle[1])], half: mix(before.half, now.half), right: right.map((v) => v / n) };
}

const AROUND = [168, 6, 197, 195, 5, 4, 1, 2, 98, 327, 129, 358, 122, 351, 196, 419, 50, 280, 205, 425, 8, 9, 107, 336, 133, 362, 33, 263, 130, 359, 117, 346, 118, 347, 101, 330, 36, 266, 203, 423, 206, 426, 165, 391, 92, 322, 186, 410, 0, 37,
  267, 193, 417, 245, 465, 188, 412, 174, 399, 217, 437, 126, 355, 142, 371, 209, 429, 49, 279, 48, 278, 115, 344, 220, 440, 45, 275, 51, 281, 3, 248];
const PLACES = [...AROUND, ...Array.from({ length: 468 }, (_, i) => i).filter((i) => !AROUND.includes(i)).filter((_, k) => k % 3 === 0)]; // some of the whole face too: on a turned head they are the better ones
/**
 * Where the face is in the picture: many places on and around the nose, in pixels. From the landmarks as the tracker gives them: those the lens has calmed
 * come late, so on a phone in the hand the nose slid about 2 pixels over the face (1.9 against 0.4 with these).
 */
export const spots = (marks, W, H) => PLACES.map((i) => [marks[i * 3] * W, marks[i * 3 + 1] * H]);

/** The square of the picture before, moved with the face, and slowly drawn to where the landmarks want it: four of them alone make it tremble. */
export const DRIFT = { share: 0.1, from: 0.03, to: 0.15 };
export function follow(before, measured, now, then) {
  if (!before) return measured;
  const [a, b, x, c, , y] = alike(then, now), [mx, my] = before.middle, [rx, ry] = before.right, size = Math.hypot(a, c) || 1;
  const moved = { middle: [a * mx + b * my + x, c * mx + a * my + y], half: before.half * size, right: [(a * rx + b * ry) / size, (c * rx + a * ry) / size] };
  return rest(moved, measured, DRIFT);
}
/** Best turn, size and shift from places `from` to places `to`, as a map like carry(). */
export function alike(from, to) {
  const n = from.length, mean = (l, c) => l.reduce((s, p) => s + p[c], 0) / n, [ax, ay, bx, by] = [mean(from, 0), mean(from, 1), mean(to, 0), mean(to, 1)];
  let d = 0, c = 0, s = 0;
  from.forEach(([px, py], i) => { const x = px - ax, y = py - ay, u = to[i][0] - bx, v = to[i][1] - by; d += x * x + y * y; c += x * u + y * v; s += x * v - y * u; });
  c /= d || 1; s /= d || 1;
  return [c, -s, bx - c * ax + s * ay, s, c, by - s * ax - c * ay];
}

/** How the head lies in the square: those places as shares of its half side, like the answers of the network, and where the face looks. */
export function pose(spots, { middle, half, right }, looks = [0, 0, 1]) {
  const at = spots.map(([px, py]) => { const x = px - middle[0], y = py - middle[1]; return [(x * right[0] + y * right[1]) / half, (y * right[0] - x * right[1]) / half]; });
  return { at, looks: [...looks] };
}
export const SAME = [1, 0, 0, 0, 1, 0];
/** Best affine map from the places of pose `now` to those of pose `then`: x' = m0 x + m1 y + m2, y' = m3 x + m4 y + m5. An answer about an earlier picture is laid on the nose with it. */
export function carry(now, then) {
  if (!now || !then) return SAME;
  const n = now.at.length, mean = (l, c) => l.reduce((s, p) => s + p[c], 0) / n, [ax, ay, bx, by] = [mean(now.at, 0), mean(now.at, 1), mean(then.at, 0), mean(then.at, 1)];
  let xx = 0, xy = 0, yy = 0, ux = 0, uy = 0, vx = 0, vy = 0;
  now.at.forEach(([px, py], i) => {
    const x = px - ax, y = py - ay, u = then.at[i][0] - bx, v = then.at[i][1] - by;
    xx += x * x; xy += x * y; yy += y * y; ux += u * x; uy += u * y; vx += v * x; vy += v * y;
  });
  const d = xx * yy - xy * xy;
  if (d < 1e-6) return SAME;
  const row = (p, q) => [(p * yy - q * xy) / d, (q * xx - p * xy) / d], [a, b] = row(ux, uy), [c, e] = row(vx, vy);
  return [a, b, bx - a * ax - b * ay, c, e, by - c * ax - e * ay];
}

/** How much a new answer counts when the last one is carried along with the head: only a turning head shows the network something new. from, to: degrees since the last run. */
export const TURN = { share: 0.2, most: 1, from: 0.3, to: 2 };
export function news(now, then, { share: least, most, from, to } = TURN) {
  if (!now || !then) return 1;
  const dot = now.looks.reduce((s, v, i) => s + v * then.looks[i], 0), turned = Math.acos(Math.min(1, Math.max(-1, dot))) * 180 / Math.PI;
  return least + (most - least) * Math.min(1, Math.max(0, (turned - from) / (to - from)));
}

const sorted = (l) => l.slice().sort((x, y) => x - y);
export const share = (l, q) => (l.length ? sorted(l)[Math.min(l.length - 1, Math.floor(l.length * q))] : 0);
/** gaps, lags: ms between finished pictures, and from the camera to the finished picture. */
export function summary(gaps, lags) {
  const total = gaps.reduce((x, y) => x + y, 0);
  return { fps: total ? 1000 * gaps.length / total : 0, gap: share(gaps, 0.9), lag: share(lags, 0.5) };
}

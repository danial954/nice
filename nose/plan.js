// The network of the speed test as plain data, and the numbers around it. No graphics here: see net.js.
// Shape: a U-net of MobileNet blocks (depthwise 3x3, then 1x1), input = the square around the nose, output = 8 values for every second pixel.

/** Sizes to try, small to large. side: pixels of the input square, width: channels at the finest level, blocks: per level, down and up. */
export const SIZES = [
  { name: 'S', side: 128, width: 16, blocks: 2 },
  { name: 'M', side: 192, width: 24, blocks: 2 },
  { name: 'L', side: 256, width: 32, blocks: 2 },
  { name: 'XL', side: 256, width: 48, blocks: 2 },
];
export const LEVELS = 4, INPUT = 12, OUTPUT = 8; // input: 2 x 2 pixels of 3 colours each; output: shift x y, two unused, colour difference r g b, unused

/**
 * Steps of the network in order. Channels are kept in groups of four ("tiles"). Every step makes tensor `out` (a number) from `a` and maybe `b`:
 *   pw   1x1, all channels to all channels; b = added at the end (the short cut of a block)
 *   dw   3x3 within each channel; stride 2 halves the side; beyond the rim the picture is mirrored (-1 is 1)
 *   up   twice the side, plus b
 * Tensor 0 is the input.
 */
export function network({ side, width, blocks }) {
  const steps = [], shapes = [{ side: side / 2, channels: INPUT }];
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
  pw(t, OUTPUT, null, true);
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
/** The square around the nose in pixels of the picture: middle, half side, and the direction of its right edge. marks: x, y, z as shares. */
export function square(marks, W, H) {
  const p = (i) => [marks[i * 3] * W, marks[i * 3 + 1] * H], [a, b, r, n] = [TOP, CHIN, ROOT, BASE].map(p);
  const down = [b[0] - a[0], b[1] - a[1]], high = Math.hypot(...down) || 1;
  return { middle: [(r[0] + n[0]) / 2, (r[1] + n[1]) / 2], half: high * SHARE / 2, right: [down[1] / high, -down[0] / high] };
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
export function rest(before, now) {
  const k = trust(before, now, REST), mix = (a, b) => a + (b - a) * k;
  if (k === 1) return now;
  const right = [mix(before.right[0], now.right[0]), mix(before.right[1], now.right[1])], n = Math.hypot(...right);
  return { middle: [mix(before.middle[0], now.middle[0]), mix(before.middle[1], now.middle[1])], half: mix(before.half, now.half), right: right.map((v) => v / n) };
}

const sorted = (l) => l.slice().sort((x, y) => x - y);
export const share = (l, q) => (l.length ? sorted(l)[Math.min(l.length - 1, Math.floor(l.length * q))] : 0);
/** gaps, lags: ms between finished pictures, and from the camera to the finished picture. */
export function summary(gaps, lags) {
  const total = gaps.reduce((x, y) => x + y, 0);
  return { fps: total ? 1000 * gaps.length / total : 0, gap: share(gaps, 0.9), lag: share(lags, 0.5) };
}

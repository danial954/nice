// Run:  node --test tools/lab/lip_lens/fold.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { FAINT_FOLD, findFold, foldFill, foldLight, foldNet, foldSeen, follow } from '../../../pwa/lips/fold.js';
import { NET, PATCH, hollowClear, hollowDepth, settle } from '../../../pwa/lips/hollow.js';
import { canonicalSkin } from './skin.mjs';

const { marks } = canonicalSkin('chin'), [C, R] = NET, [W, N] = PATCH, most = (v) => Math.max(...v), SKIN = [190, 150, 120];
/** A flat picture of the skin beside a fold; `loss(t, h)`: how much darker (log), `tint`: how the loss is shared between the colours. */
function picture(loss, { tint = [0.75, 1.1, 1.3], noise = 0, seed = 1 } = {}) {
  const px = new Uint8Array(W * N * 4), random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  for (let r = 0; r < N; r++) for (let c = 0; c < W; c++) { const d = loss((c + 0.5) / W, (r + 0.5) / N), n = noise * random(); px.set([...SKIN.map((s, k) => s * Math.exp(-d * tint[k]) + n), 255], (r * W + c) * 4); }
  return px;
}
const valley = (deep, at = 0.5, wide = 0.13) => (t, h) => deep * Math.exp(-(((h - at) / wide) ** 2) / 2);
const axes = (deg) => { const [s, c] = [Math.sin(deg * Math.PI / 180), Math.cos(deg * Math.PI / 180)]; return [[c, 0, s], [0, -1, 0], [s, 0, -c]]; };

test('nothing at zero, more with every step, about half with one treatment, and never all of it', () => {
  assert.equal(foldFill(0), 0);
  for (let v = 0.1; v < 1.01; v += 0.1) assert.ok(foldFill(v) > foldFill(v - 0.1), `${v}`);
  assert.ok(foldFill(0.6) > 0.45 && foldFill(0.6) < 0.6 && foldFill(1) < 0.9);
});

test('a fold is found where it is, and gets shallower without turning into a bright stripe', () => {
  for (const deep of [0.1, 0.2, 0.35]) for (const at of [0.4, 0.55]) {
    const v = valley(deep, at), { map, skin } = findFold(picture(v)), row = Array.from({ length: R }, (_, r) => map[r * C + 13]);
    assert.ok(skin > 0.95, `${skin}`);
    assert.ok(Math.abs(row.indexOf(most(row)) / (R - 1) - at) < 0.08, `${deep} ${at}`);
    assert.ok(most(row) > 0.65 * deep && most(row) < 1.03 * deep, `${deep}: ${most(row)}`);
    const light = foldLight(map, foldFill(1));
    row.forEach((m, r) => assert.ok(light[r * C + 13] - v(0.5, r / (R - 1)) < 0.012, `${deep} ${at} ${r}`));
  }
});

test('up to one treatment the light is the shade itself; what the end of the slider adds runs out gently', () => {
  const { map } = findFold(picture(valley(0.3))), middle = foldFill(0.6), end = foldFill(1), one = foldLight(map, middle), all = foldLight(map, end);
  const steep = (m) => { let s = 0; for (let r = 0; r < R; r++) for (let c = 1; c < C; c++) s = Math.max(s, Math.abs(m[r * C + c] - m[r * C + c - 1])); return s; };
  map.forEach((v, k) => { assert.ok(Math.abs(one[k] - v * middle) < 1e-6); assert.ok(all[k] >= one[k] - 1e-6 && all[k] <= v * end + 1e-6); });
  assert.ok(most(all) > 1.1 * most(one));
  assert.ok(steep(all) < 1.15 * steep(one), `${steep(all) / steep(one)}`); // with the shade itself it would be end / middle
});

test('a moustache is no fold: hair takes as much from red as from blue', () => {
  for (const deep of [0.3, 0.7, 1.2]) for (const from of [0.4, 0.6]) {
    const { map } = findFold(picture((t, h) => (h > from && h < 0.95 ? deep : 0), { tint: [1.05, 1, 0.95] }));
    assert.ok(most(map) < 0.02, `${deep} ${from}: ${most(map)}`);
  }
});

test('skin without a fold gets no light, also when lit from the side or seen by a dim camera', () => {
  for (const v of [() => 0, (t, h) => 0.35 * h, (t, h) => 0.35 * (1 - h), (t) => 0.4 * t]) assert.ok(most(findFold(picture(v)).map) < 0.015);
  let mean = null;
  for (let k = 1; k <= 12; k++) mean = settle(mean, picture(() => 0.6, { noise: 22, seed: 97 * k }));
  assert.ok(hollowDepth(findFold(mean).map) < FAINT_FOLD);
  assert.ok(hollowDepth(findFold(picture(valley(0.2))).map) > FAINT_FOLD);
});

test('when a smile lets go the light goes with it; grain alone changes little', () => {
  const deep = follow(null, picture(valley(0.35))), smooth = findFold(follow(deep, picture(() => 0))).map;
  assert.ok(most(smooth) < 0.02, `${most(smooth)}`);
  const still = picture(() => 0.6), grain = picture(() => 0.6, { noise: 22, seed: 5 }), mean = follow(follow(null, still), grain);
  let moved = 0, all = 0;
  for (let i = 0; i < still.length; i++) { moved += Math.abs(mean[i] - still[i]); all += Math.abs(grain[i] - still[i]); }
  assert.ok(moved < 0.45 * all, `${moved / all}`);
});

test('the light ends softly at the nose, at the corner of the mouth and on both long sides', () => {
  const { map } = findFold(picture(valley(0.3)));
  for (let c = 0; c < C; c++) assert.ok(map[c] === 0 && map[(R - 1) * C + c] === 0);
  for (let r = 0; r < R; r++) { assert.ok(map[r * C] < 1e-6 && map[r * C + C - 1] < 1e-6); for (let c = 1; c < C; c++) assert.ok(Math.abs(map[r * C + c] - map[r * C + c - 1]) < 0.1, `${r} ${c}`); }
});

test('the places run from beside the nose to beside the mouth, the same on both sides, and off the lips', () => {
  const [left, right] = foldNet(marks), at = (i) => [...marks.slice(i * 3, i * 3 + 3)], p = (net, r, c) => [...net.slice((r * C + c) * 3, (r * C + c) * 3 + 3)];
  for (let k = 0; k < C * R; k++) assert.ok(Math.abs(left[k * 3] + right[k * 3]) < 0.02 && Math.abs(left[k * 3 + 1] - right[k * 3 + 1]) < 0.02, `${k}`);
  for (let c = 1; c < C; c++) assert.ok(p(right, 7, c)[1] < p(right, 7, c - 1)[1]);
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) assert.ok(p(right, r, c)[0] > at(1)[0] + 1.5, `${r} ${c}`);
  assert.ok(p(right, R - 1, C - 1)[0] > at(291)[0] + 0.1);
});

test('a side that turns away fades and is gone before it is seen edge on, the near one stays', () => {
  assert.deepEqual(foldSeen(...axes(0)), [1, 1]);
  const net = foldNet(marks), on = (deg) => { const seen = foldSeen(...axes(deg)); return hollowClear(net, marks, ...axes(deg)).map((v, i) => seen[i] * hollowDepth(v)); };
  for (const deg of [10, 20, 30, 40, 50, 60, 75]) foldSeen(...axes(deg)).forEach((v, i) => assert.ok(Math.abs(v - foldSeen(...axes(-deg))[1 - i]) < 1e-6));
  for (const sign of [1, -1]) {
    const far = [0, 20, 30, 40, 50].map((d) => Math.min(...on(sign * d))), near = [0, 20, 30, 40, 50].map((d) => Math.max(...on(sign * d)));
    far.forEach((v, i) => assert.ok(!i || v <= far[i - 1] + 1e-6, `${far}`));
    assert.ok(far[1] > 0.9 && far[3] < 0.15 && far[4] < 0.01 && Math.min(...near) > 0.95, `${far} ${near}`);
  }
});

// Run:  node --test tools/lab/lip_lens/hollow.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { FAINT, NET, PATCH, cover, findHollow as find, hollowClear, hollowDepth, hollowFill, hollowNet, hollowSeen, netTriangles, settle } from '../../../pwa/lips/hollow.js';
import { canonicalSkin } from './skin.mjs';

const findHollow = (px) => find(px).map;
const { marks } = canonicalSkin('chin'), [C, R] = NET, [W, N] = PATCH, most = (v) => Math.max(...v), column = (map, c) => Array.from({ length: R }, (_, r) => map[r * C + c]);
/** A flat picture of the skin below an eye, `v(t, h)`: brightness, t and h from 0 to 1. */
function picture(v, { noise = 0, seed = 1 } = {}) {
  const px = new Uint8Array(W * N * 4), random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  for (let r = 0; r < N; r++) for (let c = 0; c < W; c++) { const q = 160 * v((c + 0.5) / W, (r + 0.5) / N) + noise * random(); px.set([q * 1.2, q, q * 0.8, 255], (r * W + c) * 4); }
  return px;
}
const valley = (deep, at = 0.5, wide = 0.15) => (t, h) => Math.exp(-deep * Math.exp(-(((h - at) / wide) ** 2) / 2));
const axes = (deg) => { const [s, c] = [Math.sin(deg * Math.PI / 180), Math.cos(deg * Math.PI / 180)]; return [[c, 0, s], [0, -1, 0], [s, 0, -c]]; }, turned = (deg) => hollowSeen(...axes(deg));

test('nothing at zero, more with every step, and never more than all of the shade', () => {
  assert.equal(hollowFill(0), 0);
  for (let v = 0.1; v < 1.01; v += 0.1) assert.ok(hollowFill(v) > hollowFill(v - 0.1), `${v}`);
  assert.ok(hollowFill(0.6) > 0.6 && hollowFill(0.6) < 0.75 && hollowFill(1) <= 1);
});

test('a hollow is found where it is, and nearly as deep as it is', () => {
  for (const deep of [0.08, 0.15, 0.25]) for (const at of [0.4, 0.55]) {
    const v = column(findHollow(picture(valley(deep, at))), 13), r = v.indexOf(most(v));
    assert.ok(Math.abs(r / (R - 1) - at) < 0.06, `${at}: ${r / (R - 1)}`);
    assert.ok(most(v) > 0.7 * deep && most(v) < 1.02 * deep, `${deep}: ${most(v)}`);
  }
});

test('skin without a hollow gets no light: even, brighter towards the cheek, or lit from the side', () => {
  for (const v of [() => 1, (t, h) => 0.7 + 0.3 * h, (t, h) => 1 - 0.3 * h, (t) => 0.6 + 0.4 * t]) assert.ok(most(findHollow(picture(v))) < 0.012, `${most(findHollow(picture(v)))}`);
});

test('with a new light the shade that is left is never brighter than the skin around it', () => {
  const v = valley(0.25), map = findHollow(picture(v)), end = hollowFill(1);
  for (let r = 0; r < R; r++) assert.ok(Math.log(v(0.5, r / (R - 1))) + end * map[r * C + 13] < 0.012, `${r}`);
});

test('the light is in proportion to the hollow, from a faint one to a very dark one', () => {
  for (const wide of [0.1, 0.15, 0.22]) {
    const share = [0.1, 0.2, 0.35, 0.5, 0.7].map((deep) => most(findHollow(picture(valley(deep, 0.5, wide)))) / deep);
    assert.ok(Math.min(...share) > 0.78 * Math.max(...share), `${wide}: ${share.map((v) => v.toFixed(2)).join(' ')}`);
  }
});

test('the rim of a pair of glasses is not taken for a hollow: thin or thick, black or brown, level or slanting', () => {
  const edge = (x) => 1 / (1 + Math.exp(-x / 0.014)), rim = (deep, wide, slant) => (t, h) => { const y = h - 0.6 - slant * (t - 0.5); return Math.exp(-deep * (edge(y + wide / 2) - edge(y - wide / 2))); };
  for (const deep of [0.6, 1, 1.6]) for (const wide of [0.08, 0.15, 0.25]) for (const slant of [0, 0.25]) {
    const { map, skin } = find(picture(rim(deep, wide, slant)));
    assert.ok(most(map) < 0.03 && skin < 0.4, `${deep} ${wide} ${slant}: ${most(map)} ${skin}`);
  }
  assert.ok(find(picture(valley(0.6))).skin > 0.99);
});

test('grain of a dim camera makes no hollow', () => {
  let mean = null;
  for (let k = 1; k <= 12; k++) mean = settle(mean, picture(() => 0.5, { noise: 24, seed: 97 * k }));
  const map = findHollow(mean);
  assert.ok(hollowDepth(map) < FAINT && most(map) < 0.05, `${hollowDepth(map)} ${most(map)}`);
  assert.ok(hollowDepth(findHollow(picture(valley(0.15)))) > FAINT);
});

test('the light ends softly: nothing at the rim, no jumps between neighbours', () => {
  const map = findHollow(picture(valley(0.25)));
  for (let c = 0; c < C; c++) assert.ok(map[c] === 0 && map[(R - 1) * C + c] === 0);
  for (let r = 0; r < R; r++) assert.ok(Math.abs(map[r * C]) < 1e-6 && Math.abs(map[r * C + C - 1]) < 1e-6);
  for (let r = 0; r < R; r++) for (let c = 1; c < C; c++) assert.ok(Math.abs(map[r * C + c] - map[r * C + c - 1]) < 0.075, `${r} ${c}`);
});

test('the places lie below the edge of the lid, on the skin, the same on both sides', () => {
  const nets = hollowNet(marks);
  nets.forEach((net, i) => {
    const side = i ? 1 : -1;
    for (let r = 1; r < R; r++) for (let c = 0; c < C; c++) assert.ok(net[(r * C + c) * 3 + 1] < net[((r - 1) * C + c) * 3 + 1], 'down');
    for (let c = 1; c < C; c++) assert.ok(side * (net[c * 3] - net[(c - 1) * 3]) > 0, 'outwards');
    assert.ok(net.every(Number.isFinite));
    const pupil = Math.round((C - 1) * 0.54), lash = marks[(i ? 374 : 145) * 3 + 1];
    assert.ok(lash - net[pupil * 3 + 1] > 0.15 && lash - net[pupil * 3 + 1] < 0.4);
  });
  for (let k = 0; k < nets[0].length; k += 3) assert.ok(Math.hypot(nets[0][k] + nets[1][k], nets[0][k + 1] - nets[1][k + 1], nets[0][k + 2] - nets[1][k + 2]) < 0.12, `${k}`);
});

test('both sides show from the front, the far one goes when the head turns', () => {
  assert.ok(turned(0).every((v) => v > 0.99));
  const far = [20, 35, 50, 65].map((d) => Math.min(...turned(d)));
  assert.ok(far[0] > 0.8 && far[2] < 0.6 && far[3] < 0.05, far.map((v) => v.toFixed(2)).join(' '));
  assert.ok(Math.max(...turned(50)) > 0.95);
});

test('all of it is clear from the front; when the head turns the far side goes behind the nose and the edge of the face, the near one stays', () => {
  const nets = hollowNet(marks), clear = (deg) => hollowClear(nets, marks, ...axes(deg)).map(hollowDepth);
  assert.ok(clear(0).every((v) => v > 0.97), `${clear(0)}`);
  for (const deg of [-35, 35]) {
    const [a, b] = clear(deg), near = Math.max(a, b), far = Math.min(a, b);
    assert.ok(near > 0.9 && far < 0.75, `${deg}: ${near} ${far}`);
    const map = hollowClear(nets, marks, ...axes(deg))[a < b ? 0 : 1];
    assert.ok(Math.max(...column(map, 0)) < 0.05, 'beside the nose'); // first column: next to the nose
  }
  assert.ok(Math.min(...clear(60)) < 0.1);
});

test('the colour of the shade is the own one: grey shade gets grey light, red shade more blue than red', () => {
  const tint = (r, g, b) => { const px = picture(() => 1), v = valley(0.2); for (let i = 0; i < W * N; i++) { const k = 1 - v(0, (Math.floor(i / W) + 0.5) / N); [r, g, b].forEach((q, j) => { px[i * 4 + j] *= 1 - q * k; }); } return find(px).tint; };
  const grey = tint(1, 1, 1), red = tint(0.6, 1.1, 1.4);
  assert.ok(Math.max(...grey) - Math.min(...grey) < 0.2, `${grey}`);
  assert.ok(Math.abs(0.42 * grey[0] + 0.33 * grey[1] + 0.25 * grey[2] - 1) < 0.03, 'colour only');
  assert.ok(red[0] < 0.75 && red[2] > 1.25, `${red}`);
});

test('a line over the valley: never below it, never bent upwards, touching at both ends', () => {
  const v = [3, 1, 2, 5, 4, 4.5, 2], q = cover(v);
  v.forEach((y, i) => assert.ok(q[i] >= y - 1e-6));
  for (let i = 1; i < v.length - 1; i++) assert.ok(q[i - 1] + q[i + 1] <= 2 * q[i] + 1e-6);
  assert.ok(q[0] === 3 && q.at(-1) === 2);
});

test('the triangles cover the places of one side and no others', () => {
  const t = netTriangles(C * R);
  assert.equal(t.length, (C - 1) * (R - 1) * 6);
  assert.ok(Math.min(...t) === C * R && Math.max(...t) === 2 * C * R - 1);
});

// Run:  node --test tools/lab/lip_lens/cheek.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { CHEEKS, NOSE_ROWS, RELIEF, archGrowth, besideNose, cheekShares, cheekSites, cheekWidth, cheekWish, noseOutline, reliefLight } from '../../../pwa/lips/cheek.js';
import { pictureShare } from '../../../pwa/lips/sites.js';
import { measure } from './cheek_check.mjs';
import { canonicalSkin, pictureArea } from './skin.mjs';

const face = canonicalSkin('cheeks'), forms = Object.keys(CHEEKS), usual = 1.25, at = (form, v, have = usual) => measure(face, cheekWish(form, v, have));
const mark = (i) => face.marks.slice(i * 3, i * 3 + 3);

test('the middle of the slider is one full treatment as scanners measured it (2.8 to 3.3 cc a side)', () => {
  const m = at('natural', 0.6);
  assert.ok(m.cc > 2.6 && m.cc < 3.6, `cc ${m.cc}`);
  for (const f of forms) assert.ok(at(f, 0.6).cc > 2.2 && at(f, 0.6).cc < 4, `${f} ${at(f, 0.6).cc}`);
});

test('nothing at zero, and more with every step of the slider', () => {
  for (const f of forms) {
    assert.ok(Math.abs(at(f, 0).cc) < 0.01);
    for (let v = 0.2; v <= 1; v += 0.2) assert.ok(at(f, v).cc > at(f, v - 0.2).cc, `${f} ${v}`);
  }
});

test('lower lid, nose, mouth, ear and jaw stay where they are, even at the end of the slider', () => {
  for (const f of forms) { const m = at(f, 1); for (const [k, most] of [['lid', 0.7], ['wing', 0.4], ['nose', 0.05], ['mouth', 0.1], ['ear', 0.1], ['jaw', 0.1]]) assert.ok(m[k] < most, `${f} ${k} ${m[k]}`); }
});

test('no edge and no horn: the new slope stays gentle', () => { for (const f of forms) { assert.ok(at(f, 0.6).steep < 0.25, f); assert.ok(at(f, 1).steep < 0.42, `${f} ${at(f, 1).steep}`); } });

test('the forms differ: natural is fullest towards the nose, high and angular stand out further to the side, angular the furthest', () => {
  const [n, h, a] = ['natural', 'high', 'angular'].map((f) => at(f, 0.6));
  assert.ok(h.x > n.x + 0.8 && a.x > h.x + 0.5 && h.peak > n.peak * 1.2, `${n.x} ${h.x} ${a.x}`);
});

test('a face narrow at the cheekbones gains more there than a wide one, and none shrinks', () => {
  for (const f of forms) {
    const c = CHEEKS[f], [narrow, middle, wide] = [1.18, 1.25, 1.33].map((w) => archGrowth(w, c));
    assert.ok(narrow > middle && middle > wide && wide >= c.least && narrow <= c.most, `${f}: ${narrow} ${middle} ${wide}`);
  }
});

test('the width of the face does not change with its size or with speech', () => {
  const have = cheekWidth(face.marks), open = face.marks.slice();
  for (const i of [14, 17, 18, 152, 199, 200]) open[i * 3 + 1] -= 1.5;
  assert.ok(Math.abs(cheekWidth(face.marks.map((v) => v * 1.1)) - have) < 1e-9 && cheekWidth(open) === have && have > 1.1 && have < 1.4);
});

/** The canonical face as a camera sees it, turned by `deg`; 40 pixels to the cm, y down. */
function seen(deg) {
  const [s, c] = [Math.sin(deg * Math.PI / 180), Math.cos(deg * Math.PI / 180)], m = [], look = ([x, y, z]) => [500 + 40 * (x * c + z * s), 500 - 40 * y];
  for (let i = 0; i < 468; i++) { const [x, y, z] = mark(i); m.push(...look([x, y, z]), -40 * (z * c - x * s)); }
  return { look, nose: noseOutline(m, [c, 0, s], 40), m };
}

test('the nose never moves with the cheek behind it; a cheek that is free gets everything', () => {
  for (const deg of [0, 20, 40, -40]) {
    const { nose, m } = seen(deg);
    for (const side of [-1, 1]) for (const i of [168, 6, 197, 195, 5, 4, 1, 3, 248, 51, 281, 45, 275, 131, 360]) assert.equal(besideNose(nose, side, m[i * 3], m[i * 3 + 1]), 0, `${deg} ${side} ${i}`);
  }
  const { nose, look } = seen(0);
  for (const { at: p, side } of cheekSites(face.marks, cheekWish('high', 1, usual))) if (Math.abs(p[0]) > 3.4) assert.equal(besideNose(nose, side, ...look(p)), 1);
});

/** What the outline of the cheek that is turned away gains (cm) at each height, on a head turned by `deg`; below 0 the other way. */
function outline(deg, form, volume, limited = true) {
  const { nose, look } = seen(deg), [s, c] = [Math.sin(deg * Math.PI / 180), Math.cos(deg * Math.PI / 180)], head = { x: [c, 0, s], y: [0, -1, 0], z: [s, 0, -c], scale: 40 };
  const sites = cheekSites(face.marks, cheekWish(form, volume, usual)).map((p) => ({ ...p, mid: look(p.at), move: [40 * (p.give[0] * c + p.give[2] * s), -40 * p.give[1]] }));
  if (limited) nose.share = cheekShares(nose, sites, head);
  const k = deg < 0 ? 0 : 1, part = (v) => v.slice(k * NOSE_ROWS, (k + 1) * NOSE_ROWS);
  const gain = part(nose.rim).map((g) => sites.filter((p) => p.side === (k ? 1 : -1)).reduce((q, p) => q + besideNose(nose, p.side, ...g) * pictureShare(p, ...g, head) * (p.move[0] * nose.out[k][0] + p.move[1] * nose.out[k][1]) / 40, 0));
  return { gain, share: part(nose.share || nose.seen.map(() => 1)), room: part(nose.seen), row: nose.row };
}
const away = outline(40, 'high', 1).room[4] < outline(-40, 'high', 1).room[4] ? 1 : -1; // the direction in which the right one of the two hides

test('a cheek seen from the front has all of its form', () => {
  for (const f of forms) for (const d of [0, 12]) assert.ok(Math.min(...outline(d * away, f, 0.6).share) > 0.99 && Math.min(...outline(d * away, f, 1).share) > 0.93, `${f} ${d}`);
});

test('the far cheek never comes out further than the strip that is seen can bear', () => {
  for (const f of forms) for (const v of [0.6, 1]) for (let d = 0; d <= 70; d += 5) {
    const { gain, room } = outline(d * away, f, v);
    gain.forEach((g, r) => assert.ok(g <= 0.3 * Math.max(0, room[r]) + 1e-6, `${f} ${v} ${d} deg, height ${r}: ${g} of ${room[r]}`));
  }
});

test('the far cheek goes behind the nose little by little: no jump from one degree to the next, nothing left in the end', () => {
  for (const f of forms) for (const v of [0.6, 1]) {
    let last = outline(20 * away, f, v).gain;
    for (let d = 21; d <= 65; d++) {
      const { gain } = outline(d * away, f, v);
      gain.forEach((g, r) => assert.ok(Math.abs(g - last[r]) < 0.075, `${f} ${v} ${d} deg, height ${r}: ${last[r]} -> ${g}`));
      last = gain;
    }
    assert.ok(Math.max(...last) < 0.01, `${f} ${last}`);
  }
});

// The version of Dec 24 made a knob on the owner's phone at 38 degrees: by this measure 0.28 to 0.33 cm per cm at medium and 0.36 to 0.51 at the end of the slider.
test('no knob above the tip of the nose: the outline of the far cheek bends gently from one height to the next', () => {
  for (const f of forms) for (const [v, most] of [[0.6, 0.27], [1, 0.35]]) for (let d = 36; d <= 65; d++) {
    const { gain, row } = outline(d * away, f, v), bend = Math.max(...gain.slice(1).map((g, r) => Math.abs(g - gain[r]) / row));
    assert.ok(bend < most, `${f} ${v} ${d} deg: ${bend}`);
  }
});

test('left and right are treated alike', () => {
  for (const d of [30, 40, 50]) outline(d, 'high', 1).gain.forEach((g, r) => assert.ok(Math.abs(g - outline(-d, 'high', 1).gain[r]) < 0.06, `${d} ${r}`));
});

test('the picture around the cheeks is never folded over, seen from the front, from the side and in between', () => {
  for (const f of forms) {
    const sites = cheekSites(face.marks, cheekWish(f, 1, 1.18)), mid = [0, 0, 3];
    for (const deg of [0, 30, 60, 90]) for (let a = -9; a <= 9; a += 0.4) for (let b = -5; b <= 4; b += 0.4) {
      const area = pictureArea(sites, mid, deg, a, b);
      assert.ok(area > 0.1, `${f} ${deg} deg at ${a},${b}: ${area}`);
    }
  }
});

test('the light on the cheeks keeps its side, never comes from below or behind the face, and never gets too strong', () => {
  for (const x of [-2, -0.4, 0, 0.3, 2]) for (const y of [-2, -0.5, 0, 0.8]) for (const z of [-3, -0.4, 0, 1]) {
    const [a, b, c, all] = reliefLight([x, y, z, 1]);
    assert.ok(Math.sign(a) === Math.sign(x) && b < 0 && c < 0 && all === 1 && Math.hypot(a, b, c) <= RELIEF.most + 1e-9, `${x} ${y} ${z}: ${a} ${b} ${c}`);
  }
  const [a, b] = reliefLight([0.3, -0.6, -0.4, 1]);
  assert.ok(Math.abs(a - 0.3) < 1e-9 && Math.abs(b + 0.6) < 1e-9); // a clear light is taken as it was measured
});

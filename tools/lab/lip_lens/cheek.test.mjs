// Run:  node --test tools/lab/lip_lens/cheek.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { CHEEKS, RELIEF, archGrowth, besideNose, cheekSeen, cheekSites, cheekWidth, cheekWish, noseOutline, reliefLight } from '../../../pwa/lips/cheek.js';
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

test('a cheek that goes behind the nose gets less and less, and nothing once it is hidden', () => {
  const wish = cheekWish('high', 1, usual), far = [0, 20, 30, 40, 50, 60, 70].map((d) => cheekSeen(seen(d).nose.seen[1], wish)), near = [0, 30, 60].map((d) => cheekSeen(seen(d).nose.seen[0], wish));
  const other = [0, 20, 30, 40, 50, 60, 70].map((d) => cheekSeen(seen(-d).nose.seen[0], wish)), hidden = far.at(-1) < 0.05 ? far : other;
  assert.equal(far[0], 1);
  hidden.reduce((a, b) => { assert.ok(b <= a + 1e-9, `${hidden}`); return b; });
  assert.ok(hidden.at(-1) < 0.05, `${far} / ${near}`);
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

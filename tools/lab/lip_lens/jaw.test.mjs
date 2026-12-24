// Run:  node --test tools/lab/lip_lens/jaw.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { cheekSites, cheekWish } from '../../../pwa/lips/cheek.js';
import { chinHeight, chinSites, chinWish } from '../../../pwa/lips/chin.js';
import { JAWS, JAW_EDGES, JAW_SITES, NECK, SHADE, angleGrowth, jawEdges, jawSeen, jawSites, jawWish, shadeAt } from '../../../pwa/lips/jaw.js';
import { measure } from './jaw_check.mjs';
import { canonicalSkin, pictureArea } from './skin.mjs';

const face = canonicalSkin(), forms = Object.keys(JAWS), usual = 0.8, at = (form, v, have = usual) => measure(face, jawWish(form, v, have));
const turned = (deg) => { const [s, c] = [Math.sin(deg * Math.PI / 180), Math.cos(deg * Math.PI / 180)]; return [[c, 0, s], [0, -1, 0], [s, 0, -c]]; }; // the head's axes in the picture's frame

test('the middle of the slider is one full treatment as it was measured (about 3 cc a side, a masculine one a little more)', () => {
  for (const f of ['natural', 'slim']) { const { cc } = at(f, 0.6); assert.ok(cc > 2.4 && cc < 3.4, `${f} ${cc}`); }
  const m = at('square', 0.6);
  assert.ok(m.cc > 3.2 && m.cc < 4.6 && m.wide > 1.7 && m.wide < 2.8, `${m.cc} cc, ${m.wide} mm wider a side`);
});

test('nothing at zero, and more with every step of the slider', () => {
  for (const f of forms) {
    assert.ok(Math.abs(at(f, 0).cc) < 0.01 && jawEdges(face.marks, jawWish(f, 0, usual)).every((e) => e.dark < 1e-9), f);
    for (let v = 0.2; v <= 1; v += 0.2) assert.ok(at(f, v).cc > at(f, v - 0.2).cc, `${f} ${v}`);
  }
});

test('lips, corners of the mouth, cheeks, ears, nose and the tip of the chin stay where they are, even at the end of the slider', () => {
  for (const f of forms) { const m = at(f, 1); for (const [k, most] of [['lip', 0.05], ['mouth', 0.1], ['cheek', 0.1], ['ear', 0.2], ['nose', 0.02], ['chin', 0.4]]) assert.ok(m[k] < most, `${f} ${k} ${m[k]}`); }
});

test('no edge and no horn: the new slope stays gentle', () => {
  for (const f of forms) { assert.ok(at(f, 0.6).steep < 0.25, `${f} ${at(f, 0.6).steep}`); assert.ok(at(f, 1).steep < 0.42, `${f} ${at(f, 1).steep}`); }
});

test('the forms differ: square makes the jaw wide at its angle, slim leaves it narrow and fills the line before the jowl', () => {
  const [n, s, q] = ['natural', 'slim', 'square'].map((f) => at(f, 0.6));
  assert.ok(q.wide > 2.5 * n.wide && s.wide <= n.wide && s.front > n.front && n.front > q.front, `${n.wide} ${s.wide} ${q.wide}`);
});

test('a narrow jaw gains more at the angle than a wide one, and none shrinks', () => {
  for (const f of forms) {
    const c = JAWS[f], [narrow, middle, wide] = [0.76, 0.8, 0.85].map((w) => angleGrowth(w, c));
    assert.ok(narrow > middle && middle > wide && wide >= c.least && narrow <= c.most, `${f}: ${narrow} ${middle} ${wide}`);
  }
});

test('both sides get the same, and the numbers of places are those the shaders are built for', () => {
  const sites = jawSites(face.marks, jawWish('square', 1, usual)), edges = jawEdges(face.marks, jawWish('square', 1, usual)), half = JAW_SITES / 2;
  assert.ok(sites.length === JAW_SITES && edges.length === JAW_EDGES);
  for (let k = 0; k < half; k++) { assert.ok(Math.abs(sites[k].give[0] + sites[k + half].give[0]) < 1e-9 && Math.abs(sites[k].at[0] + sites[k + half].at[0]) < 0.05, `${k}`); assert.ok(sites[k].at[0] < 0 && sites[k].give[0] < 0); }
});

test('the angle that goes behind the turned face lets go little by little, the near one stays', () => {
  const [left, right] = [0, 4].map((k) => jawSites(face.marks, jawWish('square', 1, usual))[k].way), seen = (way, deg) => jawSeen(way, ...turned(deg));
  const degs = [0, 15, 30, 45, 60, 75], a = degs.map((d) => seen(left, d)), b = degs.map((d) => seen(right, d)), [far, near] = a.at(-1) < b.at(-1) ? [a, b] : [b, a];
  assert.ok(far[0] === 1 && near.every((v) => v === 1), `${far} / ${near}`);
  far.reduce((p, q) => { assert.ok(q <= p + 1e-9, `${far}`); return q; });
  assert.ok(far.at(-1) < 0.02, `${far}`);
});

test('the shade lies below the edge: a line of even strength, soft at its start and gone before the collar', () => {
  const s = [-0.6, -0.4, -0.1, 0.35, 1, 2, 3.5].map((d) => shadeAt(d, 0));
  assert.ok(s[0] === 0 && s[1] === 0 && s[2] < 0.6 && s[3] > 0.85 && s[4] < s[3] && s[5] < 0.1 && s[6] < 0.001, `${s}`);
  assert.ok(shadeAt(0.35, 2 * SHADE.long) < 0.02 && NECK.in < NECK.out);
  for (const f of forms) for (const v of [0.6, 1]) {
    const dark = jawEdges(face.marks, jawWish(f, v, usual)).map((e) => e.dark);
    assert.ok(Math.max(...dark) < 0.3 && Math.max(...dark) < 2.5 * Math.min(...dark), `${f} ${v}: ${dark}`);
  }
});

test('the picture around the jaw is never folded over, seen from the front, from the side and in between', () => {
  for (const f of forms) {
    const sites = jawSites(face.marks, jawWish(f, 1, 0.74)), mid = [0, -6, 1];
    for (const deg of [0, 30, 60, 90]) for (let a = -9; a <= 9; a += 0.4) for (let b = -6; b <= 6; b += 0.4) {
      const area = pictureArea(sites, mid, deg, a, b);
      assert.ok(area > 0.1, `${f} ${deg} deg at ${a},${b}: ${area}`);
    }
  }
});

test('chin, cheeks and jaw together never fold the picture over either, all at the end of their sliders', () => {
  const height = chinHeight(face.marks);
  for (const [chin, cheek, jaw] of [['natural', 'natural', 'natural'], ['slim', 'high', 'slim'], ['square', 'angular', 'square']]) {
    const sites = [...chinSites(face.marks, chinWish(chin, 1, height)), ...cheekSites(face.marks, cheekWish(cheek, 1, 1.25)), ...jawSites(face.marks, jawWish(jaw, 1, usual))];
    for (const deg of [0, 30, 60, 90]) for (let a = -9; a <= 9; a += 0.4) for (let b = -8; b <= 9; b += 0.4) {
      const area = pictureArea(sites, [0, -5, 1], deg, a, b);
      assert.ok(area > 0.05, `${jaw} ${deg} deg at ${a},${b}: ${area}`);
    }
  }
});

// Run:  node --test tools/lab/lip_lens/slim.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { cheekSites, cheekWish } from '../../../pwa/lips/cheek.js';
import { chinHeight, chinSites, chinWish } from '../../../pwa/lips/chin.js';
import { JAWS, jawSeen, jawSites, jawWish } from '../../../pwa/lips/jaw.js';
import { sitesShift } from '../../../pwa/lips/sites.js';
import { SLIM, SLIM_SITES, slimSites, slimWish } from '../../../pwa/lips/slim.js';
import { canonicalSkin, pictureArea } from './skin.mjs';
import { measure } from './slim_check.mjs';

const face = canonicalSkin(), BROAD = 0.83, at = (v, have = BROAD) => measure(face, slimWish(v, have));
const turned = (deg) => { const [s, c] = [Math.sin(deg * Math.PI / 180), Math.cos(deg * Math.PI / 180)]; return [[c, 0, s], [0, -1, 0], [s, 0, -c]]; }; // the head's axes in the picture's frame

test('the middle of the slider is one treatment as it was measured on broad jaws: 2.6 mm narrower and 3.1 to 4.2 cc less a side', () => {
  const m = at(0.6);
  assert.ok(m.narrow > 2.2 && m.narrow < 3, `${m.narrow} mm`);
  assert.ok(m.cc > 3.1 && m.cc < 4.2, `${m.cc} cc`);
  assert.ok(m.deep < 3.7, `${m.deep} mm`);
});

test('nothing at zero, and more with every step of the slider', () => {
  assert.ok(Math.abs(at(0).cc) < 0.01);
  for (let v = 0.2; v <= 1; v += 0.2) assert.ok(at(v).cc > at(v - 0.2).cc, `${v}`);
});

test('a narrow jaw loses less than a broad one, but never nothing', () => {
  const [narrow, middle, broad] = [0.75, 0.8, 0.86].map((w) => slimWish(0.6, w).less);
  assert.ok(narrow < middle && middle < broad && narrow >= SLIM.least && broad <= SLIM.most, `${narrow} ${middle} ${broad}`);
});

test('lips, corners of the mouth, cheeks, cheekbones, ears, nose and chin stay where they are, even at the end of the slider', () => {
  const m = at(1);
  for (const [k, most] of [['lip', 0.05], ['mouth', 0.1], ['cheek', 0.1], ['bone', 0.3], ['ear', 0.3], ['chin', 0.1], ['nose', 0.02]]) assert.ok(m[k] < most, `${k} ${m[k]}`);
});

test('the slope stays gentle', () => { assert.ok(at(0.6).steep < 0.25, `${at(0.6).steep}`); assert.ok(at(1).steep < 0.42, `${at(1).steep}`); });

/** The outline from the ear to the chin as seen from the front: how far it lies inside its own hull (a waist) and outside the straight line (the corner of the jaw), mm at most. */
function outline(sites) {
  const go = [356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152].map((i) => { const p = face.marks.slice(i * 3, i * 3 + 3), d = sitesShift(p, sites); return [p[0] + d[0], p[1] + d[1]]; });
  const pts = go.flatMap((p, i) => (i ? [0.25, 0.5, 0.75, 1].map((t) => p.map((v, q) => go[i - 1][q] + (v - go[i - 1][q]) * t)) : [p]));
  let waist = 0, corner = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 2; j < pts.length; j++) for (let k = i + 1; k < j; k++) {
    const [a, b, p] = [pts[i], pts[j], pts[k]], out = 10 * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
    waist = Math.max(waist, -out); corner = Math.max(corner, out);
  }
  return { waist, corner };
}
test('the face gets an oval, not a waist: the corner of the jaw goes in as well', () => {
  const [none, middle, end] = [0, 0.6, 1].map((v) => outline(slimSites(face.marks, slimWish(v, BROAD))));
  assert.ok(middle.waist < 0.5 && end.waist < 1.1, `waist ${middle.waist} ${end.waist}`);
  assert.ok(none.corner - middle.corner > 1.5 && middle.corner - end.corner > 0.8, `corner ${none.corner} ${middle.corner} ${end.corner}`);
});

test('both sides lose the same, towards the middle, and the number of places is what the shaders are built for', () => {
  const s = slimSites(face.marks, slimWish(1, BROAD));
  assert.ok(s.length === SLIM_SITES && s[0].at[0] < 0 && s[0].give[0] > 0 && s[1].give[0] < 0);
  assert.ok(Math.abs(s[0].give[0] + s[1].give[0]) < 1e-9 && Math.abs(s[0].at[0] + s[1].at[0]) < 0.05);
});

test('the side that goes behind the turned face lets go little by little, the near one stays', () => {
  const seen = slimSites(face.marks, slimWish(1, BROAD)).map((s) => [0, 15, 30, 45, 60, 75].map((d) => jawSeen(s.way, ...turned(d)))), [far, near] = seen[0].at(-1) < seen[1].at(-1) ? seen : [seen[1], seen[0]];
  assert.ok(far[0] === 1 && far.at(-1) < 0.02 && near.every((v) => v === 1), `${far} / ${near}`);
  far.reduce((p, q) => { assert.ok(q <= p + 1e-9, `${far}`); return q; });
});

test('the picture is never folded over, alone or with chin, cheeks and jawline, all at the end of their sliders', () => {
  const height = chinHeight(face.marks), slim = slimSites(face.marks, slimWish(1, 0.9)), others = (f, chin, cheek) => [...chinSites(face.marks, chinWish(chin, 1, height)), ...cheekSites(face.marks, cheekWish(cheek, 1, 1.25)), ...jawSites(face.marks, jawWish(f, 1, 0.8))];
  for (const sites of [slim, ...Object.keys(JAWS).map((f, i) => [...slim, ...others(f, ['natural', 'slim', 'square'][i], ['natural', 'high', 'angular'][i])])]) {
    for (const deg of [0, 30, 60, 90]) for (let a = -9; a <= 9; a += 0.4) for (let b = -8; b <= 9; b += 0.4) {
      const area = pictureArea(sites, [0, -5, 1], deg, a, b);
      assert.ok(area > 0.05, `${sites.length} places, ${deg} deg at ${a},${b}: ${area}`);
    }
  }
});

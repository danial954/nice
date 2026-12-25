// Run:  node --test tools/lab/lip_lens/buccal.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { BUCCAL_SITES, buccalSeen, buccalSites, buccalWish } from '../../../pwa/lips/buccal.js';
import { cheekSites, cheekWish } from '../../../pwa/lips/cheek.js';
import { sitesShift } from '../../../pwa/lips/sites.js';
import { slimSites, slimWish } from '../../../pwa/lips/slim.js';
import { canonicalSkin, pictureArea } from './skin.mjs';
import { measure } from './buccal_check.mjs';

const face = canonicalSkin(), BROAD = 0.83, at = (v) => measure(face, buccalWish(v)), places = (v) => buccalSites(face.marks, buccalWish(v));
const turned = (deg) => { const [s, c] = [Math.sin(deg * Math.PI / 180), Math.cos(deg * Math.PI / 180)]; return [[c, 0, s], [0, -1, 0], [s, 0, -c]]; }; // the head's axes in the picture's frame

test('the middle of the slider is one treatment as it was measured: 3.1 to 4.6 cc less a side', () => {
  const m = at(0.6);
  assert.ok(m.cc > 3.1 && m.cc < 4.6, `${m.cc} cc`);
  assert.ok(m.deep < 3.6, `${m.deep} mm`);
  assert.ok(m.jaw > 0.2 && m.jaw < 1.7 && m.cheek > 0 && m.cheek < 1.1, `narrower, but never more than on the photographs: ${m.jaw} ${m.cheek} mm`);
});

test('nothing at zero, and more with every step of the slider', () => {
  assert.ok(Math.abs(at(0).cc) < 1e-9);
  for (let v = 0.1; v <= 1.001; v += 0.1) assert.ok(at(v).cc > at(v - 0.1).cc, `${v}`);
});

test('lips, corners of the mouth, cheekbones, front of the cheek, eyes, ears, nose and chin stay where they are, even at the end of the slider', () => {
  const m = at(1);
  for (const [k, most] of [['lip', 0.05], ['mouth', 0.3], ['bone', 0.2], ['front', 0.2], ['lid', 0.02], ['ear', 0.1], ['nose', 0.02], ['wing', 0.05], ['chin', 0.05]]) assert.ok(m[k] < most, `${k} ${m[k]}`);
});

test('the slope stays gentle', () => { assert.ok(at(0.6).steep < 0.2, `${at(0.6).steep}`); assert.ok(at(1).steep < 0.3, `${at(1).steep}`); });

/** The outline from the ear to the chin seen from the front: how far it lies inside its own hull (a waist), mm at most. */
function waist(sites) {
  const go = [356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152].map((i) => { const p = face.marks.slice(i * 3, i * 3 + 3), d = sitesShift(p, sites); return [p[0] + d[0], p[1] + d[1]]; });
  const pts = go.flatMap((p, i) => (i ? [0.25, 0.5, 0.75, 1].map((t) => p.map((v, q) => go[i - 1][q] + (v - go[i - 1][q]) * t)) : [p]));
  let most = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 2; j < pts.length; j++) for (let k = i + 1; k < j; k++) {
    const [a, b, p] = [pts[i], pts[j], pts[k]];
    most = Math.max(most, -10 * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return most;
}
test('the outline gets no waist beside the mouth, alone or with a slimmer jaw', () => {
  const none = waist([]), slim = (v) => slimSites(face.marks, slimWish(v, BROAD));
  assert.ok(waist(places(0.6)) - none < 0.3 && waist(places(1)) - none < 0.6, `${none} ${waist(places(0.6))} ${waist(places(1))}`);
  const both = (v) => [...buccalSites(face.marks, buccalWish(v, { slim: v })), ...slim(v)];
  for (const [v, most] of [[0.6, 0.4], [1, 0.5]]) assert.ok(waist(both(v)) - waist(slim(v)) < most, `${v} with the jaw: ${waist(slim(v))} ${waist(both(v))}`);
});

test('next to a slimmer jaw less is taken, next to overdone neighbours nothing is overdone, and it never falls while its slider rises', () => {
  const less = (v, o) => buccalWish(v, o).less;
  assert.ok(less(0.6, { slim: 0.6 }) < less(0.6) && less(0.6, { slim: 0.6 }) > 0.7 * less(0.6) && less(0.6, { cheek: 0.6 }) === less(0.6));
  assert.ok(Math.abs(less(1, { cheek: 1 }) - less(0.6)) < 1e-9 && less(1) > 1.5 * less(0.6));
  for (const o of [{}, { slim: 0.8 }, { cheek: 0.8 }, { slim: 1, cheek: 1 }]) for (let v = 0.1; v <= 1.001; v += 0.1) assert.ok(less(v, o) >= less(v - 0.1, o) - 1e-9, `${v}`);
});

test('both sides lose the same, towards the middle, and the number of places is what the shaders are built for', () => {
  const s = places(1);
  assert.ok(s.length === BUCCAL_SITES && s[0].side === -1 && s[1].side === 1 && s[0].at[0] < 0 && s[0].give[0] > 0 && s[1].give[0] < 0);
  assert.ok(Math.abs(s[0].give[0] + s[1].give[0]) < 1e-9 && Math.abs(s[0].at[0] + s[1].at[0]) < 0.05 && Math.abs(Math.hypot(...s[0].way) - 1) < 0.01);
});

test('the cheek that faces the camera shows all of it, the front some, and the far one lets go little by little: its fat lies behind the edge of the face', () => {
  const near = [0, 10, 20, 30, 40, 50].map((d) => Math.max(...places(1).map((s) => buccalSeen(s.way, ...turned(d)))));
  assert.ok(near[0] > 0.45 && near[0] < 0.75 && near.at(-1) > 0.95, `${near}`);
  near.reduce((p, q) => { assert.ok(q >= p - 1e-9, `${near}`); return q; });
  const far = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90].map((d) => { const f = turned(d); return Math.min(...places(1).map((s) => buccalSeen(s.way, ...f))); });
  assert.ok(far[3] < 0.05 && far.at(-1) === 0, `${far}`);
  far.reduce((p, q) => { assert.ok(q <= p + 1e-9 && p - q < 0.3, `${far}`); return q; });
});

test('the picture is never folded over, alone or with cheeks and jaw, all at the end of their sliders', () => {
  const more = [...cheekSites(face.marks, cheekWish('high', 1, 1.25)), ...slimSites(face.marks, slimWish(1, BROAD))];
  for (const sites of [places(1), [...places(1), ...more]]) for (const deg of [0, 30, 60, 90]) for (let a = -9; a <= 9; a += 0.4) for (let b = -8; b <= 9; b += 0.4) {
    const area = pictureArea(sites, [0, -5, 1], deg, a, b);
    assert.ok(area > 0.05, `${sites.length} places, ${deg} deg at ${a},${b}: ${area}`);
  }
});

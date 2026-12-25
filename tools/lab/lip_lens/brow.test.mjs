// Run:  node --test tools/lab/lip_lens/brow.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { BROWS, BROW_SITES, browForm, browLift, browSeen, browShares, browSites, browWish } from '../../../pwa/lips/brow.js';
import { pictureShare } from '../../../pwa/lips/sites.js';
import { canonicalSkin } from './skin.mjs';

const { marks } = canonicalSkin('chin'), own = browForm(marks), forms = Object.keys(BROWS);
/** A head turned to the side and tilted, as the lens sees it: y down, z away from the camera. */
const headAt = (yaw, pitch = 0) => {
  const [s, c, u, v] = [Math.sin(yaw * Math.PI / 180), Math.cos(yaw * Math.PI / 180), Math.sin(pitch * Math.PI / 180), Math.cos(pitch * Math.PI / 180)];
  return { x: [c, 0, s], y: [s * u, -v, -c * u], z: [s * v, u, -c * v], scale: 1 };
};
const inPicture = (p, { x, y, z }) => [0, 1].map((q) => p[0] * x[q] + p[1] * y[q] + p[2] * z[q]);
/** The places as engine.js hands them to the shaders. */
function placed(form, volume, head, f = marks, have = browForm(f)) {
  const sites = browSites(f, browWish(form, volume, have), have.open).map((s) => ({ ...s, mid: inPicture(s.at, head) })), shares = browShares(sites, head);
  return sites.map((s, i) => ({ ...s, move: inPicture(s.give.map((v) => v * shares[i] * browSeen(s.way, head.x, head.y, head.z)), head) }));
}
const shift = (sites, g, head) => sites.reduce((sum, s) => { const k = pictureShare(s, g[0], g[1], head); return [sum[0] + k * s.move[0], sum[1] + k * s.move[1]]; }, [0, 0]);
const mark = (i) => marks.slice(i * 3, i * 3 + 3), front = headAt(0);
const up = (form, volume, p, head = front) => -10 * shift(placed(form, volume, head), inPicture(p, head), head)[1]; // mm
/** Lift of the brow above the inner corner, the middle and the outer corner of the eye, mm. */
function lifts(form, volume) {
  const [a, b] = [mark(362), mark(263)], line = [285, 295, 282, 283, 276].map((l, k) => mark(l).map((v, q) => (v + mark([336, 296, 334, 293, 300][k])[q]) / 2));
  return [0, 0.5, 1].map((t) => { const x = a[0] + (b[0] - a[0]) * t, k = Math.max(1, line.findIndex((p) => p[0] >= x)), s = (x - line[k - 1][0]) / (line[k][0] - line[k - 1][0]); return up(form, volume, line[k - 1].map((v, q) => v + (line[k][q] - v) * s)); });
}

test('the middle of the slider is the lift as it was measured: 3.3, 3.9 and 4.4 mm after surgery, 1.0 and 4.8 mm under the tail alone', () => {
  const n = lifts('natural', 0.6), l = lifts('long', 0.6);
  [3.3, 3.9, 4.4].forEach((v, k) => assert.ok(Math.abs(n[k] - v) < 0.5, `natural ${n}`));
  assert.ok(Math.abs(l[1] - 1) < 1.2 && Math.abs(l[2] - 4.8) < 0.7 && Math.abs(l[0]) < 0.6, `long ${l}`);
});

test('nothing at zero, and more with every step of the slider', () => {
  for (const f of forms) {
    assert.equal(browLift(browWish(f, 0, own)), 0);
    for (let v = 0.1; v <= 1.001; v += 0.1) assert.ok(browLift(browWish(f, v, own)) > browLift(browWish(f, v - 0.1, own)), `${f} ${v}`);
  }
});

test('the forms differ: natural lifts all of it, long the tail, arched the top', () => {
  const [n, l, a] = ['natural', 'long', 'arched'].map((f) => browWish(f, 0.6, own));
  assert.ok(Math.min(n.at0, n.at1, n.at2, n.at3, n.at4) > 0.7 * browLift(n));
  assert.ok(l.at0 < 0.02 && l.at4 > l.at2 && l.at3 > 2.5 * l.at1);
  assert.ok(a.at2 > 1.4 * a.at3 && a.at2 > 1.4 * a.at1 && a.at2 > 4 * a.at0);
});

test('a brow that is nearer to the form gains less, and none sinks', () => {
  for (const f of forms) {
    const c = BROWS[f], gain = [-0.5, -0.2, 0, 0.3].map((d) => browLift(browWish(f, 0.6, { ...own, [c.of]: c.aim - 0.35 + d })));
    gain.reduce((p, q) => { assert.ok(q < p, `${f} ${gain}`); return q; });
    assert.ok(gain.at(-1) >= c.least * 0.99);
  }
});

test('the eye stays where it is, from the front and turned; only its outer corner gives way a little', () => {
  for (const f of forms) for (const yaw of [0, 20, 40, -40]) for (const i of [133, 157, 158, 159, 160, 161, 145, 362, 384, 385, 386, 387, 388, 374, 33, 263]) {
    const [end, medium] = [1, 0.6].map((v) => Math.abs(up(f, v, mark(i), headAt(yaw)))), outer = i === 33 || i === 263;
    assert.ok(end < (outer ? 1.2 : 0.9) && medium < (outer ? 0.6 : 0.4), `${f} ${yaw} landmark ${i}: ${medium} and ${end} mm`);
  }
});

test('the brow keeps its thickness: both edges move alike', () => {
  for (const f of forms) for (const yaw of [0, 25, -25]) [[285, 336], [295, 296], [282, 334], [283, 293], [276, 300]].forEach(([low, high], k) => {
    const [p, q] = [low, high].map(mark), x = (p[0] + q[0]) / 2, z = (p[2] + q[2]) / 2, [a, b] = [p, q].map((v) => up(f, 1, [x, v[1], z], headAt(yaw))); // right above each other
    assert.ok(Math.abs(a - b) < 1.6, `${f} ${yaw} place ${k}: ${a} and ${b} mm`);
  });
});

test('the lift is the same on a turned and on a tilted head', () => {
  for (const f of forms) {
    const have = up(f, 0.6, mark(282));
    for (const [yaw, pitch] of [[15, 0], [30, 0], [-30, 0], [0, 15], [0, -15], [25, 10]]) {
      const head = headAt(yaw, pitch), now = up(f, 0.6, mark(282), head) / Math.cos(pitch * Math.PI / 180);
      assert.ok(Math.abs(now - have) < 0.2 * have + 0.1, `${f} ${yaw}/${pitch}: ${now} against ${have}`);
    }
  }
});

test('a head that turns loses the lift of the far brow little by little, without a jump', () => {
  for (const f of forms) for (const i of [55, 52, 53, 46, 285, 282, 283, 276]) {
    let before = up(f, 1, mark(i), front);
    for (let yaw = 1; yaw <= 75; yaw++) { const now = up(f, 1, mark(i), headAt(yaw)); assert.ok(Math.abs(now - before) < 0.45, `${f} landmark ${i} at ${yaw} deg: ${before} -> ${now} mm`); before = now; }
  }
});

test('a blink and an open eye give the same: the lid is learnt at rest', () => {
  const shut = marks.slice();
  for (const i of [159, 386]) shut[i * 3 + 1] -= 0.8;
  const a = browSites(marks, browWish('natural', 1, own), own.open), b = browSites(shut, browWish('natural', 1, own), own.open);
  assert.deepEqual(a, b);
});

test('the picture around the brows is never folded over', () => {
  for (const f of forms) for (const yaw of [0, 25, 45, 60]) {
    const head = headAt(yaw), sites = placed(f, 1, head), e = 0.02, [mx, my] = inPicture(mark(168), head);
    let least = 9;
    for (let a = -8; a <= 8; a += 0.25) for (let b = -7; b <= 3; b += 0.25) {
      const o = [mx + a, my + b], s = shift(sites, o, head), sx = shift(sites, [o[0] + e, o[1]], head), sy = shift(sites, [o[0], o[1] + e], head);
      least = Math.min(least, (1 + (sx[0] - s[0]) / e) * (1 + (sy[1] - s[1]) / e) - (sx[1] - s[1]) * (sy[0] - s[0]) / e ** 2);
    }
    assert.ok(least > 0.35, `${f} ${yaw} deg: ${least}`);
  }
});

test('both sides get the same, and the number of places is the one the shaders are built for', () => {
  const s = browSites(marks, browWish('long', 1, own), own.open), half = BROW_SITES / 2;
  assert.equal(s.length, BROW_SITES);
  for (let k = 0; k < half; k++) assert.ok(Math.abs(s[k].at[0] + s[k + half].at[0]) < 0.05 && Math.abs(s[k].give[0] + s[k + half].give[0]) < 1e-9 && s[k].at[0] < 0);
});

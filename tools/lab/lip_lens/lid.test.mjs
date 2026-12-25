// Run:  node --test tools/lab/lip_lens/lid.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { COLS, H, LIDS, STRIP, STRIP_T, T, atRest, findCrease, lidFrom, lidOpen, lidPlan, lidSeen, lidShape, lidWish } from '../../../pwa/lips/lid.js';
import { canonicalSkin } from './skin.mjs';

const { marks } = canonicalSkin('chin'), forms = Object.keys(LIDS), [left, right] = lidShape(marks, T), room = right.room;
const flat = (v) => Array.from({ length: COLS }, () => v), lid = (crease, seen = 1) => ({ lash: flat(0.15), crease: flat(crease), seen: flat(seen) });
const lift = (form, volume, known, down = 0, on = 1) => lidPlan(known, lidWish(form, volume), room, down, on).map((p) => 10 * p.up), most = (v) => Math.max(...v); // mm
/** A flat picture of a lid: skin, dark lashes at the edge, and a crease at `line(t)` cm unless the fold hangs down to the lashes. */
function picture(line, { lashes = 0.14, deep = 0.17, noise = 0, seed = 1 } = {}) {
  const [w, h] = STRIP, px = new Uint8Array(w * h * 4);
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const y = H[r], dark = 1.5 / (1 + Math.exp((y - lashes) / 0.025)), fold = line ? deep * Math.exp(-(((y - line(STRIP_T[c])) / 0.04) ** 2)) : 0, v = 165 * Math.exp(-dark - fold) + noise * random();
    px.set([v * 1.15, v, v * 0.85, 255], (r * w + c) * 4);
  }
  return px;
}
const wide = STRIP_T.map(() => 1.3), inner = T.map((t, i) => i).filter((i) => T[i] > 0.12 && T[i] < 0.92);

test('one treatment adds what was measured, 0.9 to 1.7 mm, and the end of the slider less than twice that', () => {
  for (const crease of [0.24, 0.35, 0.5]) {
    const n = most(lift('natural', 0.6, lid(crease))), e = most(lift('natural', 1, lid(crease)));
    assert.ok(n > 0.75 && n < 1.75, `${crease}: ${n}`);
    assert.ok(e > 1.4 * n && e < 1.95 * n, `${crease}: ${e}`);
  }
});

test('nothing at zero, and more with every step of the slider', () => {
  for (const f of forms) {
    assert.equal(most(lift(f, 0, lid(0.35))), 0);
    for (let v = 0.1; v <= 1.001; v += 0.1) assert.ok(most(lift(f, v, lid(0.35))) > most(lift(f, v - 0.1, lid(0.35))), `${f} ${v}`);
  }
});

test('the forms differ: open is the highest, long is highest at the outer corner', () => {
  const [n, o, l] = ['natural', 'open', 'long'].map((f) => lift(f, 0.6, lid(0.35))), top = (v) => T[v.indexOf(most(v))];
  assert.ok(most(o) > 1.3 * most(n), `${most(o)} ${most(n)}`);
  assert.ok(top(l) > top(n) + 0.15 && l[8] < 0.4 * n[8], `${top(l)} ${top(n)}`);
});

test('a lid that shows little gains more than one that shows much', () => {
  for (const f of forms) assert.ok(most(lift(f, 0.6, lid(0.25))) > 1.2 * most(lift(f, 0.6, lid(0.6))), f);
});

test('edge and lashes stay, nothing folds over, and the skin under the brow stays', () => {
  for (const f of forms) for (const v of [0.6, 1]) for (const crease of [0.24, 0.4, 0.6]) for (const p of lidPlan(lid(crease), lidWish(f, v), room, 0, 1)) {
    let last = -1;
    for (let h = 0; h <= 1.2; h += 0.01) {
      const from = lidFrom(h, p);
      if (h <= p.low || h >= p.rest) assert.equal(from, h);
      assert.ok(from >= last - 1e-9 && from <= h + 1e-9, `${f} ${v} ${crease} ${h}`);
      last = from;
    }
    assert.ok(p.rest > p.crease + p.up + 0.1);
  }
});

test('the crease never comes near the brow, however low that is', () => {
  for (const low of [0.7, 0.9, 1.4]) for (const p of lidPlan(lid(0.35), lidWish('open', 1), room.map(() => low), 0, 1)) assert.ok(p.crease + p.up <= Math.max(0.6 * low, p.crease) + 1e-9);
});

test('finds a crease in the picture to a third of a millimetre, also a noisy one, and is not misled by the lashes', () => {
  for (const line of [(t) => 0.4, (t) => 0.32 + 0.15 * t, (t) => 0.55 - 0.5 * t * (1 - t)]) for (const noise of [0, 14]) {
    const found = findCrease(picture(line, { noise }), wide), off = inner.map((i) => Math.abs(found.crease[i] - line(T[i])));
    assert.ok(most(off) < 0.045 && off.reduce((a, b) => a + b) / off.length < 0.025, `${line} ${noise}: ${most(off)}`);
    assert.ok(inner.every((i) => found.seen[i] > 0.8 && found.lash[i] < 0.24));
  }
});

test('a fold that hangs down to the lashes shows no crease; the new one starts right above them', () => {
  for (const noise of [0, 14]) for (const lashes of [0.1, 0.2]) {
    const found = findCrease(picture(null, { noise, lashes }), wide);
    assert.ok(inner.every((i) => found.seen[i] < 0.35 && found.crease[i] <= found.lash[i] + 0.12), `${noise} ${lashes}`);
  }
});

test('a black, a white and an even picture give numbers that can be drawn', () => {
  for (const v of [0, 128, 255]) {
    const found = findCrease(new Uint8Array(STRIP[0] * STRIP[1] * 4).fill(v), wide);
    for (const p of lidPlan(found, lidWish('open', 1), room, 0, 1)) assert.ok(Object.values(p).every(Number.isFinite) && p.crease > p.low && p.up >= 0);
  }
});

test('a blink: the crease stays with the lid, moves without a jump, and comes back to what it was', () => {
  const rest = lid(0.35);
  atRest(atRest(rest.crease, 0.3), -0.3).forEach((v, i) => assert.ok(Math.abs(v - rest.crease[i]) < 1e-9));
  let last = lidPlan(rest, lidWish('natural', 1), room, 0, 1);
  for (let down = 0.02; down < 0.8; down += 0.02) {
    const now = lidPlan(rest, lidWish('natural', 1), room, down, 1);
    now.forEach((p, i) => assert.ok(Math.abs(p.crease + p.up - last[i].crease - last[i].up) < 0.05, `${down}`));
    last = now;
  }
});

test('both sides alike on an even face, the lid follows its landmarks, and the way up leads to the brow', () => {
  left.base.forEach((p, i) => p.forEach((v, q) => assert.ok(Math.abs(v - (q ? 1 : -1) * right.base[i][q]) < 0.02, `${i} ${q}`)));
  const fine = lidShape(marks, Array.from({ length: 400 }, (_, i) => i / 399))[1].base;
  for (const i of [398, 384, 385, 386, 387, 388, 466]) assert.ok(Math.min(...fine.map((p) => Math.hypot(...p.map((v, q) => v - marks[i * 3 + q])))) < 0.01, `${i}`);
  assert.ok(room.every((v) => v > 0.8 && v < 2.5));
  const [a, b] = lidOpen(marks);
  assert.ok(Math.abs(a.gap - b.gap) < 0.02 && a.high > 0.2);
});

test('fades without a jump on a turning head: both lids show from the front, the far one is gone in profile', () => {
  const seen = (yaw) => { const [s, c] = [Math.sin(yaw * Math.PI / 180), Math.cos(yaw * Math.PI / 180)]; return lidSeen([c, 0, s], [0, -1, 0], [s, 0, -c]); };
  assert.ok(seen(0).every((v) => v > 0.99) && seen(35).every((v) => v > 0.95));
  assert.ok(Math.min(...seen(53)) < 0.01 && Math.max(...seen(60)) > 0.95);
  for (let yaw = 1; yaw <= 90; yaw++) seen(yaw).forEach((v, i) => assert.ok(Math.abs(v - seen(yaw - 1)[i]) < 0.1, `${yaw}`));
});

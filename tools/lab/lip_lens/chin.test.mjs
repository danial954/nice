// Run:  node --test tools/lab/lip_lens/chin.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { CHINS, chinHeight, chinShift, chinSites, chinWish } from '../../../pwa/lips/chin.js';
import { canonicalChin, measure } from './chin_check.mjs';

const face = canonicalChin(), have = chinHeight(face.marks), forms = Object.keys(CHINS), at = (form, v, h = have) => measure(face, chinWish(form, v, h));

test('the middle of the slider is one full treatment as scanners measured it (3.75 mm, 6.3 cc)', () => {
  const m = at('natural', 0.6);
  assert.ok(Math.abs(m.tip - 3.75) < 0.5, `tip ${m.tip}`);
  assert.ok(Math.abs(m.cc - 6.3) < 0.8, `cc ${m.cc}`);
});

test('nothing at zero, and more with every step of the slider', () => {
  for (const f of forms) {
    assert.ok(at(f, 0).cc < 0.01);
    for (let v = 0.1; v <= 1; v += 0.1) assert.ok(at(f, v).cc > at(f, v - 0.1).cc, `${f} ${v}`);
  }
});

test('the lower lip stays where it is, even at the end of the slider', () => { for (const f of forms) assert.ok(at(f, 1).lip < 0.6, `${f} ${at(f, 1).lip}`); });

test('a short chin grows longer than a long one, and none shrinks', () => {
  for (const f of forms) for (const v of [0.3, 0.6, 1]) {
    const [short, usual, long] = [4.4, 5, 5.8].map((h) => chinWish(f, v, h).long);
    assert.ok(short >= usual && usual >= long && short > long && long > 0, `${f} ${v}: ${short} ${usual} ${long}`);
  }
});

test('the forms differ: slim is the longest, square the widest', () => {
  const [n, l, q] = ['natural', 'slim', 'square'].map((f) => at(f, 0.6));
  assert.ok(l.down > n.down * 1.8 && l.down > q.down * 1.8 && q.area > n.area * 1.2 && n.area > l.area * 1.1);
});

test('an open mouth does not change the height of the chin', () => {
  const f = face.marks.slice();
  for (const i of [14, 17, 18, 152, 199, 200]) f[i * 3 + 1] -= 1.5;
  assert.ok(Math.abs(chinHeight(f) - have) < 1e-6);
});

test('the picture around the chin is never folded over: seen from the front, from the side and in between', () => {
  for (const f of forms) {
    const sites = chinSites(face.marks, chinWish(f, 1, 4.4)), e = 0.02;
    for (const deg of [0, 30, 60, 90]) {
      const [s, c] = [Math.sin(deg * Math.PI / 180), Math.cos(deg * Math.PI / 180)], to = (a, b, m) => [m[0] + a * c, m[1] + b, m[2] + a * s];
      for (const { at: mid } of [sites[0]]) for (let a = -5; a <= 5; a += 0.25) for (let b = -5; b <= 4; b += 0.25) {
        const move = (u, v) => { const d = chinShift(to(u, v, mid), sites); return [u + d[0] * c + d[2] * s, v + d[1]]; };
        const o = move(a, b), x = move(a + e, b), y = move(a, b + e), area = ((x[0] - o[0]) * (y[1] - o[1]) - (x[1] - o[1]) * (y[0] - o[0])) / e ** 2;
        assert.ok(area > 0.1, `${f} ${deg} deg at ${a},${b}: ${area}`);
      }
    }
  }
});

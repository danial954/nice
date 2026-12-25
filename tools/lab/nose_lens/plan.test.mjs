// node --test tools/lab/nose_lens/*.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { OUTPUT, SIZES, best, cuts, network, places, square, summary, work } from '../../../pwa/nose/plan.js';

test('the shapes of every step fit together', () => {
  for (const size of SIZES) {
    const { steps, shapes } = network(size);
    for (const s of steps) {
      const a = shapes[s.a], o = shapes[s.out];
      assert.equal(o.channels % 4, 0);
      assert.ok(Number.isInteger(o.side));
      if (s.op === 'pw') assert.equal(a.side, o.side);
      if (s.op === 'dw') assert.deepEqual([a.side, a.channels], [o.side * s.stride, o.channels]);
      if (s.op === 'up') assert.deepEqual([a.side * 2, a.channels], [o.side, o.channels]);
      if (s.b !== null) assert.deepEqual(shapes[s.b], o);
    }
    assert.deepEqual(shapes.at(-1), { side: size.side / 2, channels: OUTPUT });
  }
});

test('a texture is never written while its content is still needed', () => {
  for (const size of SIZES) {
    const plan = network(size), { at, slots } = places(plan), holds = [];
    holds[at[0]] = 0;
    for (const s of plan.steps) {
      for (const t of [s.a, s.b]) if (t !== null) { assert.equal(holds[at[t]], t); assert.notEqual(at[t], at[s.out]); }
      assert.deepEqual(slots[at[s.out]], plan.shapes[s.out]);
      holds[at[s.out]] = s.out;
    }
    assert.ok(slots.length < plan.shapes.length / 2);
  }
});

test('every size is clearly more work than the one before', () => {
  const all = SIZES.map((s) => work(network(s)));
  for (let i = 1; i < all.length; i++) assert.ok(all[i] > all[i - 1] * 1.5, all.join(' '));
});

test('the work is spread evenly over the pictures', () => {
  for (const size of SIZES) for (const n of [1, 2, 3]) {
    const plan = network(size), at = cuts(plan, n), all = work(plan);
    assert.equal(at.length, n + 1); assert.equal(at[0], 0); assert.equal(at[n], plan.steps.length);
    for (let i = 0; i < n; i++) assert.ok(Math.abs(work({ steps: plan.steps.slice(at[i], at[i + 1]), shapes: plan.shapes }) / all - 1 / n) < 0.08);
  }
});

test('the largest network that keeps up with the lens is taken, else the fastest', () => {
  const r = (...l) => best(l.map((fps, i) => ({ fps, i }))).i;
  assert.equal(r(23, 23, 21, 15, 20.8), 4);
  assert.equal(r(23, 22, 14, 6), 1);
  assert.equal(r(23, 12, 14, 6), 2);
});

test('the work of a tiny network, by hand', () => {
  const plan = { shapes: [{ side: 4, channels: 12 }, { side: 4, channels: 8 }, { side: 2, channels: 8 }], steps: [{ op: 'pw', a: 0, b: null, out: 1 }, { op: 'dw', a: 1, b: null, stride: 2, out: 2 }] };
  assert.equal(work(plan), 16 * 12 * 8 + 4 * 9 * 8);
});

test('the square follows place, size and tilt of the face', () => {
  const W = 720, H = 1280, face = (turn, k) => {
    const m = new Float32Array(478 * 3), put = (i, x, y) => { m[i * 3] = (360 + k * (x * Math.cos(turn) - y * Math.sin(turn))) / W; m[i * 3 + 1] = (640 + k * (x * Math.sin(turn) + y * Math.cos(turn))) / H; };
    put(10, 0, -200); put(152, 0, 200); put(168, 0, -60); put(2, 0, 60);
    return square(m, W, H);
  };
  const a = face(0, 1), b = face(0.4, 1.5);
  assert.ok(Math.hypot(a.middle[0] - 360, a.middle[1] - 640) < 0.01 && Math.abs(a.right[0] - 1) < 1e-5);
  assert.ok(Math.abs(b.half / a.half - 1.5) < 1e-4);
  assert.ok(Math.abs(Math.atan2(b.right[1], b.right[0]) - 0.4) < 1e-4);
});

test('pictures a second come from the time they really took', () => {
  const s = summary([20, 20, 20, 140], [50, 60, 70]);
  assert.equal(s.fps, 20); assert.equal(s.gap, 140); assert.equal(s.lag, 60);
  assert.equal(summary([], []).fps, 0);
});

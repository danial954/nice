// Run:  node --test tools/lab/lip_lens/temple.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BROW_SITES, browForm, browShares, browSeen, browSites, browWish } from '../../../pwa/lips/brow.js';
import { BUCCAL_SITES } from '../../../pwa/lips/buccal.js';
import { CHEEK_SITES, NOSE_ROWS, cheekSites, cheekWish } from '../../../pwa/lips/cheek.js';
import { CHIN_SITES } from '../../../pwa/lips/chin.js';
import { JAW_SITES, jawSeen } from '../../../pwa/lips/jaw.js';
import { pictureShare } from '../../../pwa/lips/sites.js';
import { SLIM_SITES } from '../../../pwa/lips/slim.js';
import { TEMPLE_SITES, templeSeen, templeSites, templeTilt, templeWish } from '../../../pwa/lips/temple.js';
import { canonicalSkin, dot, sub } from './skin.mjs';
import { measure } from './temple_check.mjs';

const face = canonicalSkin('temples'), { marks } = face, at = (v) => measure(face, templeWish(v)), mark = (i) => marks.slice(i * 3, i * 3 + 3);
/** A head turned to the side, as the lens sees it: y down, z away from the camera. */
const headAt = (yaw) => { const [s, c] = [Math.sin(yaw * Math.PI / 180), Math.cos(yaw * Math.PI / 180)]; return { x: [c, 0, s], y: [0, -1, 0], z: [s, 0, -c], scale: 1 }; };
const turn = (p, { x, y, z }) => [0, 1, 2].map((q) => p[0] * x[q] + p[1] * y[q] + p[2] * z[q]);
/** The places as engine.js hands them to the shaders. */
const placed = (volume, head) => templeSites(marks, templeWish(volume)).map((s) => ({ ...s, mid: turn(s.at, head), tilt: templeTilt(turn(s.way, head)), move: turn(s.give, head).map((v) => v * s.seen(s.way, head.x, head.y, head.z)) }));
const shift = (sites, g, head) => sites.reduce((sum, s) => { const k = pictureShare(s, g[0], g[1], head); return [sum[0] + k * s.move[0], sum[1] + k * s.move[1]]; }, [0, 0]);
const moved = (i, volume, yaw = 0) => { const head = headAt(yaw); return 10 * Math.hypot(...shift(placed(volume, head), turn(mark(i), head), head)); }; // mm

test('the middle of the slider is one treatment as it was measured: 0.86 to 1.1 cc more a side, about 3 mm at the deepest place', () => {
  const m = at(0.6);
  assert.ok(m.cc > 0.8 && m.cc < 1.15, `${m.cc} cc`);
  assert.ok(m.deep > 2.1 && m.deep < 3.1, `${m.deep} mm`);
});

test('nothing at zero, and more with every step of the slider', () => {
  assert.ok(Math.abs(at(0).cc) < 1e-9);
  for (let v = 0.1; v <= 1.001; v += 0.1) assert.ok(at(v).cc > at(v - 0.1).cc, `${v}`);
});

test('eyes, lids, the rest of the brow, cheekbones, ears, cheeks and nose stay where they are, on the skin and in the picture', () => {
  const m = at(1);
  for (const k of ['corner', 'lid', 'head', 'arch', 'bone', 'ear', 'cheek', 'nose']) assert.ok(m[k] < 0.1, `${k} ${m[k]}`);
  for (const yaw of [0, 15, 30, 45, 60, -15, -30, -45, -60]) for (const i of [33, 263, 133, 362, 159, 386, 55, 285, 105, 334, 4, 280, 50]) assert.ok(moved(i, 0.6, yaw) < 0.3 && moved(i, 1, yaw) < 0.8, `${yaw} landmark ${i}: ${moved(i, 0.6, yaw)} and ${moved(i, 1, yaw)} mm`);
});

test('it lies behind the tail of the brow and level with it, as the papers draw it', () => {
  for (const [s, tail] of [[templeSites(marks, templeWish(0.6))[0], [46, 70]], [templeSites(marks, templeWish(0.6))[1], [276, 300]]]) {
    const d = sub(s.at, mark(tail[0]).map((v, q) => (v + mark(tail[1])[q]) / 2));
    assert.ok(d[2] < -0.6 && d[2] > -1.8 && Math.abs(d[1]) < 1, `${d}`);
  }
});

test('the slope stays gentle', () => { assert.ok(at(0.6).steep < 0.35, `${at(0.6).steep}`); assert.ok(at(1).steep < 0.55, `${at(1).steep}`); });

test('from the front the face gets about a millimetre wider beside the eyes, as on photographs (1 to 3 mm a side)', () => {
  const head = headAt(0);
  for (const side of [-1, 1]) {
    const most = (v) => Math.max(...[...Array(60)].flatMap((_, k) => [2.5, 3, 3.5, 4].map((y) => 10 * side * shift(placed(v, head), [side * (4 + k * 0.06), -y], head)[0])));
    assert.ok(most(0.6) > 0.7 && most(0.6) < 2, `${most(0.6)}`); assert.ok(most(1) > 1.4 && most(1) < 3.5, `${most(1)}`);
  }
});

test('both sides get the same, outwards, and the number of places is what the shaders are built for', () => {
  const s = templeSites(marks, templeWish(1));
  assert.ok(s.length === TEMPLE_SITES && s[0].give[0] < 0 && s[1].give[0] > 0 && s[0].temple === -1 && s[1].temple === 1);
  assert.ok(Math.abs(s[0].give[0] + s[1].give[0]) < 1e-9 && Math.abs(s[0].at[0] + s[1].at[0]) < 0.05 && Math.abs(dot(s[0].way, s[0].way) - 1) < 0.01);
});

test('the side that goes behind the turned face lets go little by little, the near one comes out', () => {
  const seen = templeSites(marks, templeWish(1)).map((s) => [0, 5, 10, 15, 20, 30, 45, 60].map((d) => { const h = headAt(d); return templeSeen(s.way, h.x, h.y, h.z); })), [far, near] = seen[0].at(-1) < seen[1].at(-1) ? seen : [seen[1], seen[0]];
  assert.ok(far[3] < 0.05 && far.at(-1) === 0 && near.at(-1) === 1, `${far} / ${near}`);
  far.reduce((p, q) => { assert.ok(q <= p + 1e-9 && p - q < 0.25, `${far}`); return q; }); near.reduce((p, q) => { assert.ok(q >= p - 1e-9, `${near}`); return q; });
});

test('the skin leans away to the side it is on, never more than it may', () => {
  for (let d = -90; d <= 90; d += 5) for (const s of placed(1, headAt(d))) assert.ok(Math.hypot(...s.tilt) < 2.71 && s.tilt.every(Number.isFinite), `${d}: ${s.tilt}`);
  const [left, right] = placed(1, headAt(0)); // z grows away from the camera
  assert.ok(left.tilt[0] < -1 && right.tilt[0] > 1, `${left.tilt} ${right.tilt}`);
});

test('the picture is never folded over, alone or with cheeks and brows, all at the end of their sliders', () => {
  const have = browForm(marks);
  for (const yaw of [0, 10, 20, 30, 45, 60, 75]) {
    const head = headAt(yaw), brows = browSites(marks, browWish('arched', 1, have), have.open).map((s) => ({ ...s, mid: turn(s.at, head) })), shares = browShares(brows, head);
    const others = [...cheekSites(marks, cheekWish('high', 1, 1.25)).map((s) => ({ ...s, mid: turn(s.at, head), move: turn(s.give, head).map((v) => v * jawSeen(s.way || [Math.sign(s.at[0]), 0, 0.5], head.x, head.y, head.z)) })),
      ...brows.map((s, i) => ({ ...s, move: turn(s.give.map((v) => v * shares[i] * browSeen(s.way, head.x, head.y, head.z)), head) }))];
    for (const sites of [placed(1, head), [...placed(1, head), ...others]]) for (let x = -9; x <= 9; x += 0.15) for (let y = -8; y <= 2; y += 0.2) {
      const e = 0.01, o = shift(sites, [x, y], head), a = shift(sites, [x + e, y], head), b = shift(sites, [x, y + e], head);
      const area = ((1 + (a[0] - o[0]) / e) * (1 + (b[1] - o[1]) / e) - ((a[1] - o[1]) / e) * ((b[0] - o[0]) / e));
      assert.ok(area > 0.05, `${sites.length} places, ${yaw} deg at ${x.toFixed(2)},${y.toFixed(1)}: ${area}`);
    }
  }
});

test('the skin shader fits into the uniforms every phone must have (224 vectors)', () => {
  const code = readFileSync(new URL('../../../pwa/lips/engine.js', import.meta.url), 'utf8'), text = (name) => code.split(`const ${name} = \``)[1].split('`;')[0];
  const LIT = CHIN_SITES + CHEEK_SITES + JAW_SITES + SLIM_SITES + BUCCAL_SITES + TEMPLE_SITES, size = { LIT, SITES: LIT + BROW_SITES, NOSE_ROWS };
  let sum = 0;
  for (const [, type, names] of (text('SKIN_FS') + text('SITES_GLSL')).matchAll(/^uniform (?:highp )?(\w+) ([^;]+);/gm)) for (const name of names.split(',')) {
    const many = name.match(/\[(?:\$\{(\w+)\}|(\d+))\]/), n = many ? +(many[2] || size[many[1]]) : 1;
    assert.ok(n > 0, name); sum += n * (type === 'mat3' ? 3 : 1);
  }
  assert.ok(sum > 150 && sum <= 224, `${sum} vectors`);
});

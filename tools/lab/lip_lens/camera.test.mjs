// Run:  node --test tools/lab/lip_lens/camera.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { CAMERA, cameraDistance, focalLength, moved, roomShare, turnShare, upright } from '../../../pwa/lips/camera.js';
import { canonicalSkin } from './skin.mjs';

const W = 720, H = 1280, focal = 900, middle = [W / 2, H / 2];
const near = (a, b, by = 1e-9) => assert.ok(Math.abs(a - b) < by, `${a} ${b}`);
const minus = (a, b) => a.map((v, q) => v - b[q]), plus = (a, b, k = 1) => a.map((v, q) => v + k * b[q]), unit = (a) => a.map((v) => v / Math.hypot(...a));
const see = (p) => [0, 1].map((q) => p[q] / p[2] * focal + middle[q]); // a pinhole camera, the lens at the origin

/** A head at a place of the picture: where a point of it is (x, y cm across the line to the lens, up cm towards it), and the same seen with the camera moved back. */
function scene(face, distance, centre, { stop } = CAMERA.sides.held) {
  const way = unit([(face[0] - middle[0]) / focal, (face[1] - middle[1]) / focal, 1]), right = unit([way[2], 0, -way[0]]), down = [way[1] * right[2] - way[2] * right[1], way[2] * right[0] - way[0] * right[2], way[0] * right[1] - way[1] * right[0]];
  const from = Math.max(distance, CAMERA.strongest), back = unit([(centre[0] - middle[0]) / focal, (centre[1] - middle[1]) / focal, 1]);
  const point = (x, y, up) => plus(plus(plus([0, 0, 0], way, distance - up), right, x), down, y);
  const size = (CAMERA.seen - stop) / (from - stop);
  return { view: { focal, middle, face, centre, distance, stop }, point, skin: (p) => unit(p).map((v) => v * (from - stop)), far: (p) => plus(centre, minus(see(plus(p, back, CAMERA.seen - from)), centre), size), mm: (a, b) => Math.hypot(...minus(a, b)) * distance / focal * 10 };
}

// what a camera further away sees, but for the movement of the skin of the ball itself
const wanted = (s, p) => plus(see(p), minus(s.far(p), s.far(s.skin(p))));

test('against the skin of the ball a place comes out where a camera further away sees it, for either centre and a head anywhere in the picture', () => {
  for (const face of [middle, [300, 420], [460, 700]]) for (const centre of [face, middle]) for (const distance of [26, 32, 38, 45]) for (const sides of Object.values(CAMERA.sides)) {
    const s = scene(face, distance, centre, sides);
    for (const [x, y, up] of [[0.3, 0, 7], [1.8, 1, 5], [-3, -4, 3.5], [3, 5, 4], [5, 1, 2.8], [0, 7, 3.2]]) {
      const p = s.point(x, y, up), was = s.mm(see(p), wanted(s, p)), now = s.mm(moved(see(p), up, s.view), wanted(s, p));
      assert.ok(now < 1e-6 && was > now, `${face} ${centre} ${distance} ${[x, y, up]}: ${was.toFixed(2)} -> ${now.toFixed(2)} mm`);
    }
  }
});

test('what the ball does not reach rests, wherever the face is, and nothing moves for a face that is far away anyway', () => {
  for (const face of [middle, [360, 420], [360, 860], [250, 600]]) for (const centre of [face, middle]) for (const sides of Object.values(CAMERA.sides)) {
    const s = scene(face, 28, centre, sides), up = sides.stop - 0.1;
    for (const [x, y] of [[0, 0], [6.5, 0], [-6.5, 2], [0, 8], [0, -8]]) { const p = see(s.point(x, y, up)); assert.ok(s.mm(moved(p, up, s.view), p) < 1e-6); }
  }
  const f = scene([300, 420], CAMERA.seen, middle), p = see(f.point(3, 2, 6));
  assert.ok(f.mm(moved(p, 6, f.view), p) < 1e-6);
});

test('the nearer, the smaller, without a jump', () => {
  const s = scene(middle, 30, middle), across = (up) => moved([middle[0] + 60, middle[1]], up, s.view)[0] - middle[0];
  for (let up = CAMERA.sides.held.stop; up < 8; up += 0.1) { const step = across(up) - across(up + 0.1); assert.ok(step > 0 && step < 0.6, `${up} ${step}`); }
});

test('a face that comes closer than the limit is not changed any more than at the limit', () => {
  const nose = (distance) => { const s = scene(middle, distance, middle), p = see(s.point(1.5, 0, 7)); return (moved(p, 7, s.view)[0] - middle[0]) / (p[0] - middle[0]); };
  const limit = CAMERA.strongest;
  assert.ok(nose(45) > nose(38) && nose(38) > nose(32) && nose(32) > nose(limit));
  for (const d of [16, 20, limit - 1]) near(nose(d), nose(limit), 0.015);
  assert.ok(nose(16) > 0.8);
});

test('a step of a millimetre shrinks a small ball more than a big one: the sum of all steps is the same formula', () => {
  for (const distance of [CAMERA.strongest, 32, 45, 60]) {
    const back = CAMERA.seen - distance, up = 7, step = 0.1, s = scene(middle, distance, middle);
    let size = 1;
    for (let r = distance - up + step / 2; r < distance - s.view.stop; r += step) size *= 1 - step / r + step / (r + back);
    const p = [middle[0] + 1, middle[1]]; // beside the middle, where a pixel is as good as an angle
    near(moved(p, up, s.view)[0] - middle[0], size, 1e-3);
  }
});

test('the middle of the shrinking stays where it is', () => {
  for (const centre of [middle, [300, 420]]) { const s = scene([300, 420], 30, centre), to = moved(centre, 6, s.view); near(to[0], centre[0], 1e-6); near(to[1], centre[1], 1e-6); }
});

test('towards the middle of the picture a nose off the middle slides over the face, towards the middle of the face it does not', () => {
  const face = [300, 420], slide = (centre) => { const s = scene(face, 28, centre), p = see(s.point(0, 0, 7)); return s.mm(moved(p, 7, s.view), p); };
  assert.ok(slide(face) < 0.3 && slide(middle) > 5);
});

test('focal length and distance follow the size of picture and face', () => {
  near(focalLength(720, 1280), focalLength(1280, 720));
  near(focalLength(960, 960), focalLength(960, 1280)); // a square is a picture with its ends cut off
  near(cameraDistance(1280, 720, 20) - 1, 2 * (cameraDistance(720, 1280, 40) - 1));
  assert.equal(cameraDistance(720, 1280, 500), CAMERA.nearest);
});

test('the face is set upright: chin nearer, forehead further away, eyes as they were', () => {
  near(upright(4, CAMERA.level), 4);
  assert.ok(upright(1, -9) > 2 && upright(1, -9) < 2.4 && upright(4, 8) < 3.6);
});

test('on a turned head it fades out smoothly', () => {
  const [from, to] = CAMERA.turned;
  for (const s of [1, -1]) { assert.equal(turnShare(s * from), 1); assert.equal(turnShare(s * to), 0); near(turnShare(s * (from + to) / 2), 0.5); }
  for (let y = 0; y < 90; y++) assert.ok(turnShare(y) - turnShare(y + 1) >= 0 && turnShare(y) - turnShare(y + 1) < 0.07);
});

test('on its way out of the picture too, but not on a face that fills it', () => {
  const cm = 40;
  for (const face of [[300, 640], [250, 700], [480, 300]]) assert.equal(roomShare(face, W, H, cm), 1);
  for (const face of [[60, 640], [W - 100, 640], [360, H + 50], [-80, 300]]) assert.equal(roomShare(face, W, H, cm), 0);
  assert.equal(roomShare(middle, W, H, focal / 15), 1); // 15 cm in front of the lens
  for (let x = 0; x < 300; x++) assert.ok(roomShare([x + 1, 640], W, H, cm) - roomShare([x, 640], W, H, cm) < 0.02);
});

test('the map holds every depth of a face, turned as far as the correction goes', () => {
  const { marks } = canonicalSkin('cheeks');
  for (const deg of [0, 30, 55]) {
    const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
    for (let i = 0; i < 468; i++) {
      const [a, b, z] = marks.slice(i * 3, i * 3 + 3), up = upright(z * c - a * s, b), x = a * c + z * s;
      if (up > CAMERA.sides.free.stop) assert.ok(up < CAMERA.range / 2, `${deg} ${i} ${up}`);
      assert.ok(Math.max(Math.abs(x), Math.abs(b - CAMERA.eye[1])) < CAMERA.half, `${deg} ${i}`);
    }
  }
});

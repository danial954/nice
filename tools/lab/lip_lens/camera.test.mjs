// Run:  node --test tools/lab/lip_lens/camera.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { CAMERA, cameraDistance, shrink, skullAt } from '../../../pwa/lips/camera.js';
import { canonicalSkin } from './skin.mjs';

const front = [[1, 0, 0], [0, -1, 0], [0, 0, -1]]; // the head's axes in the picture (x right, y down, z away from the camera) when it looks at the camera
const turned = (deg) => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return [[c, 0, s], [0, -1, 0], [s, 0, -c]]; };
const near = (a, b, by = 1e-9) => assert.ok(Math.abs(a - b) < by, `${a} ${b}`);

test('a place moves to where a camera at the new distance sees it', () => {
  const see = (x, up, distance) => x / (distance - up) * distance; // pinhole camera, the middle of the head keeps its size
  for (const from of [22, 28, 45]) for (const up of [-8, -2.5, 0, 3, 7.5]) for (const x of [-7, 0.5, 4]) near(see(x, up, from) * shrink(up, from), see(x, up, CAMERA.seen));
});

test('the nose gets smaller, the ears bigger, the outline stays', () => {
  near(shrink(0, 28), 1);
  assert.ok(shrink(7.5, 28) < 0.82 && shrink(7.5, 28) > 0.75 && shrink(-6, 28) > 1.1);
  for (let up = -8; up < 8; up += 0.5) assert.ok(shrink(up + 0.5, 28) < shrink(up, 28));
});

test('less to do from further away, and nothing from where the face is shown anyway', () => {
  for (let d = 22; d < 95; d += 5) assert.ok(shrink(7, d + 5) > shrink(7, d));
  for (const d of [CAMERA.seen, 140]) for (const up of [-5, 0, 7]) near(shrink(up, d), 1);
});

test('the distance follows the size of the face, and never comes near the nose', () => {
  assert.ok(cameraDistance(960, 1280, 34.4) > 26 && cameraDistance(960, 1280, 34.4) < 31); // a photo that was taken from 25 to 28 cm
  near(cameraDistance(1280, 720, 20) - 1, 2 * (cameraDistance(720, 1280, 40) - 1));
  near(cameraDistance(960, 960, 34.4), cameraDistance(960, 1280, 34.4)); // a square is a picture with its ends cut off
  assert.equal(cameraDistance(720, 1280, 500), CAMERA.nearest);
});

test('the skull: deepest in the middle, 1 at its outline, smooth across it, and it turns with the head', () => {
  const [, , mz] = CAMERA.skull.mid, [rx] = CAMERA.skull.half, row = (x) => skullAt([x, -0.5], ...front);
  near(row(0).out, 0); near(row(rx).out, 1);
  assert.ok(row(0).up > row(3).up && row(3).up > row(rx).up && row(rx).up > mz - 0.01);
  for (let x = 0; x < 12; x += 0.1) assert.ok(Math.abs(row(x + 0.1).up - row(x).up) < 0.2, `step at ${x}`);
  near(row(4).up, row(-4).up);
  const side = turned(40); // the face looks to one side: there the head is no longer deepest in the middle of the picture
  assert.ok(Math.abs(skullAt([4, -0.5], ...side).up - skullAt([-4, -0.5], ...side).up) > 0.3);
});

test('the map holds every depth of a face off the skull, except what a turned head hides', () => {
  const { marks } = canonicalSkin('cheeks');
  for (const deg of [0, 25, 50]) {
    const [x, y, z] = turned(deg);
    for (let i = 0; i < 468; i++) {
      const p = marks.slice(i * 3, i * 3 + 3), at = (q) => p[0] * x[q] + p[1] * y[q] + p[2] * z[q];
      const off = -at(2) - skullAt([at(0), at(1)], x, y, z).up;
      assert.ok(off < CAMERA.range / 2 && (deg || off > -CAMERA.range / 2) && Math.max(Math.abs(at(0)), Math.abs(at(1))) < CAMERA.half, `${deg} ${i}`);
    }
  }
});

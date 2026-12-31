// What stands behind the new nose on a head turned far aside: the far cheek, or the room behind the head. No graphics here.
// The network has only learned cheeks there, and painted skin into the air between the new and the old outline (owner, Dec 30).
import { trust } from './plan.js';

export const ROWS = 32; // heights of the square at which the two outlines are kept
const NONE = -9; // no outline at this height
// the landmarks of the nose and its furrows, without the cheek beside
const NOSE = new Set([1, 2, 3, 4, 5, 6, 19, 20, 44, 45, 48, 49, 51, 59, 60, 64, 75, 79, 94, 97, 98, 99, 102, 114, 115, 122, 125, 128, 129, 131, 134, 141, 166, 168, 174, 188, 193, 195, 196, 197, 198, 209, 217, 218, 219, 220, 235, 236, 237, 238, 239, 240, 241, 242, 245,
  248, 250, 274, 275, 278, 279, 281, 289, 290, 294, 305, 309, 326, 327, 328, 331, 344, 351, 354, 357, 358, 360, 363, 370, 392, 399, 412, 417, 419, 420, 429, 437, 438, 439, 440, 455, 456, 457, 458, 459, 460, 461, 462, 465]);

/**
 * The outlines of the face without the nose and of the nose alone on the side the nose points to, for ROWS heights from the top of the square to its bottom.
 * spot: places of the landmarks in the picture, edges: pairs of them (the net of the tracker), aside: which way the face looks (+ right in the square).
 * Returns { far: 1 or -1, rims: face, nose, face, nose ... } in half sides of the square, counted towards the far side.
 */
export function outlines(spot, edges, { middle, half, right }, aside) {
  const far = aside < 0 ? -1 : 1, rims = new Float32Array(ROWS * 2).fill(NONE);
  const at = spot.map(([px, py]) => { const x = px - middle[0], y = py - middle[1]; return [(x * right[0] + y * right[1]) / half * far, (y * right[0] - x * right[1]) / half]; });
  for (let i = 0; i < edges.length; i += 2) {
    const nose = NOSE.has(edges[i]) || NOSE.has(edges[i + 1]) ? 1 : 0;
    let [a, b] = [at[edges[i]], at[edges[i + 1]]];
    if (a[1] > b[1]) [a, b] = [b, a];
    const row = (y) => ((y + 1) / 2) * ROWS - 0.5;
    for (let r = Math.max(0, Math.ceil(row(a[1]))); r <= Math.min(ROWS - 1, Math.floor(row(b[1]))); r++) {
      const y = ((r + 0.5) / ROWS) * 2 - 1, x = b[1] > a[1] ? a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) : Math.max(a[0], b[0]);
      rims[r * 2 + nose] = Math.max(rims[r * 2 + nose], x);
    }
  }
  return { far, rims };
}

/** The same, calm on a still head: the landmarks tremble by a pixel. was: { sq, far, rims } of the picture before. */
export function calm(was, now, sq) {
  if (was && was.far === now.far) {
    const k = trust(was.sq, sq);
    now.rims.forEach((v, i) => { if (v > NONE && was.rims[i] > NONE) now.rims[i] = was.rims[i] + (v - was.rims[i]) * k; });
  }
  return { ...now, sq };
}

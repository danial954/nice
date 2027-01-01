// The answer of the network is about a picture of up to 150 ms ago; meanwhile the head has turned on. A nose stands 2 cm out of the face, so at 8 degrees more its
// tip lies 10 pixels (of the 256 of the square) beside where one flat map for the whole face puts it: light, nostrils and filled skin of the old picture lay beside
// the new nose as halos (phone, Dec 30). So every place gets its own way back: the skin by the landmarks on it, the 3D nose by its own points. No graphics here.
import { carry } from './plan.js';

export const GRID = 32;
const WIDE = 10 / 128, REACH = 3 * WIDE; // how far a point speaks for the places around it, in half sides of the square. Tried on turned heads (PROGRESS.md, Dec 30): 6 to 18 pixels do the same
const FEW = 0.1; // where no point is near, the flat map counts

/** Writes into channel `c` and `c + 1` of out how far each place of the square is from where it was. now, then: the same points in both pictures, -1 to 1. */
function lay(now, then, out, c) {
  const [a, b, x0, d, e, y0] = carry({ at: now }, { at: then }), sum = new Float32Array(GRID * GRID * 3), cell = 2 / GRID;
  now.forEach(([x, y], i) => {
    const u = then[i][0] - (a * x + b * y + x0), v = then[i][1] - (d * x + e * y + y0), from = (p) => Math.max(0, Math.ceil((p - REACH + 1) / cell - 0.5)), to = (p) => Math.min(GRID - 1, Math.floor((p + REACH + 1) / cell - 0.5));
    const near = (p, c) => { const d = (c + 0.5) * cell - 1 - p; return Math.exp(-d * d / (2 * WIDE * WIDE)); }, left = from(x), right = to(x), across = [];
    for (let k = left; k <= right; k++) across.push(near(x, k));
    for (let r = from(y), end = to(y); r <= end; r++) {
      const down = near(y, r);
      for (let k = left; k <= right; k++) { const w = down * across[k - left], at = (r * GRID + k) * 3; sum[at] += w * u; sum[at + 1] += w * v; sum[at + 2] += w; }
    }
  });
  for (let r = 0; r < GRID; r++) for (let k = 0; k < GRID; k++) {
    const x = (k + 0.5) * cell - 1, y = (r + 0.5) * cell - 1, at = r * GRID + k, w = sum[at * 3 + 2] + FEW;
    out[at * 4 + c] = a * x + b * y + x0 - x + sum[at * 3] / w;
    out[at * 4 + c + 1] = d * x + e * y + y0 - y + sum[at * 3 + 1] / w;
  }
}

/** now, then: poses (plan.js) with the points of the 3D nose too (nose, and front: which of them face the camera). Returns GRID x GRID x 4: x, y for the skin, x, y for the 3D nose. */
export function moves(now, then, out = new Float32Array(GRID * GRID * 4)) {
  if (!now?.nose || !then?.nose || now === then) return out.fill(0);
  lay(now.at, then.at, out, 0);
  const seen = now.front.flatMap((f, i) => (f ? [i] : []));
  if (seen.length > 5) lay(seen.map((i) => now.nose[i]), seen.map((i) => then.nose[i]), out, 2);
  else for (let i = 0; i < out.length; i += 4) { out[i + 2] = out[i]; out[i + 3] = out[i + 1]; }
  return out;
}

/** Points of the 3D nose spread evenly over it, as numbers of its points. mesh: readMesh() of drawn.js. */
export function knots({ points }, count = 120) {
  const on = [];
  for (let i = 0; i < points.length / 8; i++) if (points[i * 8 + 7] > 0.5) on.push(i);
  return Array.from({ length: Math.min(count, on.length) }, (_, k) => on[Math.floor((k + 0.5) * on.length / Math.min(count, on.length))]);
}
/** Where those points lie in the square, and whether they face the camera. points: as in the mesh; laid: see placing.js. */
export function lying(which, points, { points: M, normals: N, shift }) {
  const nose = [], front = [];
  for (const i of which) {
    const [x, y, z, nx, ny, nz] = points.subarray(i * 8, i * 8 + 6);
    nose.push([M[0] * x + M[1] * y + M[2] * z + shift[0], M[3] * x + M[4] * y + M[5] * z + shift[1]]);
    front.push(N[6] * nx + N[7] * ny + N[8] * nz > 0.1);
  }
  return { nose, front };
}

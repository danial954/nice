// Where the 3D nose lies on the face, from the landmarks of the tracker. The same sums as turned.py (fit, middle, placed) in tools/lab/nose_lens; no graphics here.
// Axes as in pictures: x to the right, y down, z towards the camera. A turn is a list of nine numbers, row after row.
import { alike } from './plan.js';

export const ROOT = 168, FOOT = 2;
// landmarks on the nose and in its furrows: they are not asked how the head lies
const MOVING = new Set([168, 193, 417, 122, 351, 196, 419, 174, 399, 3, 248, 198, 420, 131, 360, 49, 279, 129, 358, 102, 331, 64, 294, 98, 327, 97, 326, 2, 1, 4, 5, 195, 197, 45, 275, 220, 440, 203, 423]);
export const STILL = Array.from({ length: 468 }, (_, i) => i).filter((i) => !MOVING.has(i));

export const apply = (m, [x, y, z]) => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
export const times = (a, b) => [0, 3, 6].flatMap((r) => [0, 1, 2].map((c) => a[r] * b[c] + a[r + 1] * b[c + 3] + a[r + 2] * b[c + 6]));

/** The turn of a quaternion (w, x, y, z). */
export function turn([w, x, y, z]) {
  return [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
}

/** Largest eigenvector of a symmetric 4 x 4 matrix, by Jacobi's turns. */
function largest(a) {
  const v = [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 12; sweep++) {
    let off = 0;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 4; q++) {
      off += Math.abs(a[p][q]);
      if (Math.abs(a[p][q]) < 1e-14) continue;
      const h = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = (h < 0 ? -1 : 1) / (Math.abs(h) + Math.sqrt(h * h + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 4; k++) [a[k][p], a[k][q]] = [c * a[k][p] - s * a[k][q], s * a[k][p] + c * a[k][q]];
      for (let k = 0; k < 4; k++) [a[p][k], a[q][k]] = [c * a[p][k] - s * a[q][k], s * a[p][k] + c * a[q][k]];
      for (let k = 0; k < 4; k++) [v[k][p], v[k][q]] = [c * v[k][p] - s * v[k][q], s * v[k][p] + c * v[k][q]];
    }
    if (off < 1e-12) break;
  }
  const best = [0, 1, 2, 3].reduce((m, i) => (a[i][i] > a[m][m] ? i : m), 0);
  return v.map((row) => row[best]);
}

/** Size, turn (quaternion) and shift that lay the points `from` best on `to` (Horn): to = size * turn * from + shift. */
export function fit(from, to) {
  const n = from.length, mean = (l) => [0, 1, 2].map((c) => l.reduce((s, p) => s + p[c], 0) / n), a = mean(from), b = mean(to), m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let far = 0;
  for (let i = 0; i < n; i++) {
    const p = from[i], q = to[i];
    for (let r = 0; r < 3; r++) { far += (p[r] - a[r]) ** 2; for (let c = 0; c < 3; c++) m[r * 3 + c] += (p[r] - a[r]) * (q[c] - b[c]); }
  }
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = m;
  const q = largest([[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, yy - xx - zz, yz + zy], [xy - yx, zx + xz, yz + zy, zz - xx - yy]]);
  const R = turn(q), size = [0, 1, 2].reduce((s, r) => s + [0, 1, 2].reduce((t, c) => t + R[r * 3 + c] * m[c * 3 + r], 0), 0) / far, moved = apply(R, a);
  return { size, turn: q, shift: b.map((v, i) => v - size * moved[i]) };
}

const AHEAD = 0.1; // the tracker sees the root of the nose too deep in the face, by this share of the nose's length: seen from the front nothing, at 50 degrees aside 3 to 5 mm. The same for everybody, from 31 men: see forms.py
const BACK = 0.06; // and its foot too far in front: the 3D nose stood off the upper lip there, a pale corner under it near the profile. The same for everybody: middle of 11 made-up men turned 52 to 60 degrees and 5 profiles (footmen.py; single ones 0 to 0.1)
/** The new nose leans forward by the same way at its root (5.7 degrees): the bridge runs on from the forehead without a step, and the nose keeps its size on a raised head. */
const LEAN = [1, 0, 0, 0, Math.sqrt(1 - AHEAD ** 2), AHEAD, 0, -AHEAD, Math.sqrt(1 - AHEAD ** 2)];
/** The turn of the new nose. lies: see steady(). */
const own = (lies) => (lies.lean ? times(turn(lies.turn), LEAN) : turn(lies.turn));

/** Root and foot of the nose in the picture, moved to the middle of the face: on a bent nose the landmarks lie beside it. */
export function ends(points, { size, turn: q, shift }, ahead = 0, back = 0) {
  const R = turn(q), [root, foot] = [ROOT, FOOT].map((i) => {
    const d = points[i].map((v, c) => v - shift[c]), y = (d[0] * R[1] + d[1] * R[4] + d[2] * R[7]) / size, z = (d[0] * R[2] + d[1] * R[5] + d[2] * R[8]) / size, p = apply(R, [0, y, z]);
    return [size * p[0] + shift[0], size * p[1] + shift[1]];
  });
  return [[root[0] + size * ahead * R[2], root[1] + size * ahead * R[5]], [foot[0] - size * back * R[2], foot[1] - size * back * R[5]]];
}

/** Part of the way from quaternion a to b. */
export function between(a, b, k) {
  const s = a.reduce((t, v, i) => t + v * b[i], 0) < 0 ? -1 : 1, q = a.map((v, i) => v + (s * b[i] - v) * k), n = Math.hypot(...q);
  return q.map((v) => v / n);
}
export const degrees = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a.reduce((t, v, i) => t + v * b[i], 0)))) * 180 / Math.PI;

/** How much of a new measure is taken at once: `share` of it up to `from`, all of it above `to`. */
const taken = (off, { share, from, to }) => share + (1 - share) * Math.min(1, Math.max(0, (off - from) / (to - from)));
export const CALM = { turn: { share: 0.15, from: 0.5, to: 2.5 }, ends: { share: 0.1, from: 0.03, to: 0.15 } }; // degrees; shares of the square's half side. Tried in pose3.py: tip 0.60 -> 0.20 px
/**
 * The nose of the picture before, carried along with the face and slowly drawn to where it is measured now.
 * Locked to the turn alone it trembled more than without any calming: a small error of the turn grows on the way to the tip.
 * places, then: the same places of the face now and in the picture before (spots() of plan.js). half: half side of the square.
 */
export function steady(before, now, places, then, half, how = CALM) {
  if (!before) return now;
  const [a, b, x, c, d, y] = alike(then, places), moved = before.ends.map(([u, v]) => [a * u + b * v + x, c * u + d * v + y]);
  const off = Math.max(...moved.map(([u, v], i) => Math.hypot(u - now.ends[i][0], v - now.ends[i][1]))) / half, k = taken(off, how.ends);
  return { lean: now.lean, turn: between(before.turn, now.turn, taken(degrees(before.turn, now.turn), how.turn)), ends: moved.map((p, i) => p.map((v, j) => v + (now.ends[i][j] - v) * k)) };
}

/** The face as the tracker gives it (shares of the picture, x y z in a row) as points in pixels. */
export const points = (marks, W, H) => Array.from({ length: 468 }, (_, i) => [marks[i * 3] * W, marks[i * 3 + 1] * H, -marks[i * 3 + 2] * W]);
/** How the nose lies in this picture. mean: the mean face (face.json); lean: whether its root is brought forward, see AHEAD. */
export function measured(face, mean, lean = false) {
  const f = fit(STILL.map((i) => mean[i]), STILL.map((i) => face[i]));
  const long = lean ? Math.hypot(...mean[ROOT].map((v, c) => v - mean[FOOT][c])) : 0;
  return { lean, turn: f.turn, size: f.size, ends: ends(face, f, AHEAD * long, BACK * long) };
}

const ENOUGH = 30; // pictures from the front; what they say holds from then on
/**
 * The size of the nose against the head. Read anew from root and foot in every picture it shrank by 3 to 6 % on a head turned aside and grew by 9 to 17 % on a lowered one (two clips, Dec 31).
 * It belongs to the face, so it is measured from the front and then held; the middle between root and foot stays where the tracker sees it. nose: root and foot of the 3D nose.
 */
export class Size {
  constructor(nose) { Object.assign(this, { nose, sum: 0, weight: 0 }); }

  of(lies) {
    const R = own(lies), [a, b] = lies.ends, [p, q] = [this.nose.root, this.nose.foot].map((v) => apply(R, v)), due = Math.hypot(q[0] - p[0], q[1] - p[1]) * lies.size, long = Math.hypot(b[0] - a[0], b[1] - a[1]), w = Math.max(0.005, (R[8] - 0.9) / 0.1);
    if (!(due > 0 && long > 0)) return lies;
    if (this.weight < ENOUGH) { this.sum += w * long / due; this.weight += w; }
    const k = this.sum / this.weight * due / long / 2, mid = a.map((v, i) => (v + b[i]) / 2), half = a.map((v, i) => (b[i] - v) * k);
    return { ...lies, ends: [mid.map((v, i) => v - half[i]), mid.map((v, i) => v + half[i])] };
  }
}
const INNER = [133, 362]; // the inner corners of the eyes
const AS_MADE = 0.3; // counts like so much of a picture from the front: begun on a turned head, where the gap cannot be read, the nose stays as it was made until the face looks ahead
const RAISED = 0.0033; // by so much a degree the tracker sees the eyes further apart on a raised head: 9 % at 30 degrees, on three men (Dec 30)
/**
 * How broad the nose is made for this face. Its size comes from root and foot; between eyes that stand far apart the wings then stay far inside them, which looks small and dainty on a man.
 * So the width follows the gap between the eyes. It belongs to the face, not to the picture: measured from the front and then held.
 * nose: root and foot of the 3D nose; gap: between the eyes it was made for, in its units; least, most: limits of the factor.
 */
export class Width {
  constructor(nose, { gap, least, most }) { Object.assign(this, { nose, gap, least, most, sum: AS_MADE * gap, weight: AS_MADE }); }

  /** face: points() of this picture, lies: measured(), or better what Size makes of it. */
  of(face, lies) {
    const R = own(lies), [a, b] = lies.ends, [p, q] = [this.nose.root, this.nose.foot].map((v) => apply(R, v)), size = Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.hypot(q[0] - p[0], q[1] - p[1]);
    const [u, v] = INNER.map((i) => face[i]), head = turn(lies.turn), apart = Math.abs([0, 1, 2].reduce((s, c) => s + (v[c] - u[c]) * head[c * 3], 0)) / size, raised = Math.asin(Math.min(1, Math.max(0, -head[5]))) * 180 / Math.PI, w = Math.max(0.005, (head[8] - 0.85) / 0.15);
    if (Number.isFinite(apart) && this.weight < ENOUGH) { this.sum += w * apart / (1 + RAISED * raised); this.weight += w; }
    return Math.min(this.most, Math.max(this.least, this.sum / this.weight / this.gap));
  }
}
/**
 * The map from the 3D nose to the square: its points become across, down (-1 to 1) and depth (towards the camera), its normals are only turned.
 * lies: see steady(), and wide: how much broader than long the nose is made, see Width; root, foot: the ends on the 3D nose; middle, half, right: the square.
 */
export function laid(lies, nose, { middle, half, right }) {
  const wide = lies.wide ?? 1, [root, foot] = [nose.root, nose.foot].map(([x, y, z]) => [x * wide, y, z]), broad = (m, w) => m.map((v, i) => (i % 3 ? v : v * w));
  const R = own(lies), [a, b] = lies.ends, p = apply(R, root), q = apply(R, foot), way = [b[0] - a[0], b[1] - a[1]], due = [q[0] - p[0], q[1] - p[1]];
  const size = Math.hypot(...way) / Math.hypot(...due), tilt = Math.atan2(way[1], way[0]) - Math.atan2(due[1], due[0]) - Math.atan2(right[1], right[0]), c = Math.cos(tilt), s = Math.sin(tilt);
  const N = times([c, -s, 0, s, c, 0, 0, 0, 1], R), k = size / half, at = apply(N, root), x = a[0] - middle[0], y = a[1] - middle[1];
  return { normals: broad(N, 1 / wide), points: broad(N.map((v) => v * k), wide), shift: [(x * right[0] + y * right[1]) / half - k * at[0], (y * right[0] - x * right[1]) / half - k * at[1], -k * (at[2] + apply(N, foot)[2]) / 2] };
}

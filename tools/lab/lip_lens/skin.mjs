// The lens' skin patch on the canonical face, for the checks and tests of chin.js, cheek.js, jaw.js, slim.js and temple.js.
import { readFileSync } from 'node:fs';
import { sitesShift } from '../../../pwa/lips/sites.js';

const web = new URL('../../../pwa/lips/', import.meta.url);
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => a.map((v, q) => v - b[q]);
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** part: 'chin', 'cheeks', 'all' (both), or 'temples' (the whole patch). */
export function canonicalSkin(part = 'all') {
  const meta = JSON.parse(readFileSync(new URL('patch.json', web), 'utf8')), raw = readFileSync(new URL('patch.bin', web)), bin = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
  const pad = (x) => x + (-x & 3), { vertices: n, triangles: t, floats: f, chin, temple } = meta.skin;
  const from = pad(meta.vertices * meta.floats * 4) + pad(meta.vertices * 6) + pad(meta.triangles * 6), rows = new Float32Array(bin, from, n * f);
  const idx = new Uint16Array(bin, from + n * f * 4, n * 3), tris = new Uint16Array(bin, from + n * f * 4 + pad(n * 6), t * 3), c = meta.canonical;
  const X = Array.from({ length: n }, (_, k) => [0, 1, 2].map((q) => rows[k * f + 3 + q] + [0, 1, 2].reduce((s, j) => s + rows[k * f + j] * c[idx[k * 3 + j] * 3 + q], 0)));
  const T = Array.from({ length: t }, (_, k) => [...tris.subarray(k * 3, k * 3 + 3)]);
  return { X, N: Array.from({ length: n }, (_, k) => [...rows.subarray(k * f + 6, k * f + 9)]), T: part === 'chin' ? T.slice(0, chin) : part === 'cheeks' ? T.slice(chin, temple) : part === 'temples' ? T : T.slice(0, temple), marks: c };
}

/** Added volume of the patch (cc); of one side only when `side` is given. D: the shift of every vertex. */
export function addedVolume(face, sites, side = 0) {
  const D = face.X.map((p) => sitesShift(p, sites));
  let cc = 0;
  for (const t of face.T) {
    const [a, b, c] = t.map((k) => face.X[k]), n = cross(sub(b, a), sub(c, a)), m = [0, 1, 2].map((q) => (D[t[0]][q] + D[t[1]][q] + D[t[2]][q]) / 3);
    if (!side || (a[0] + b[0] + c[0]) * side > 0) cc += Math.abs(dot(n, n)) > 0 ? dot(m, n) * Math.sign(dot(n, face.N[t[0]])) / 2 : 0;
  }
  return { cc, D };
}

/** The steepest slope the change makes, cm per cm; rise: mm out of the skin at every vertex. */
export const steepest = (face, rise) => Math.max(...face.T.flatMap((t) => t.map((a, q) => { const b = t[(q + 1) % 3]; return Math.abs(rise[a] - rise[b]) / 10 / Math.hypot(...sub(face.X[a], face.X[b])); })));

/** How much a small square of the picture shrinks or grows, seen from `deg` degrees to the side, `a` and `b` cm beside `mid`; below 0 the picture is folded over. */
export function pictureArea(sites, mid, deg, a, b) {
  const [s, c] = [Math.sin(deg * Math.PI / 180), Math.cos(deg * Math.PI / 180)], e = 0.02;
  const move = (u, v) => { const d = sitesShift([mid[0] + u * c, mid[1] + v, mid[2] + u * s], sites); return [u + d[0] * c + d[2] * s, v + d[1]]; };
  const o = move(a, b), x = move(a + e, b), y = move(a, b + e);
  return ((x[0] - o[0]) * (y[1] - o[1]) - (x[1] - o[1]) * (y[0] - o[0])) / e ** 2;
}

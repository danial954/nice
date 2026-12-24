// The chin forms on the canonical face, against what scanners measured on real people (see chin.js).
// Usage:  node tools/lab/lip_lens/chin_check.mjs [<out.json for chin_map.py>]
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url)), web = path.join(here, '../../../pwa/lips');
const { CHINS, chinWish, chinHeight, chinSites, chinShift } = await import(new URL('../../../pwa/lips/chin.js', import.meta.url));

export function canonicalChin() {
  const meta = JSON.parse(readFileSync(path.join(web, 'patch.json'), 'utf8')), raw = readFileSync(path.join(web, 'patch.bin')), bin = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
  const pad = (x) => x + (-x & 3), { vertices: n, triangles: t, floats: f } = meta.chin;
  const from = pad(meta.vertices * meta.floats * 4) + pad(meta.vertices * 6) + pad(meta.triangles * 6), rows = new Float32Array(bin, from, n * f);
  const idx = new Uint16Array(bin, from + n * f * 4, n * 3), tris = new Uint16Array(bin, from + n * f * 4 + pad(n * 6), t * 3), c = meta.canonical;
  const X = Array.from({ length: n }, (_, k) => [0, 1, 2].map((q) => rows[k * f + 3 + q] + [0, 1, 2].reduce((s, j) => s + rows[k * f + j] * c[idx[k * 3 + j] * 3 + q], 0)));
  return { X, N: Array.from({ length: n }, (_, k) => [...rows.subarray(k * f + 6, k * f + 9)]), T: Array.from({ length: t }, (_, k) => [...tris.subarray(k * 3, k * 3 + 3)]), marks: c };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => a.map((v, q) => v - b[q]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** mm forward at the tip and at the lower edge, mm down, added volume (cc), the area it is spread over (volume / push, cm²). */
export function measure(face, wish) {
  const sites = chinSites(face.marks, wish), D = face.X.map((p) => chinShift(p, sites)), at = (i) => chinShift(face.marks.slice(i * 3, i * 3 + 3), sites);
  let cc = 0;
  for (const t of face.T) {
    const [a, b, c] = t.map((k) => face.X[k]), n = cross(sub(b, a), sub(c, a)), m = [0, 1, 2].map((q) => (D[t[0]][q] + D[t[1]][q] + D[t[2]][q]) / 3);
    cc += Math.abs(dot(n, n)) > 0 ? dot(m, n) * Math.sign(dot(n, face.N[t[0]])) / 2 : 0;
  }
  const tip = at(199);
  return { D, tip: tip[2] * 10, edge: at(152)[2] * 10, down: -at(152)[1] * 10, fold: at(18)[2] * 10, lip: Math.hypot(...at(17)) * 10, cc, area: cc / tip[2] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const face = canonicalChin(), out = { X: face.X, N: face.N, T: face.T, marks: face.marks, forms: {} }, have = chinHeight(face.marks);
  console.log('own height', have.toFixed(2), 'cm   real, full treatment: tip 3.75 mm, 6.3 cc, area 16.8 cm2');
  for (const form of Object.keys(CHINS)) for (const v of [0.6, 1]) {
    const m = measure(face, chinWish(form, v, have));
    console.log(form.padEnd(8), v, Object.entries(m).filter(([k]) => k !== 'D').map(([k, x]) => `${k} ${x.toFixed(1)}`).join('  '));
    out.forms[`${form} ${v}`] = m.D;
  }
  if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out));
}

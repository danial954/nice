// The cheek forms on the canonical face, against what scanners measured on real people (see cheek.js).
// Usage:  node tools/lab/lip_lens/cheek_check.mjs [<out.json for chin_map.py>]
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHEEKS, cheekSites, cheekWidth, cheekWish } from '../../../pwa/lips/cheek.js';
import { sitesShift } from '../../../pwa/lips/sites.js';
import { addedVolume, canonicalSkin, dot, sub } from './skin.mjs';

/** Of one side: added volume (cc), the largest rise out of the skin (mm) and where it is, the steepest new slope (cm per cm), and how far the parts move that should stay (mm). */
export function measure(face, wish) {
  const sites = cheekSites(face.marks, wish), { cc, D } = addedVolume(face, sites, 1), rise = D.map((d, k) => dot(d, face.N[k]) * 10);
  const right = face.X.map((p, k) => k).filter((k) => face.X[k][0] > 0), top = right.reduce((a, k) => (rise[k] > rise[a] ? k : a));
  const moved = (i) => Math.hypot(...sitesShift(face.marks.slice(i * 3, i * 3 + 3), sites)) * 10;
  const steep = Math.max(...face.T.flatMap((t) => t.map((a, q) => { const b = t[(q + 1) % 3]; return Math.abs(rise[a] - rise[b]) / 10 / Math.hypot(...sub(face.X[a], face.X[b])); })));
  return { D, cc, steep, peak: rise[top], x: face.X[top][0], y: face.X[top][1], lid: Math.max(...[253, 374, 380, 390].map(moved)), wing: moved(278), nose: moved(4), mouth: moved(291), ear: moved(454), jaw: moved(397) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const face = canonicalSkin(), out = { X: face.X, N: face.N, T: face.T, marks: face.marks, forms: {} }, have = 1.25;
  console.log('canonical width', cheekWidth(face.marks).toFixed(3), '  used:', have, '  real, full treatment: 2.8 to 3.3 cc a side');
  for (const form of Object.keys(CHEEKS)) for (const v of [0.6, 1]) {
    const m = measure(face, cheekWish(form, v, have));
    console.log(form.padEnd(8), v, Object.entries(m).filter(([k]) => k !== 'D').map(([k, x]) => `${k} ${x.toFixed(2)}`).join('  '));
    out.forms[`${form} ${v}`] = m.D;
  }
  if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out));
}

// The chin forms on the canonical face, against what scanners measured on real people (see chin.js).
// Usage:  node tools/lab/lip_lens/chin_check.mjs [<out.json for chin_map.py>]
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHINS, chinHeight, chinSites, chinWish } from '../../../pwa/lips/chin.js';
import { sitesShift } from '../../../pwa/lips/sites.js';
import { addedVolume, canonicalSkin } from './skin.mjs';

/** mm forward at the tip and at the lower edge, mm down, added volume (cc), the area it is spread over (volume / push, cm²). */
export function measure(face, wish) {
  const sites = chinSites(face.marks, wish), at = (i) => sitesShift(face.marks.slice(i * 3, i * 3 + 3), sites), { cc, D } = addedVolume(face, sites);
  const tip = at(199);
  return { D, tip: tip[2] * 10, edge: at(152)[2] * 10, down: -at(152)[1] * 10, fold: at(18)[2] * 10, lip: Math.hypot(...at(17)) * 10, cc, area: cc / tip[2] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const face = canonicalSkin('chin'), out = { X: face.X, N: face.N, T: face.T, marks: face.marks, forms: {} }, have = chinHeight(face.marks);
  console.log('own height', have.toFixed(2), 'cm   real, full treatment: tip 3.75 mm, 6.3 cc, area 16.8 cm2');
  for (const form of Object.keys(CHINS)) for (const v of [0.6, 1]) {
    const m = measure(face, chinWish(form, v, have));
    console.log(form.padEnd(8), v, Object.entries(m).filter(([k]) => k !== 'D').map(([k, x]) => `${k} ${x.toFixed(1)}`).join('  '));
    out.forms[`${form} ${v}`] = m.D;
  }
  if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out));
}

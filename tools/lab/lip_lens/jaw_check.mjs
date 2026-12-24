// The jawline forms on the canonical face, against what scanners measured on real people (see jaw.js).
// Usage:  node tools/lab/lip_lens/jaw_check.mjs [<out.json for chin_map.py>]
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JAWS, jawSites, jawWish } from '../../../pwa/lips/jaw.js';
import { sitesShift } from '../../../pwa/lips/sites.js';
import { addedVolume, canonicalSkin, dot, steepest } from './skin.mjs';

/** Of one side: added volume (cc), how much wider the jaw gets at its angle and lower at its edge, how far it comes out before the jowl, the steepest new slope, and how far the parts move that should stay (mm). */
export function measure(face, wish) {
  const sites = jawSites(face.marks, wish), { cc, D } = addedVolume(face, sites, 1), rise = D.map((d, k) => dot(d, face.N[k]) * 10);
  const shift = (i) => sitesShift(face.marks.slice(i * 3, i * 3 + 3), sites).map((v) => v * 10), moved = (i) => Math.hypot(...shift(i));
  return { D, cc, wide: Math.max(shift(288)[0], shift(397)[0]), down: -shift(365)[1], front: moved(378), steep: steepest(face, rise), lip: moved(17), mouth: moved(291), cheek: moved(280), ear: moved(454), chin: moved(152), nose: moved(4) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const face = canonicalSkin(), out = { X: face.X, N: face.N, T: face.T, marks: face.marks, forms: {} };
  console.log('real, full treatment: about 3 cc a side; masculine 3.5 cc and 2.5 mm a side at the angle');
  for (const form of Object.keys(JAWS)) for (const v of [0.6, 1]) {
    const m = measure(face, jawWish(form, v, 0.8));
    console.log(form.padEnd(8), v, Object.entries(m).filter(([k]) => k !== 'D').map(([k, x]) => `${k} ${x.toFixed(2)}`).join('  '));
    out.forms[`${form} ${v}`] = m.D;
  }
  if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out));
}

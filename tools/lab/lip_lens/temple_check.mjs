// The filled temples on the canonical face, against what was measured on real people (see temple.js).
// Usage:  node tools/lab/lip_lens/temple_check.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sitesShift } from '../../../pwa/lips/sites.js';
import { templeSites, templeWish } from '../../../pwa/lips/temple.js';
import { addedVolume, canonicalSkin, dot, steepest } from './skin.mjs';

/** Of one side: volume gained (cc), the deepest place that is filled (mm), the steepest new slope, and how far the parts move that should stay (mm). */
export function measure(face, wish) {
  const sites = templeSites(face.marks, wish), { cc, D } = addedVolume(face, sites, 1), rise = D.map((d, k) => dot(d, face.N[k]) * 10);
  const moved = (i) => Math.hypot(...sitesShift(face.marks.slice(i * 3, i * 3 + 3), sites)) * 10;
  return { cc, deep: Math.max(...rise), steep: steepest(face, rise), corner: moved(263), lid: moved(386), head: moved(285), arch: moved(334), tail: moved(300), bone: moved(352), ear: moved(454), cheek: moved(280), nose: moved(4) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const face = canonicalSkin('temples');
  console.log('real: 0.86 cc (1 mL) to 1.1 cc (1.8 mL) a side, 3.0 mm thick; as fat up to 5.9 mL a side are injected');
  console.log('place', templeSites(face.marks, templeWish(0.6))[1].at.map((v) => +v.toFixed(2)));
  for (const v of [0.3, 0.6, 0.8, 1]) console.log(v, Object.entries(measure(face, templeWish(v))).map(([k, x]) => `${k} ${x.toFixed(2)}`).join('  '));
}

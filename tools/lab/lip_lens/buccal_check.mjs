// The flatter cheek on the canonical face, against what was measured on real people (see buccal.js).
// Usage:  node tools/lab/lip_lens/buccal_check.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buccalSites, buccalWish } from '../../../pwa/lips/buccal.js';
import { sitesShift } from '../../../pwa/lips/sites.js';
import { addedVolume, canonicalSkin, dot, steepest } from './skin.mjs';

/** Of one side: volume lost (cc), mm the outline moves in from the front at the angle of the jaw and below the cheekbone, the deepest place, the steepest new slope, and how far the parts move that should stay (mm). */
export function measure(face, wish) {
  const sites = buccalSites(face.marks, wish), { cc, D } = addedVolume(face, sites, 1), rise = D.map((d, k) => dot(d, face.N[k]) * 10);
  const moved = (i) => Math.hypot(...sitesShift(face.marks.slice(i * 3, i * 3 + 3), sites)) * 10;
  const inward = (y) => { const row = face.X.map((p, k) => [p, D[k]]).filter(([p]) => Math.abs(p[1] - y) < 0.35 && p[0] > 0); return 10 * (Math.max(...row.map(([p]) => p[0])) - Math.max(...row.map(([p, d]) => p[0] + d[0]))); };
  return { cc: -cc, jaw: inward(-5), cheek: inward(-2.5), deep: -Math.min(...rise), steep: steepest(face, rise), lip: moved(17), mouth: moved(291), bone: moved(352), lid: moved(374), ear: moved(454), chin: moved(152), nose: moved(4), wing: moved(327), front: moved(280) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const face = canonicalSkin();
  console.log('real: 3.1 to 4.5 cc a side; from the front 1.7 mm at the angle of the jaw, 1.1 mm below the cheekbone');
  console.log('place', buccalSites(face.marks, buccalWish(0.6))[1].at.map((v) => +v.toFixed(2)));
  for (const v of [0.3, 0.6, 0.8, 1]) console.log(v, Object.entries(measure(face, buccalWish(v))).map(([k, x]) => `${k} ${x.toFixed(2)}`).join('  '));
}

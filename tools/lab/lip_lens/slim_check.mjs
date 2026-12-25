// The slimmer lower face on the canonical face, against what was measured on real people (see slim.js).
// Usage:  node tools/lab/lip_lens/slim_check.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sitesShift } from '../../../pwa/lips/sites.js';
import { slimSites, slimWish } from '../../../pwa/lips/slim.js';
import { addedVolume, canonicalSkin, dot, steepest } from './skin.mjs';

/** Of one side: volume lost (cc), mm the outline of the lower face moves in as seen from the front, the deepest place, the steepest new slope, and how far the parts move that should stay (mm). */
export function measure(face, wish) {
  const sites = slimSites(face.marks, wish), { cc, D } = addedVolume(face, sites, 1), rise = D.map((d, k) => dot(d, face.N[k]) * 10);
  const shift = (i) => sitesShift(face.marks.slice(i * 3, i * 3 + 3), sites).map((v) => v * 10), moved = (i) => Math.hypot(...shift(i));
  // the outline from the front: the outermost place at every height, before and after
  let narrow = 0;
  for (let y = -7; y < 0; y += 0.25) {
    const row = face.X.map((p, k) => [p, D[k]]).filter(([p]) => Math.abs(p[1] - y) < 0.35 && p[0] > 0);
    if (row.length > 3) narrow = Math.max(narrow, 10 * (Math.max(...row.map(([p]) => p[0])) - Math.max(...row.map(([p, d]) => p[0] + d[0]))));
  }
  return { cc: -cc, narrow, deep: -Math.min(...rise), steep: steepest(face, rise), lip: moved(17), mouth: moved(291), cheek: moved(280), bone: moved(352), ear: moved(454), chin: moved(152), nose: moved(4) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const face = canonicalSkin();
  console.log('real, broad jaw: 2.6 mm a side in photographs, 3.1 to 4.2 cc a side, up to 3.7 mm at the deepest place');
  if (process.argv[2]) console.log('place', slimSites(face.marks, slimWish(0.6, 0.83))[1].at.map((v) => +v.toFixed(2)), [58, 288, 435, 401, 361, 454, 291, 280, 352, 397].map((i) => `${i}: ${[0, 1, 2].map((q) => face.marks[i * 3 + q].toFixed(1))}`).join(' | '));
  for (const have of [0.77, 0.8, 0.83, 0.86]) for (const v of [0.6, 1]) console.log(have, v, Object.entries(measure(face, slimWish(v, have))).map(([k, x]) => `${k} ${x.toFixed(2)}`).join('  '));
}

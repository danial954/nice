// The fat of the cheek (buccal fat pad) taken out: the full lower cheek gets flatter below the cheekbone. Pure numbers, no drawing: engine.js draws it, buccal.test.mjs checks it.
//
// Measured on real people: ultrasound counts 3.1 mL less a side, 2.7 mL taken out (Sezgin 2019, academic.oup.com/asj/article/39/6/585/5061895); 3D photographs 4.4 to 4.6 mL
// less a side after twelve months (30 people, PMC9214555). That is the middle of the slider; its end is overdone on purpose. From the front, 17 people, 4.1 mL taken out a side:
// half of the face 2.95 % narrower at the angle of the jaw, 1.76 % below the cheekbone (preprint rs-9724827; some of them got wider, so only a direction, not a target).
// The part that is taken lies in front of the chewing muscle, below the duct of the parotid gland, between cheekbone and jaw. The corner of the mouth and the bone stay.

import { dose, facing, mean } from './sites.js';

export const BUCCAL = { less: 0.34 }; // cm taken away at the deepest place
const BOLD = 1.7, SPREAD = 0.08;      // end of the slider against the middle; what is overdone also spreads further

const BESIDE = 0.25;                  // a slimmer jaw takes from the same outline: next to a full treatment there this much less is needed

/** What one position of the slider asks for. Next to a jaw or cheekbones that are overdone too, nothing is overdone here: the outline would get a waist beside the mouth. */
export function buccalWish(volume, { slim = 0, cheek = 0 } = {}) {
  const { part, past } = dose(volume), jaw = dose(slim), over = past * (1 - Math.max(jaw.past, dose(cheek).past));
  return { less: BUCCAL.less * (1 - BESIDE * jaw.part) * (part + over * (BOLD - 1)), wide: 1 + SPREAD * over };
}

const SIDES = [{ side: -1, high: 192, low: 213 }, { side: 1, high: 416, low: 433 }]; // landmarks beside the mouth, in front of the chewing muscle and on its front edge
const LOW = 0.5;                    // so far from the first to the second
const WAY = [0.88, -0.05, 0.47];    // where the skin faces there
const REACH = [1.2, 1.6, 2.1, 4];     // sideways, up, down, forward and back, cm; place, reach and buccalSeen() are fitted to 3D heads that lost 3.5 cc a side, seen from five sides

export const BUCCAL_SITES = 2;
/** The two places that get flatter. `way`: where the skin faces there, for buccalSeen(). `side` tells the drawing which side of the nose they belong to: on a turned head the nose stands in front of the far cheek. */
export function buccalSites(f, { less, wide }) {
  const mark = (i) => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]];
  return SIDES.map(({ side, high, low }) => {
    const way = [WAY[0] * side, WAY[1], WAY[2]];
    return { at: mean(mark(high), mark(low), LOW), side, way, seen: buccalSeen, give: way.map((v) => -v * less), reach: REACH.map((r) => r * wide) };
  });
}

/** Share of the change that shows: all of it on the cheek that faces the camera, some of it from the front, none on the far cheek, whose fat lies behind the edge of the face. */
export const buccalSeen = (way, x, y, z) => facing(way, x, y, z, -0.1, 0.9);

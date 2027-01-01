// A slimmer lower face: the chewing muscle in front of the angle of the jaw gets smaller. Pure numbers, no drawing: engine.js draws it, slim.test.mjs checks it.
//
// Measured on real people with a broad lower face, three months after botulinum toxin into the muscle: the lower face is 5.2 mm narrower in standard photographs
// (278 people, 0.0 mm with a placebo, NCT04073303), 2.6 mm a side; scanners count 3.1 to 4.2 cc less a side (NCT03861936, 72 units), and 3.7 mm less where one
// side bulged most, with 3.2 cc (8 people, PMC7404991). That is the middle of the slider on a broad jaw. Its end is overdone on purpose.
// Whoever has a narrow jaw has less muscle to lose, and gets less. Nothing is taken from the bone, the chin or the cheek.

import { dose, fillUp, mean } from './sites.js';

/** aim: width of the jaw as a share of the face's (0.77 to 0.83 on the test faces); each side loses what is too much, between `least` and `most` (cm). */
export const SLIM = { aim: 0.77, least: 0.13, most: 0.31 };
const BOLD = 1.8, SPREAD = 0.1; // end of the slider against the middle; what is overdone also spreads further
const FACE = 14.4;              // usual width of the face in front of the ears, cm

/** What one side loses (cm) at one position of the slider, on a jaw `have` as wide as the face. */
export function slimWish(volume, have) {
  const { part, past } = dose(volume);
  return { less: fillUp((have - SLIM.aim) * FACE / 2, SLIM) * (part + past * (BOLD - 1)), wide: 1 + SPREAD * past };
}

const SIDES = [{ side: -1, angle: 58, next: 172 }, { side: 1, angle: 288, next: 397 }]; // landmarks at the angle of the jaw
const WAY = [0.93, -0.06, 0.36];     // where the skin faces there
// The toxin goes into the lower third of the muscle. Placed any higher the face got a waist beside the mouth and kept the corners of the jaw: it looked squarer, not slimmer.
const LOW = 0.6;                     // from the angle of the jaw to the next landmark along its edge
const REACH = [2.1, 3.6, 2.3, 2.05]; // sideways, up (along the muscle), down, forward and back, cm

export const SLIM_SITES = 2;
/** The two places that get flatter; `way`: where the skin faces there, for jawSeen(). */
export function slimSites(f, { less, wide }) {
  const mark = (i) => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]];
  return SIDES.map(({ side, angle, next }) => {
    const way = [WAY[0] * side, WAY[1], WAY[2]];
    return { at: mean(mark(angle), mark(next), LOW), way, give: way.map((v) => -v * less), reach: REACH.map((r) => r * wide) };
  });
}

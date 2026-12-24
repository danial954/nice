// Places of injection, shared by all areas of the face that gain volume (chin.js, cheek.js). Pure numbers, no drawing.
//
// A site is { at, give, reach }: where it is, what it adds there (a vector), and how far it reaches: sideways, up, down, forward and back.
// All lengths are cm on a face of average size, in the head's own frame: x to the side, y up, z out of the face.

export const MEDIUM = 0.6; // slider position of one full treatment; the rest of the slider is overdone on purpose

/** Which part of a full treatment a slider position asks for, and how far it has gone beyond (0…1). */
export const dose = (volume) => ({ part: Math.min(1, volume / MEDIUM), past: Math.max(0, (volume - MEDIUM) / (1 - MEDIUM)) });

export const mean = (a, b, t) => a.map((v, q) => v + (b[q] - v) * t);

/** Share of a site's effect at a place `d` (cm) away from it. reach() in the shaders is the same. */
export function siteShare([dx, dy, dz], [side, up, down, depth]) {
  const t = Math.min(1, Math.max(0, (dy + 0.6) / 1.2)), high = down + (up - down) * t * t * (3 - 2 * t);
  return Math.exp(-((dx / side) ** 2 + (dy / high) ** 2 + (dz / depth) ** 2));
}

/** What all sites together add at a place of the face. */
export function sitesShift(p, sites) {
  const sum = [0, 0, 0];
  for (const { at, give, reach } of sites) {
    const k = siteShare(p.map((v, q) => v - at[q]), reach);
    for (let q = 0; q < 3; q++) sum[q] += k * give[q];
  }
  return sum;
}

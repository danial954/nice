// Places of injection, shared by all areas of the face that gain volume (chin.js, cheek.js, jaw.js, temple.js). Pure numbers, no drawing.
//
// A site is { at, give, reach }: where it is, what it adds there (a vector), and how far it reaches: sideways, up, down, forward and back.
// All lengths are cm on a face of average size, in the head's own frame: x to the side, y up, z out of the face.

export const MEDIUM = 0.6; // slider position of one full treatment; the rest of the slider is overdone on purpose

/** Which part of a full treatment a slider position asks for, and how far it has gone beyond (0…1). */
export const dose = (volume) => ({ part: Math.min(1, volume / MEDIUM), past: Math.max(0, (volume - MEDIUM) / (1 - MEDIUM)) });

/** What a place gains of what is `missing` to the form: nearly all of it, never less than `least` or more than `most`. */
export const fillUp = (missing, { least, most }) => {
  const mid = (least + most) / 2, half = (most - least) / 2;
  return mid + half * Math.tanh((missing - mid) / half);
};

/** Share of a site whose skin looks the way `way` (head's frame): 0 when it is turned away from the camera by more than `none`, 1 from `full` on. */
export function facing(way, x, y, z, none, full) {
  const t = Math.min(1, Math.max(0, (-(way[0] * x[2] + way[1] * y[2] + way[2] * z[2]) / Math.hypot(...way) - none) / (full - none)));
  return t * t * (3 - 2 * t);
}

export const mean = (a, b, t) => a.map((v, q) => v + (b[q] - v) * t);

/** Share of a site's effect at a place `d` (cm) away from it. reach() in the shaders is the same. */
export function siteShare([dx, dy, dz], [side, up, down, depth]) {
  const t = Math.min(1, Math.max(0, (dy + 0.6) / 1.2)), high = down + (up - down) * t * t * (3 - 2 * t);
  return Math.exp(-((dx / side) ** 2 + (dy / high) ** 2 + (dz / depth) ** 2));
}

/** The same at a place of the picture (pixels), which is taken as a plane through the site; `mid`: the site in the picture, `tilt`: how the plane leans. shift() in the shaders is the same. */
export function pictureShare({ mid, reach, tilt = [0, 0] }, gx, gy, { x, y, z, scale }) {
  const a = (gx - mid[0]) / scale, b = (gy - mid[1]) / scale, c = a * tilt[0] + b * tilt[1];
  return siteShare([x, y, z].map((v) => a * v[0] + b * v[1] + c * v[2]), reach);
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

// Where the light on the two walls of the person's own nose is read, so that the new nose is lit from the same side. No graphics here.
// The network hardly gives a direction of the light: it darkened both walls on every photo, wherever the light came from (owner, Dec 30).

/** Landmarks on the walls of the bridge, one side and then its mirror images. */
export const WALLS = [196, 3, 51, 45, 419, 248, 281, 275];
const FACES = { across: 0.55, front: 0.83 }, SEEN = [0.2, 0.45]; // how a wall looks aside and forward; from which share of looking into the camera on the far one counts

/** Their places in the square: x and y in half sides from its middle. spot: places of the landmarks in the picture. */
export function walls(spot, { middle, half, right }) {
  return new Float32Array(WALLS.flatMap((i) => { const x = spot[i][0] - middle[0], y = spot[i][1] - middle[1]; return [(x * right[0] + y * right[1]) / half, (y * right[0] - x * right[1]) / half]; }));
}
/** The direction across the head, from the first side to the other. normals: see laid(). */
export function across(normals) {
  const v = [normals[0], normals[3], normals[6]], l = Math.hypot(...v);
  return v.map((x) => x / l);
}
/** How far both walls can be compared, 0 to 1: not when the head is turned so far that one of them is hidden or seen at a slant. */
export function comparable([, , away]) {
  const z = FACES.front * Math.sqrt(1 - away * away) - FACES.across * Math.abs(away), k = Math.min(1, Math.max(0, (z - SEEN[0]) / (SEEN[1] - SEEN[0])));
  return k * k * (3 - 2 * k);
}

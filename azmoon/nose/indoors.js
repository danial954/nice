// The picture without what stands behind the head: past the outline of a head turned aside the skin just inside it goes on.
// A bright window beside the tip of the nose otherwise gets into the colour of the new nose, and its edge turns pale and soft (owner, Dec 31).
import { ROWS } from './behind.js';
import { MARGIN } from './room.js';

const f = (v) => v.toFixed(4);
export const INSIDE = 0.03; // half sides inside the outline: on the outline itself the wall already shines through
const CLOSE = [0.16, 0.06], LOOKS = 5; // only at heights where the new nose comes this near to the outline (half sides); elsewhere the network has to see the wall, or it cannot fill the place of the old nose with it

/**
 * For shaders that are given uMaps (the drawn nose): indoors(c) is the place in the square whose colour counts at c.
 * The network, the colour of the face and the drawing all have to use it, or the network makes up for a wall that is no longer there.
 */
export const INDOORS = `uniform highp float uWall, uOut; uniform highp vec3 uEdges[${ROWS}];
highp vec2 past(highp vec2 c) { // how far beyond that line, 0 inside of it; how much that counts
  if (uWall <= 0.) return vec2(0);
  highp float row = clamp((c.y * .5 + .5) * ${f(ROWS)} - .5, 0., ${f(ROWS - 1)});
  highp vec3 a = uEdges[int(row)], b = uEdges[min(int(row) + 1, ${ROWS - 1})], rim = a.x == 0. ? b : b.x == 0. ? a : mix(a, b, fract(row)); // 0: nothing known at this height
  highp float edge = max(rim.x - ${f(MARGIN)}, rim.y), far = c.x * uOut - edge + ${f(INSIDE)}, near = 0.;
  if (rim.x == 0. || far <= 0.) return vec2(0);
  for (int i = 0; i < ${LOOKS}; i++) {
    highp float in_ = ${f(CLOSE[0])} * (1. - float(i) / ${f(LOOKS - 1)});
    near = max(near, texture(uMaps, vec2((edge - in_) * uOut, c.y) * .5 + .5).a * smoothstep(${f(CLOSE[0])}, ${f(CLOSE[1])}, in_));
  }
  return vec2(far, near * uWall);
}
highp vec2 indoors(highp vec2 c) { highp vec2 p = past(c); return vec2(c.x - p.x * p.y * uOut, c.y); }
`;
/** behind: room() of room.js or null, share: how much of it counts, 0 to 1. */
export function outdoors(gl, at, behind, share) {
  gl.uniform1f(at.uWall, behind ? share : 0);
  if (behind) { gl.uniform1f(at.uOut, behind.far); gl.uniform3fv(at.uEdges, behind.rims); }
}

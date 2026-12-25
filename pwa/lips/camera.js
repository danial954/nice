// A phone held close sees a face as nobody else does: what is nearer looks bigger, the nose most of all.
// This draws the finished picture closer to how it looks from CAMERA.seen away. It is perspective, not a fault of the lens, so every
// place moves by its own distance. Think of a ball that grows out of the lens (the owner's idea): what it has swallowed is drawn on its
// skin and shrinks with every step, like a picture on a balloon that loses air. Near places go through more steps. The sum of all steps is
// simple: a place at a distance along its ray, and the lens moved back from it. That is moved().
//
// Held back on purpose: the ball stops before the rim of the face, and the strength has a limit. Background and outline stay where they are.
//
// Lengths are cm on a face of average size. `up` is how much nearer to the camera a place is than the middle of the head.

export const CAMERA = {
  focal: 0.75,         // focal length against the longer side of the picture: phones and laptops are between 0.69 and 0.8, no browser tells
  sensor: 4 / 3,       // no camera takes squarer pictures than this: if one arrives, something has been cut off
  seen: 100,           // the distance the face is shown from
  nearest: 14,         // no face is taken to be closer than this
  strongest: 26,       // from closer than this no more is taken away than from here: the rim of the face rests, and against it the middle would shrink
                       // too much. In the lens's own measure (cameraDistance()); with a ruler to the cheeks it is about 22
  sides: {             // two ways to treat the sides of the face. stop: the ball stops at this `up`. rim: how much face there must be around a place
                       // (the measure of `known`), from where it rests to where it moves in full
    held: { stop: 2, rim: [0.35, 0.85] },   // the ball stops between the cheeks and the rim of the face, the outline rests
    free: { stop: -2.5, rim: [0.1, 0.5] },  // the ball swallows the face up to the ears, what is beside it gives way
  },
  tilt: 5.5,           // degrees: the tracker sees every face lean back by this much, the chin 1 to 2 cm too far away (camera_check.py)
  level: 3,            // … around this height on the face
  eye: [0, -1, 0],     // the middle of the face, on the head
  half: 13,            // half a side of the depth map
  cells: 128,          // its cells per side
  range: 24,           // depths it can hold, from -range / 2 to range / 2
  sharp: 0.5,          // the depth of the face is evened out over this much …
  wide: 0.87,          // … and once more by this much, to tell how far inside the face a place is
  known: [0.02, 0.3],  // how much face there must be around a place for a depth of its own; further out the chin's counts
  oval: { mid: 0.2, half: [7, 9.5] }, // the face as an oval, height of its middle and half its size
  below: [0.45, 0.85], // which way is down, sideways to straight: under the chin is neck, it may move along …
  neck: 5,             // … and comes to rest after this, …
  beside: [3, 5.5],    // … or this far to the side, where a slim neck ends and the background begins
  turned: [30, 55],    // degrees: beyond, the nose is an outline itself and must not move
  room: [3.5, 6],      // from the middle of the face to the edge of the picture: with less, an eye is cut in half, and nothing is there to draw it with
  edge: 2,             // towards the edge of the picture everything comes to rest: behind it there is nothing to show
  net: 15,             // half a side of the part of the picture that may move
};

/** Focal length in pixels, for a picture of w x h. */
export const focalLength = (w, h) => CAMERA.focal * Math.max(w, h, Math.min(w, h) * CAMERA.sensor);

/** How far the camera is from the middle of the head; a cm of the face measures `scale` pixels. */
export const cameraDistance = (w, h, scale) => Math.max(CAMERA.nearest, focalLength(w, h) / scale + 1);

/** `up` as it really is, from the tracker's: `y` is the height on the face. */
export const upright = (up, y) => up + Math.tan(CAMERA.tilt * Math.PI / 180) * (CAMERA.level - y);

const rise = ([from, to], v) => { const t = Math.min(1, Math.max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };

/** How much of the correction is left on a head turned by so many degrees. */
export const turnShare = (yaw) => 1 - rise(CAMERA.turned, Math.abs(yaw));

/** … and on a face on its way out of a picture of w x h pixels. */
export const roomShare = ([x, y], w, h, scale) => rise(CAMERA.room, Math.min(x, w - x, y, h - y) / scale);

/**
 * Where a place of the picture (pixels) belongs once the ball has passed it. What it has not reached rests: the skin of the ball itself would
 * move in a picture taken from further away, most of all beside the middle of the picture, so that is taken off.
 * view: focal (pixels), middle (of the picture: there the lens looks), face (where the head is), centre (what everything shrinks towards), distance (cm),
 * stop (`up` at which the ball stops).
 */
export function moved([px, py], up, { focal, middle, face, centre, distance, stop }) {
  const ray = ([x, y]) => { const v = [(x - middle[0]) / focal, (y - middle[1]) / focal, 1], l = Math.hypot(...v); return v.map((c) => c / l); };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], from = Math.max(distance, CAMERA.strongest), seen = Math.max(CAMERA.seen, from);
  const d = ray([px, py]), way = ray(centre), size = (seen - stop) / (from - stop);
  const seenAt = (near) => { const q = d.map((v, k) => v * (from - near) + way[k] * (seen - from)); return [q[0] / q[2] * focal * size, q[1] / q[2] * focal * size]; };
  const to = seenAt(Math.max(distance - (distance - up) / dot(d, ray(face)), stop)), skin = seenAt(stop);
  return [px + to[0] - skin[0], py + to[1] - skin[1]];
}

// ---------------------------------------------------------------- shaders

const n = (v) => v.toFixed(4), v2 = (v) => `vec2(${v.map(n).join(', ')})`, step = (v) => v.map(n).join(', ');

/** Depth of the landmarks. The nearest wins (blending MAX); g = 1 where there is face. */
export const DEPTH_VS = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uLandmarks;
uniform vec3 uAt;   // origin of the head, frame pixels
uniform vec3 uHigh; // the head's axis that points up
uniform vec2 uFace; // middle of the map, frame pixels
uniform float uCm;
out float vUp;
void main() {
  vec3 p = texelFetch(uLandmarks, ivec2(gl_VertexID & 31, gl_VertexID >> 5), 0).xyz, off = (p - uAt) / uCm;
  vUp = -off.z + ${n(Math.tan(CAMERA.tilt * Math.PI / 180))} * (${n(CAMERA.level)} - dot(off, uHigh)); // upright() above
  gl_Position = vec4((p.xy - uFace) / uCm / ${n(CAMERA.half)}, 0.0, 1.0);
}`;
export const DEPTH_FS = `#version 300 es
precision highp float;
in float vUp;
out vec4 color;
void main() { color = vec4(clamp(vUp / ${n(CAMERA.range)} + 0.5, 0.0, 1.0), 1.0, 0.0, 1.0); }`;

/** Evens the map out along one line. r: depth times share of face, g: share of face. */
export const EVEN_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uStep;   // from one sample to the next
uniform float uFall;  // samples in one standard deviation
uniform bool uRaw;    // fresh from DEPTH_FS: nothing is known outside the face
uniform float uMiddle; // stands for no depth
in vec2 vUv;
out vec4 color;
void main() {
  vec2 sum = vec2(0.0);
  float all = 0.0;
  for (int i = -8; i <= 8; i++) {
    float k = exp(-0.5 * float(i * i) / (uFall * uFall));
    vec2 c = texture(uTex, vUv + float(i) * uStep).rg;
    sum += k * vec2(!uRaw ? c.r - uMiddle : c.g < 0.5 ? 0.0 : c.r - 0.5, c.g);
    all += k;
  }
  color = vec4(sum.x / all + uMiddle, sum.y / all, 0.0, 1.0);
}`;

/** The net that carries the finished picture; its squares are smallest at the nose. */
export const farVS = (grid) => `#version 300 es
precision highp float;
uniform sampler2D uSharp, uWide;
uniform vec3 uAt, uSide, uHigh; // the head: origin and two of its axes
uniform vec2 uFace, uCentre, uSize, uFlip, uRim;
uniform float uCm, uFocal, uDistance, uShare, uChin, uMiddle, uStop;
out vec2 vUv;
vec3 ray(vec2 p) { return normalize(vec3((p - 0.5 * uSize) / uFocal, 1.0)); }
vec2 moved(vec2 p, float up) { // moved() above
  float from = max(uDistance, ${n(CAMERA.strongest)}), seen = max(${n(CAMERA.seen)}, from);
  vec3 d = ray(p);
  vec3 way = ray(uCentre) * (seen - from), skin = d * (from - uStop) + way;
  vec3 to = d * (from - max(uDistance - (uDistance - up) / dot(d, ray(uFace)), uStop)) + way;
  return p + (to.xy / to.z - skin.xy / skin.z) * uFocal * (seen - uStop) / (from - uStop);
}
void main() {
  vec2 c = vec2(gl_VertexID % ${grid + 1}, gl_VertexID / ${grid + 1}) / ${n(grid / 2)} - 1.0;
  vec2 q = c * (0.55 + 0.45 * c * c) * ${n(CAMERA.net)}, p = uFace + q * uCm, at = q / ${n(2 * CAMERA.half)} + 0.5;
  vec2 sharp = textureLod(uSharp, at, 0.0).rg, wide = textureLod(uWide, at, 0.0).rg;
  float up = ${n(CAMERA.range)} * mix((wide.r - uMiddle) / max(wide.g, 0.01), (sharp.r - uMiddle) / max(sharp.g, 0.01), smoothstep(${step(CAMERA.known)}, sharp.g));
  up = mix(uChin, up, smoothstep(${step(CAMERA.known)}, wide.g));
  vec2 off = (p - uAt.xy) / uCm, oval = (vec2(dot(off, uSide.xy), dot(off, uHigh.xy)) - vec2(0.0, ${n(CAMERA.oval.mid)})) / ${v2(CAMERA.oval.half)};
  float out_ = length(oval), down = smoothstep(${step(CAMERA.below)}, -oval.y / max(out_, 0.001)) * (1.0 - smoothstep(${step(CAMERA.beside)}, abs(dot(off, uSide.xy))));
  float neck = 1.0 - smoothstep(0.0, ${n(CAMERA.neck)}, (out_ - 1.0) * ${n(CAMERA.oval.half[1])});
  vec2 rest = smoothstep(0.0, ${n(CAMERA.edge)}, min(p, uSize - p) / uCm);
  p += (moved(p, up) - p) * mix(smoothstep(uRim.x, uRim.y, wide.g), neck, down) * uShare * rest;
  vUv = (uFace + q * uCm) / uSize;
  gl_Position = vec4((p / uSize * 2.0 - 1.0) * uFlip, 0.0, 1.0);
}`;

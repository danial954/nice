// A phone held at 25 cm sees a face as nobody else does: what is nearer looks bigger, so the nose grows and the ears shrink.
// This draws the finished picture as it would look from CAMERA.seen away. It is perspective, not a fault of the lens, so every place
// moves by its own depth: the person's landmarks where the face is, a smooth skull behind them.
//
// Lengths are cm on a face of average size. `up` is how much nearer to the camera a place is than the middle of the head.

export const CAMERA = {
  focal: 0.75,         // focal length against the longer side of the picture: phones and laptops are between 0.69 and 0.8, no browser tells
  sensor: 4 / 3,       // no camera takes squarer pictures than this: if one arrives, something has been cut off
  seen: 100,           // the distance the face is shown from
  nearest: 20,         // no face is taken to be closer than this
  half: 13,            // half a side of the depth map
  cells: 128,          // its cells per side
  range: 16,           // depths it can hold, from -range / 2 to range / 2 off the skull
  sharp: 0.5,          // the depth of the face is evened out over this much …
  wide: 0.87,          // … and once more by this much for the rim, where a step would tear the ears and the jaw
  rim: [0.6, 0.95],    // how much face there is around a place for the wide one, for the sharp one
  carry: 1.2,          // how strongly the depth of the rim is carried on beyond it
  net: 25.5,           // half a side of the part of the picture that may move
  edge: 4,             // towards the edge of the picture everything comes to rest: behind it there is nothing to show
  fade: [1.15, 2.15],  // the skull's outline is 1: from here to there the background comes to rest
  skull: { mid: [0, 0.5, -2.5], half: [7.2, 11.5, 8.5], round: 0.3 },
  eye: [0, -1, 0],     // the camera goes back along the line through this place of the head
};

/** How far the camera is from the middle of the head, in a picture of w x h pixels in which a cm of the face measures `scale` pixels. */
export const cameraDistance = (w, h, scale) => Math.max(CAMERA.nearest, CAMERA.focal * Math.max(w, h, Math.min(w, h) * CAMERA.sensor) / scale + 1);

/** How much smaller a place is seen from CAMERA.seen than from `distance`; the outline of the head (up = 0) keeps its size. */
export function shrink(up, distance) {
  const far = Math.max(CAMERA.seen, distance);
  return (distance - up) / distance * far / (far - up);
}

/** Depth of the skull at a place of the picture (cm from the head's origin; x, y, z: the head's axes in the picture), and how far out that is: 1 = outline. */
export function skullAt([px, py], x, y, z) {
  const { mid, half, round } = CAMERA.skull, axes = [x, y, z];
  const from = axes.map((a, q) => (px * a[0] + py * a[1] - mid[q]) / half[q]), way = axes.map((a, q) => -a[2] / half[q]);
  const a = way.reduce((s, v) => s + v * v, 0), b = way.reduce((s, v, q) => s + v * from[q], 0), c = from.reduce((s, v) => s + v * v, 0);
  const out = Math.sqrt(Math.max(c - b * b / a, 0)), into = 1 - out * out, soft = 0.5 * (into + Math.sqrt(into * into + round)); // no kink at the outline
  return { up: (Math.sqrt(soft * a) - b) / a, out };
}

// ---------------------------------------------------------------- shaders

const n = (v) => v.toFixed(4), v3 = (v) => `vec3(${v.map(n).join(', ')})`;
const SKULL_GLSL = `
vec2 skull(vec2 p, mat3 head) { // skullAt() above
  vec3 from = (vec3(p, 0.0) * head - ${v3(CAMERA.skull.mid)}) / ${v3(CAMERA.skull.half)}, way = (vec3(0.0, 0.0, -1.0) * head) / ${v3(CAMERA.skull.half)};
  float a = dot(way, way), b = dot(way, from), out_ = sqrt(max(dot(from, from) - b * b / a, 0.0)), into = 1.0 - out_ * out_;
  return vec2((sqrt(0.5 * (into + sqrt(into * into + ${n(CAMERA.skull.round)})) * a) - b) / a, out_);
}`;

/** Depth of the landmarks off the skull. The nearest wins (blending MAX); g = 1 where there is face. */
export const DEPTH_VS = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uLandmarks;
uniform vec3 uAt;   // origin of the head, frame pixels
uniform vec2 uMid;  // middle of the map, frame pixels
uniform float uCm;
out vec3 vPlace;    // cm from the origin; z: towards the camera
void main() {
  vec3 p = texelFetch(uLandmarks, ivec2(gl_VertexID & 31, gl_VertexID >> 5), 0).xyz;
  vPlace = vec3(p.xy - uAt.xy, uAt.z - p.z) / uCm;
  gl_Position = vec4((p.xy - uMid) / uCm / ${n(CAMERA.half)}, 0.0, 1.0);
}`;
export const DEPTH_FS = `#version 300 es
precision highp float;
uniform mat3 uHead;
in vec3 vPlace;
out vec4 color;
${SKULL_GLSL}
void main() {
  float up = (vPlace.z - skull(vPlace.xy, uHead).x) / ${n(CAMERA.range)};
  if (up < -0.5) discard; // the far cheek of a turned head, hidden behind the skull
  color = vec4(up + 0.5, 1.0, 0.0, 1.0);
}`;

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
uniform mat3 uHead;
uniform vec3 uAt;
uniform vec2 uMid, uSize, uFlip;
uniform float uCm, uDistance, uSeen, uShare, uMiddle;
out vec2 vUv;
${SKULL_GLSL}
void main() {
  vec2 c = vec2(gl_VertexID % ${grid + 1}, gl_VertexID / ${grid + 1}) / ${n(grid / 2)} - 1.0;
  vec2 q = c * (0.55 + 0.45 * c * c) * ${n(CAMERA.net)}, p = uMid + q * uCm, at = q / ${n(2 * CAMERA.half)} + 0.5;
  vec2 head = skull((p - uAt.xy) / uCm, uHead), sharp = textureLod(uSharp, at, 0.0).rg, wide = textureLod(uWide, at, 0.0).rg;
  float face = smoothstep(${n(CAMERA.rim[0])}, ${n(CAMERA.rim[1])}, wide.g);
  float up = head.x + ${n(CAMERA.range)} * mix((wide.r - uMiddle) * ${n(CAMERA.carry)}, (sharp.r - uMiddle) / max(sharp.g, 0.05), face);
  float size = (uDistance - up) / uDistance * uSeen / (uSeen - up); // shrink() above
  size = mix(1.0, size, uShare * (1.0 - smoothstep(${n(CAMERA.fade[0])}, ${n(CAMERA.fade[1])}, head.y)));
  vec2 rest = smoothstep(0.0, ${n(CAMERA.edge)}, min(p, uSize - p) / uCm);
  vUv = p / uSize;
  gl_Position = vec4(((p + (p - uMid) * (size - 1.0) * rest) / uSize * 2.0 - 1.0) * uFlip, 0.0, 1.0);
}`;

// Lens engine: one camera frame + its own 478 face landmarks -> the same frame with fuller lips, cheeks, a stronger chin and jawline, filled temples, lifted brows and upper eyelids.
//
// Runs in a worker or on the page. No library: WebGL2 with GLSL ES 3.00, the dialect of OpenGL ES 3,
// so the Android app can reuse the shaders and patch.bin as they are.
//
// How a frame is drawn
//   1. The untouched frame fills the canvas.
//   2. patch.bin (15k triangles glued to the landmarks) redraws the area around the mouth. Texture
//      coordinates are the undisplaced positions, so landmark noise is invisible wherever filler adds nothing.
//   3. Filler = growth of the red lip up/down plus a push out of the face, both in the face's own 3D frame.
//      How much is style- and person-dependent: see growth().
//   4. Light: the scene light is measured on the person's own skin and applied to the change of slope.
//   5. Chin, cheeks, jaw and brows come before the lips: a few places of injection (chin.js, cheek.js, jaw.js; slim.js and buccal.js, where volume is taken away; temple.js; brow.js, where the skin only slides) push the face and what is seen around it, smoothly,
//      in a copy of the frame; the lips are then drawn from that copy with their landmarks moved along.
//   6. The upper eyelids (lid.js) come before all of this, in a copy of their own: their crease is looked for in the picture and moved up. The shade under the eyes (hollow.js)
//      and in the folds from nose to mouth (fold.js) gets lighter in the same copy.

import { CHIN_SITES, chinHeight, chinSites, chinWish } from './chin.js';
import { CHEEK_SITES, GLEAM, NOSE_ROWS, RELIEF, besideNose, cheekShares, cheekSites, cheekWidth, cheekWish, noseOutline, reliefLight } from './cheek.js';
import { JAW_EDGES, JAW_SITES, NECK, SHADE, TINT, jawEdges, jawSeen, jawSites, jawWish } from './jaw.js';
import { SLIM_SITES, slimSites, slimWish } from './slim.js';
import { BUCCAL_SITES, buccalSites, buccalWish } from './buccal.js';
import { TEMPLE, TEMPLE_SITES, templeSites, templeTilt, templeWish } from './temple.js';
import { BROW_SITES, browForm, browLift, browSeen, browShares, browSites, browWish } from './brow.js';
import { COLS, FLAT_FS, LID_FS, LID_VS, STRIP, STRIP_T, T as LID_T, atRest, findCrease, lidOpen, lidPlan, lidSeen, lidShape, lidWish } from './lid.js';
import { FAINT, HOLLOW_FS, HOLLOW_VS, NET, PATCH, findHollow, hollowClear, hollowDepth, hollowFill, hollowNet, hollowSeen, netTriangles, settle } from './hollow.js';
import { FAINT_FOLD, LET_GO, findFold, foldFill, foldLight, foldNet, foldSeen, follow } from './fold.js';
import { CAMERA, DEPTH_FS, DEPTH_VS, EVEN_FS, cameraDistance, farVS, focalLength, moved, roomShare, turnShare, upright } from './camera.js';
import { MEDIUM, pictureShare } from './sites.js';

const SKIN = 0.62; // skin brightness the lipstick colours are chosen for
const STILL_LIGHT = 5; // frames between two light measurements
const PROBE = 48; // the light probe reads a PROBE x PROBE picture of the face
const LIP = 11; // landmarks along each lip line
const EDGE = [192, 134]; // picture of the mouth in which the true lip line is looked for
const STEPS = Array.from({ length: 29 }, (_, i) => 0.3 + i * 0.05); // from inside the lip (0 = mouth line, 1 = landmark line) out to the skin

const NET_CM = 12 / 44; // side of a square of the net that moves the picture
const GRID = 80;        // most squares per side
const CHIN_TIP = 152;  // landmark
const ABOVE_LIPS = 0;  // cm, canonical face: the lip patch ends below the tip of the nose
const LID_S = 0.35;     // seconds in which a crease found at another height is taken over
const AWAY_S = 0.15;    // seconds in which the camera moves back (camera.js)

const vec = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
};

// ---------------------------------------------------------------- shaders

const FULL_VS = `#version 300 es
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.9999, 1.0);
}`;

const COPY_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uRect;   // part of the texture to show: x, y, width, height
in vec2 vUv;
out vec4 color;
void main() { color = texture(uTex, uRect.xy + vUv * uRect.zw); }`;

const BLUR_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uStep;
in vec2 vUv;
out vec4 color;
void main() {
  // 13-tap Gaussian in 7 bilinear fetches
  color = texture(uTex, vUv) * 0.1964825501511404
    + (texture(uTex, vUv + uStep * 1.411764705882353) + texture(uTex, vUv - uStep * 1.411764705882353)) * 0.2969069646728344
    + (texture(uTex, vUv + uStep * 3.2941176470588234) + texture(uTex, vUv - uStep * 3.2941176470588234)) * 0.09447039785044732
    + (texture(uTex, vUv + uStep * 5.176470588235294) + texture(uTex, vUv - uStep * 5.176470588235294)) * 0.010381362401148057;
}`;

const LIP_VS = `#version 300 es
precision highp float;
precision highp sampler2D;
layout(location = 0) in vec3 aBary;
layout(location = 1) in vec4 aField;   // u along the mouth, growth up, growth low, forward push
layout(location = 2) in vec2 aEdge;    // signed distance (cm) into the upper / lower red lip
layout(location = 3) in vec3 aNormal;
layout(location = 4) in vec2 aSlope;   // slope of the forward push, per cm
layout(location = 5) in uvec3 aIndex;
uniform sampler2D uLandmarks;          // 478 landmarks in frame pixels
uniform vec2 uSize;
uniform vec3 uUp[${LIP}], uLow[${LIP}]; // growth of each lip along the mouth, frame pixels
uniform float uPush[${LIP}], uPushLow[${LIP}]; // forward push along the mouth, cm
uniform mat3 uHead;                    // columns: the face's x, y, z axes in frame space
uniform float uCm;                     // frame pixels per centimetre of the face
uniform vec2 uCentre;
uniform vec2 uFlip;
out vec2 vUv;
out vec2 vEdge;
out vec3 vN0, vN1;
out float vPush;
out float vU;
out float vShare;
out float vSide;
vec3 mark(uint i) { return texelFetch(uLandmarks, ivec2(int(i) & 31, int(i) >> 5), 0).xyz; }
void main() {
  vec3 p = mark(aIndex.x) * aBary.x + mark(aIndex.y) * aBary.y + mark(aIndex.z) * aBary.z;
  float s = clamp((aField.x + 1.0) * 0.5, 0.0, 1.0) * float(${LIP - 1});
  int i = int(min(floor(s), float(${LIP - 2})));
  float f = s - float(i);
  // a smooth curve through the values at the landmarks (Catmull-Rom): large growth would show every corner
  int h = max(i - 1, 0), j = i + 1, k = min(i + 2, ${LIP - 1});
  float f2 = f * f, f3 = f2 * f;
  vec4 w = 0.5 * vec4(2.0 * f2 - f3 - f, 3.0 * f3 - 5.0 * f2 + 2.0, 4.0 * f2 - 3.0 * f3 + f, f3 - f2);
  vec3 grow = (uUp[h] * w.x + uUp[i] * w.y + uUp[j] * w.z + uUp[k] * w.w) * aField.y + (uLow[h] * w.x + uLow[i] * w.y + uLow[j] * w.z + uLow[k] * w.w) * aField.z;
  vSide = smoothstep(-0.12, 0.12, aEdge.x - aEdge.y); // 1: belongs to the upper lip, 0: to the lower one
  float push = mix(uPushLow[h] * w.x + uPushLow[i] * w.y + uPushLow[j] * w.z + uPushLow[k] * w.w, uPush[h] * w.x + uPush[i] * w.y + uPush[j] * w.z + uPush[k] * w.w, vSide);
  vec3 q = p + grow + uHead[2] * (aField.w * push * uCm);
  vUv = p.xy / uSize;
  vEdge = aEdge;
  vPush = aField.w * push;
  vU = aField.x;
  vShare = max(aField.y, aField.z);
  vN0 = uHead * aNormal;
  vN1 = uHead * normalize(aNormal + vec3(-aSlope * push, 0.0));
  gl_Position = vec4((q.xy / uSize * 2.0 - 1.0) * uFlip, clamp((q.z - uCentre.x) / uCentre.y, -0.98, 0.98), 1.0);
}`;

const LIP_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex, uSoft;
uniform vec4 uRegion;     // mouth region in texture space: x, y, width, height
uniform vec4 uLight;      // measured light: brightness = w + dot(xyz, normal)
uniform vec4 uLook;       // -, gloss, redness, shadow
uniform vec3 uShade;      // lipstick: its colour where the lip has its usual brightness
uniform vec4 uStick;      // make-up: cover, own shine kept, gloss, contour
uniform mat3 uHead;
uniform vec2 uAmount;     // strength of the look on the upper / lower lip
uniform vec2 uCalm;       // how much stretched fine texture is taken back there
uniform float uTexel;     // edge softness, cm
uniform vec3 uSkin, uLipColor;
uniform int uDebug;
uniform float uClosed;    // 1: the lips touch
in vec2 vUv;
in vec2 vEdge;
in vec3 vN0, vN1;
in float vPush;
in float vU;
in float vShare;           // 0 at the mouth line, 1 at the outer line
in float vSide;
out vec4 color;
const vec3 LUMA = vec3(0.299, 0.587, 0.114);
float shade(vec3 n) { return max(uLight.w + dot(uLight.xyz, normalize(n)), 0.08); }
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  vec3 soft = texture(uSoft, (vUv - uRegion.xy) / uRegion.zw).rgb;
  float up = smoothstep(-uTexel, uTexel * 1.4, vEdge.x), low = smoothstep(-uTexel, uTexel * 1.4, vEdge.y);
  // closed mouth: no dip between the lips, or a thin line of the untouched picture shows where they meet
  float middle = smoothstep(-0.45, -0.35, max(vEdge.x, vEdge.y)), inner = (1.0 - smoothstep(0.12, 0.42, vShare)) * middle;
  float seam = uClosed * inner * (1.0 - smoothstep(0.7, 0.92, abs(vU)));
  float lip = max(max(up, low), seam);

  // where the picture itself says "skin", hold the lip look back: landmarks can be a pixel or two off
  vec3 axis = uLipColor / dot(uLipColor, LUMA) - uSkin / dot(uSkin, LUMA);
  vec3 here = soft * 0.5 + c * 0.5;
  float along = dot(here / max(dot(here, LUMA), 0.02) - uSkin / dot(uSkin, LUMA), axis) / max(dot(axis, axis), 1e-4);
  float look = lip * mix(0.35, 1.0, smoothstep(0.1, 0.6, along));

  float amount = mix(uAmount.y, uAmount.x, vSide), calm = mix(uCalm.y, uCalm.x, vSide) * lip;
  // lines and spots of a stretched lip would grow long with it: they step back as it grows
  c = mix(c, soft + (c - soft) * 0.35, calm);
  float l = dot(c, LUMA), base = dot(soft, LUMA), fine = l - base;
  // fuller, stretched lips: stronger wet highlights, slightly deeper creases
  float target = l + look * amount * (max(fine, 0.0) * uLook.y + min(fine, 0.0) * 0.22) * (1.0 - 0.7 * calm);
  // the new shape under the person's own light
  float ratio = clamp(shade(vN1) / shade(vN0), 0.78, 1.24);
  ratio = mix(ratio, 1.0, (1.0 - smoothstep(0.02, 0.25, vShare)) * middle); // fades out to the mouth line; teeth keep their light
  target *= mix(1.0, ratio, 0.85 * clamp(max(lip, vPush * 6.0), 0.0, 1.0));
  // the fuller lower lip shades the skin right below it
  float below = -vEdge.y;
  float shadow = smoothstep(0.0, 0.10, below) * (1.0 - smoothstep(0.12, 0.62, below)) * (1.0 - up) * step(vEdge.x, vEdge.y) * (1.0 - inner);
  target *= 1.0 - uLook.w * amount * shadow * clamp(vPush * 9.0 + 0.25, 0.0, 1.0);
  vec3 chroma = c - l;
  chroma *= 1.0 + look * amount * uLook.z;
  vec3 outc = target + chroma * (target / max(l, 0.02));
  // Where make-up holds. The lines of the lip decide, not the look of each pixel: a cover that hangs on small differences blinks.
  // At the mouth line it reaches a little past the line, which is only known to a pixel or two; there, with an open mouth, what clearly
  // is no lip stays bare: teeth (paler than lip and skin) and the dark behind them.
  float corner = 1.0 - smoothstep(0.96, 1.0, abs(vU));
  float brink = corner * smoothstep(mix(-0.09, -0.16, uClosed), mix(-0.03, -0.07, uClosed), max(vEdge.x, vEdge.y)) * (1.0 - smoothstep(0.35, 0.7, vShare)); // not on the skin beyond the lip
  float bright = dot(here, LUMA) / max(dot(uLipColor, LUMA), 0.05), pale = (1.0 - smoothstep(-0.3, 0.3, along)) * smoothstep(0.6, 0.9, bright);
  float bare = max(pale * (1.0 - uClosed), 1.0 - smoothstep(0.16, 0.42, bright)) * (1.0 - smoothstep(0.35, 0.7, vShare));
  float own = max(lip * mix(0.7, 1.0, smoothstep(-0.3, 0.45, along)), brink) * (1.0 - bare);
  if (uStick.x > 0.0) {
    // Lipstick: one colour under the light that falls on the lip (the blurred brightness), with little of the lip's own texture left.
    float light = max(base + (target - l) + fine * mix(1.0 - 0.75 * uStick.x, 1.0, inner * corner * step(fine, 0.0)), 0.0) / max(dot(uLipColor, LUMA), 0.05);
    vec3 paint = uShade * pow(light, 0.85) + uStick.y * (max(fine, 0.0) * 1.2 + 0.12 * smoothstep(1.05, 1.6, light));
    outc = mix(outc, paint, uStick.x * own);
  }
  if (uStick.z + uStick.w > 0.0) {
    float across = clamp(vShare, 0.0, 1.0), side = abs(vU), level = dot(uSkin, LUMA);
    // contour: darker towards the outer line and the corners, lighter on the body of the lip
    float rim = 0.55 * smoothstep(0.55, 1.0, across) + 0.6 * smoothstep(0.35, 0.95, side), body = (1.0 - smoothstep(0.0, 0.62, side)) * smoothstep(0.08, 0.38, across) * (1.0 - smoothstep(0.5, 0.85, across));
    outc *= 1.0 + uStick.w * own * (0.20 * body - vec3(0.30, 0.47, 0.44) * min(rim, 1.0)); // the shade stays warm, not grey
    // gloss: a lip is a roll, so its normal turns from the mouth line to the outer line; creases break the highlight
    vec3 n = normalize(normalize(vN1) + uHead[1] * (vSide > 0.5 ? 1.0 : -1.0) * 1.5 * (across - 0.5));
    vec3 toLight = normalize(uLight.xyz * 1.2 + vec3(0.0, -0.32, -0.75));
    float hit = max(dot(n, normalize(toLight + vec3(0.0, 0.0, -1.0))), 0.0);
    float shine = (0.16 * pow(hit, 14.0) + 0.55 * pow(hit, 110.0)) * clamp(1.0 + fine * 14.0, 0.25, 1.8) * (1.0 - smoothstep(0.55, 0.9, side));
    outc += uStick.z * own * shine * level * smoothstep(0.06, 0.22, across) * (1.0 - smoothstep(0.74, 0.96, across));
  }
  if (uDebug == 1) { color = vec4(vec3(look), 1.0); return; }
  if (uDebug == 2) { color = vec4(vec3(ratio * 0.5), 1.0); return; }
  if (uDebug == 3) { color = vec4(vec3(shadow), 1.0); return; }
  if (uDebug == 4) { // the lip-shaped bands that open by different amounts (BODY = 0.7 in build_patch.py)
    float t = vShare;
    for (int i = 0; i < 6; i++) t -= (t + 0.7 * (t * t * (3.0 - 2.0 * t) - t) - vShare) / (0.3 + 4.2 * t * (1.0 - t));
    float n = floor(clamp(t, 0.0, 0.999) * 6.0);
    vec3 tint = mod(n, 2.0) < 0.5 ? vec3(0.1, 0.75, 0.95) : vec3(1.0, 0.85, 0.2);
    color = vec4(mix(outc, tint, 0.5 * max(up, low)), 1.0);
    return;
  }
  color = vec4(outc, 1.0);
}`;

/** What the injection sites do to a place of the picture. LipEngine.shift() is the same in JavaScript. */
const LIT = CHIN_SITES + CHEEK_SITES + JAW_SITES + SLIM_SITES + BUCCAL_SITES + TEMPLE_SITES, SITES = LIT + BROW_SITES; // the brows come last: they change no light
const SITES_GLSL = `
uniform highp int uCount;             // sites in use
uniform vec3 uMid[${SITES}];    // injection sites, frame pixels; z: the side of the nose it belongs to (-1, 1), 0: none; -2, 2: a temple. In one, as phones need not have room for more than 224 vectors
uniform vec3 uMove[${SITES}];   // how far each one moves the picture (pixels), and how much it comes closer (share of the distance)
uniform vec4 uReach[${SITES}];  // how far each one reaches, cm: sideways, up, down, forward and back
uniform vec3 uAcross, uAlong;   // the nose in the picture: cm beside its middle, share of its length
uniform vec4 uEdge[${NOSE_ROWS}];       // cm to its outline on both sides, and from there to where the cheeks have their full share
uniform vec2 uPart[${NOSE_ROWS}];       // what that share is on both sides, cheekShares()
uniform vec2 uTilt[2];          // how steep the skin of both temples goes away from the camera, templeTilt()
uniform mat3 uHead;
uniform float uCm;
uniform vec2 uSize;
vec3 reach(vec3 d, vec4 r) { return vec3(r.x, mix(r.z, r.y, smoothstep(-0.6, 0.6, d.y)), r.w); }
/** What the cheeks of both sides may do here: nothing on the nose. */
vec2 clear(vec2 g) {
  float s = dot(g, uAcross.xy) - uAcross.z, t = clamp(dot(g, uAlong.xy) - uAlong.z, 0.0, 1.0) * ${NOSE_ROWS - 1}.0;
  int r = min(int(t), ${NOSE_ROWS - 2});
  vec4 edge = mix(uEdge[r], uEdge[r + 1], t - float(r));
  return smoothstep(vec2(0.0), edge.zw, vec2(-s, s) - edge.xy) * mix(uPart[r], uPart[r + 1], t - float(r));
}
float beside(int i, vec2 cheeks) { return abs(uMid[i].z) != 1.0 ? 1.0 : uMid[i].z < 0.0 ? cheeks.x : cheeks.y; }
vec2 shift(vec2 g) {
  vec2 sum = vec2(0.0), cheeks = clear(g);
  for (int i = 0; i < uCount; i++) {
    vec2 v = g - uMid[i].xy;
    vec3 d = vec3(v, abs(uMid[i].z) == 2.0 ? dot(v, uTilt[uMid[i].z < 0.0 ? 0 : 1]) : 0.0) * uHead / uCm; // the picture is a plane through the site; at the temples it leans like the skin
    vec3 q = d / reach(d, uReach[i]);
    sum += beside(i, cheeks) * exp(-dot(q, q)) * (uMove[i].xy + (g - uSize * 0.5) * uMove[i].z);
  }
  return sum;
}`;

/** The shade a jaw that stands out further throws on the neck. shadeAt() in jaw.js is the same for one edge. */
const UNDER_GLSL = `
uniform int uEdges;
uniform vec4 uJaw[${JAW_EDGES}];   // places on the edge of the jaw, frame pixels, and the direction down from it (length 1 cm)
uniform float uDark[${JAW_EDGES}]; // share of the light lost there
uniform vec3 uNeck;             // across the neck: cm from its middle
float under(vec2 g) {
  float lost = 0.0;
  for (int i = 0; i < uEdges; i++) {
    vec2 v = g - uJaw[i].xy;
    float d = dot(v, uJaw[i].zw), t = dot(v, vec2(-uJaw[i].w, uJaw[i].z)) / ${SHADE.long.toFixed(2)}, e = max(d, 0.0) / ${SHADE.deep.toFixed(2)};
    lost += uDark[i] * exp(-t * t - e * e) * smoothstep(${SHADE.from}, ${SHADE.to}, d);
  }
  return 1.0 - lost * (1.0 - smoothstep(${NECK.in.toFixed(1)}, ${NECK.out.toFixed(1)}, abs(dot(g, uNeck.xy) - uNeck.z)));
}`;

const SHADE_TINT = `vec3(${TINT.map((v) => v.toFixed(2)).join(', ')})`;
const UNDER_TINT = `pow(vec3(vUnder), ${SHADE_TINT})`;

const NET_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
in vec2 vUv;
in float vUnder;
out vec4 color;
void main() { color = vec4(texture(uTex, vUv).rgb * ${UNDER_TINT}, 1.0); }`;

const NET_VS = `#version 300 es
precision highp float;
uniform vec4 uBox;  // the part of the picture that may move: x, y, width, height, pixels
uniform int uGrid;  // squares along each side
${SITES_GLSL}
${UNDER_GLSL}
out vec2 vUv;
out float vUnder;
void main() {
  vec2 c = min(vec2(gl_VertexID % ${GRID + 1}, gl_VertexID / ${GRID + 1}), float(uGrid));
  vec2 p = uBox.xy + uBox.zw * c / float(uGrid);
  vec2 rim = min(c, float(uGrid) - c) / 4.0; // nothing moves at the edge of the net
  vec2 q = p + shift(p) * smoothstep(0.0, 1.0, min(rim.x, rim.y));
  vUv = p / uSize;
  vUnder = under(p);
  gl_Position = vec4(q / uSize * 2.0 - 1.0, 0.0, 1.0);
}`;

const SKIN_VS = `#version 300 es
precision highp float;
precision highp sampler2D;
layout(location = 0) in vec3 aBary;
layout(location = 1) in vec3 aOffset; // cm in the head's frame: the strip under the jaw hangs on the jaw landmarks
layout(location = 2) in vec3 aNormal;
layout(location = 3) in uvec3 aIndex;
layout(location = 4) in vec2 aLight;  // less towards the rim of the patch: for all areas but the temples, and for them
uniform sampler2D uLandmarks;
uniform vec3 uAt;                     // origin of the head, frame pixels
${SITES_GLSL}
${UNDER_GLSL}
out vec2 vUv;
out float vUnder;
out vec3 vPlace, vNormal;             // in the head's frame, cm
out vec2 vLight;
vec3 mark(uint i) { return texelFetch(uLandmarks, ivec2(int(i) & 31, int(i) >> 5), 0).xyz; }
void main() {
  vec3 p = mark(aIndex.x) * aBary.x + mark(aIndex.y) * aBary.y + mark(aIndex.z) * aBary.z + uHead * aOffset * uCm;
  vPlace = (p - uAt) * uHead / uCm;
  vNormal = aNormal;
  vLight = aLight;
  vUnder = under(p.xy);
  vUv = p.xy / uSize;
  gl_Position = vec4((p.xy + shift(p.xy)) / uSize * 2.0 - 1.0, 0.0, 1.0);
}`;

const limit = ({ bright, dark }) => `vec2(${bright.toFixed(2)}, ${dark.toFixed(2)})`;
const SKIN_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uLight;
uniform vec4 uRelief; // the same light as strong as it shapes the cheeks, reliefLight()
uniform vec3 uSpot[${LIT}]; // the sites in the head's frame, cm
uniform vec3 uGive[${LIT}]; // what they add, cm
uniform int uLit;               // sites that change the light
uniform vec2 uSure;             // less on a head turned far: the patch then hangs a centimetre over the wall behind. y: on the cheek towards the camera, far from any wall
uniform int uDebug;
${SITES_GLSL}
in vec2 vUv;
in vec3 vPlace, vNormal;
in vec2 vLight;
in float vUnder;
out vec4 color;
float shade(vec4 light, vec3 n) { return max(light.w + dot(light.xyz, normalize(uHead * n)), 0.08); }
/** How much brighter skin gets that turns from n to k. limit: what one place gains and loses at most */
float relief(vec3 k, vec3 n, vec2 limit, float sure) {
  float more = shade(uRelief, k) / shade(uRelief, n) - 1.0, most = more > 0.0 ? limit.x : limit.y;
  return 1.0 + most * tanh(more / most) * sure; // levels off: skin that is much fuller must not look painted
}
float gleams(vec3 way, vec3 n) { return pow(max(dot(way, normalize(uHead * n)), 0.0), ${GLEAM.narrow.toFixed(1)}); }
void main() {
  vec3 n = normalize(vNormal), m = n, k = n, t = n;
  if ((uHead * n).z > 0.0) discard;                        // the far side of the head, behind what is seen
  vec2 cheeks = clear(vUv * uSize);
  for (int i = 0; i < uLit; i++) {
    vec3 d = vPlace - uSpot[i], r = reach(d, uReach[i]), q = d / r;
    vec3 slope = 2.0 * q / r * exp(-dot(q, q)) * dot(uGive[i], n); // the new slope
    if (uMid[i].z == 0.0) m += slope; else if (abs(uMid[i].z) == 2.0) t += slope - n * dot(slope, n); else k += beside(i, cheeks) * slope;
  }
  float facing = smoothstep(0.05, 0.4, -(uHead * n).z);    // at the outline the landmarks are only guesses
  float ratio = 1.0 + (clamp(shade(uLight, m) / shade(uLight, n), 0.7, 1.3) - 1.0) * facing * uSure.x * vLight.x;
  float turned = (uHead * vec3(sign(vPlace.x), 0.0, 0.0)).z, away = ${RELIEF.turned.toFixed(2)} * max(turned, 0.0); // above 0: the cheek turned from the camera, its rim hangs over the wall behind
  float sure = facing * mix(uSure.x, uSure.y, smoothstep(0.2, 0.6, -turned)) * smoothstep(away, away + 0.3, -(uHead * n).z);
  float cheek = relief(k, n, ${limit(RELIEF)}, sure * vLight.x), temple = relief(t, n, ${limit(TEMPLE)}, sure * vLight.y);
  vec3 half_ = normalize(normalize(uRelief.xyz) - vec3(0.0, 0.0, 1.0)); // between the light and the camera: there skin gleams
  vec3 shine = vec3(gleams(half_, k), gleams(half_, t), gleams(half_, n));
  float gleam = ((shine.x - shine.z) * vLight.x + (shine.y - shine.z) * vLight.y) * ${GLEAM.share.toFixed(2)} * sure;
  vec3 c = texture(uTex, vUv).rgb;
  c = c * ratio * ${UNDER_TINT} * pow(vec3(cheek * temple), ${SHADE_TINT}) + gleam * dot(c, vec3(0.299, 0.587, 0.114));
  color = vec4(uDebug == 5 ? vec3(ratio * cheek * temple * 0.5 + gleam * 0.5) : c, 1.0);
}`;

// ---------------------------------------------------------------- numbers

/** One Euro filter for a whole array: steady when slow, quick when fast. */
class OneEuro {
  constructor(size, minCutoff, beta, speedCutoff, still) { // still: speed that may be nothing but noise
    Object.assign(this, { x: new Float32Array(size), v: new Float32Array(size), minCutoff, beta, speedCutoff, still, fresh: true });
  }

  static alpha(cutoff, dt) { const r = 2 * Math.PI * cutoff * dt; return r / (r + 1); }

  run(input, dt) {
    const { x, v } = this;
    if (this.fresh) { x.set(input); v.fill(0); this.fresh = false; return x; }
    const dv = OneEuro.alpha(this.speedCutoff, dt);
    for (let i = 0; i < x.length; i++) {
      v[i] += dv * ((input[i] - x[i]) / dt - v[i]);
      x[i] += OneEuro.alpha(this.minCutoff + this.beta * Math.max(0, Math.abs(v[i]) - this.still), dt) * (input[i] - x[i]);
    }
    return x;
  }
}

/** Best rotation + scale + shift from the canonical face onto the landmarks (Horn's quaternion method). */
export function fitHead(canonical, basis, weights, marks) {
  let w = 0;
  const a = [0, 0, 0], b = [0, 0, 0];
  for (let k = 0; k < basis.length; k++) {
    const i = basis[k] * 3, q = weights[k];
    w += q;
    for (let c = 0; c < 3; c++) { a[c] += q * canonical[i + c]; b[c] += q * marks[i + c]; }
  }
  for (let c = 0; c < 3; c++) { a[c] /= w; b[c] /= w; }
  const S = new Float64Array(9);
  let norm = 0;
  for (let k = 0; k < basis.length; k++) {
    const i = basis[k] * 3, q = weights[k];
    for (let r = 0; r < 3; r++) {
      const p = canonical[i + r] - a[r];
      norm += q * p * p;
      for (let c = 0; c < 3; c++) S[r * 3 + c] += q * p * (marks[i + c] - b[c]);
    }
  }
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = S;
  const M = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, yy - xx - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, zz - xx - yy]];
  // Jacobi sweeps: small, exact, no start value needed
  const V = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  for (let sweep = 0; sweep < 12; sweep++) {
    let off = 0;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 4; q++) {
      off += Math.abs(M[p][q]);
      if (Math.abs(M[p][q]) < 1e-12) continue;
      const th = (M[q][q] - M[p][p]) / (2 * M[p][q]);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 4; k++) { const x = M[k][p], y = M[k][q]; M[k][p] = c * x - s * y; M[k][q] = s * x + c * y; }
      for (let k = 0; k < 4; k++) { const x = M[p][k], y = M[q][k]; M[p][k] = c * x - s * y; M[q][k] = s * x + c * y; }
      for (let k = 0; k < 4; k++) { const x = V[k][p], y = V[k][q]; V[k][p] = c * x - s * y; V[k][q] = s * x + c * y; }
    }
    if (off < 1e-9) break;
  }
  let best = 0;
  for (let k = 1; k < 4; k++) if (M[k][k] > M[best][best]) best = k;
  const [q0, q1, q2, q3] = V.map((r) => r[best]);
  const R = [ // rows
    q0 * q0 + q1 * q1 - q2 * q2 - q3 * q3, 2 * (q1 * q2 - q0 * q3), 2 * (q1 * q3 + q0 * q2),
    2 * (q1 * q2 + q0 * q3), q0 * q0 - q1 * q1 + q2 * q2 - q3 * q3, 2 * (q2 * q3 - q0 * q1),
    2 * (q1 * q3 - q0 * q2), 2 * (q2 * q3 + q0 * q1), q0 * q0 - q1 * q1 - q2 * q2 + q3 * q3];
  let trace = 0;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) trace += R[c * 3 + r] * S[r * 3 + c];
  const scale = trace / norm;
  const axis = (c) => [R[c], R[3 + c], R[6 + c]];
  const x = axis(0), y = axis(1), z = axis(2);
  const at = [0, 1, 2].map((r) => b[r] - scale * (R[r * 3] * a[0] + R[r * 3 + 1] * a[1] + R[r * 3 + 2] * a[2]));
  return { x, y, z, scale, at, yaw: Math.atan2(z[0], -z[2]) * 180 / Math.PI, pitch: Math.atan2(-z[1], Math.hypot(z[0], z[2])) * 180 / Math.PI };
}

/** Least squares for brightness = w + n.xyz * (lx, ly, lz); lightly pulled towards flat light. */
export function fitLight(normals, values, weights, hold = 0.03) {
  const A = Array.from({ length: 4 }, () => new Float64Array(5));
  values.forEach((v, k) => {
    const r = [normals[k][0], normals[k][1], normals[k][2], 1];
    for (let i = 0; i < 4; i++) { for (let j = 0; j < 4; j++) A[i][j] += weights[k] * r[i] * r[j]; A[i][4] += weights[k] * r[i] * v; }
  });
  const n = weights.reduce((a, b) => a + b, 0) || 1;
  for (let i = 0; i < 3; i++) A[i][i] += hold * n;
  for (let i = 0; i < 4; i++) {
    let p = i;
    for (let r = i + 1; r < 4; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]];
    if (Math.abs(A[i][i]) < 1e-9) return null;
    for (let r = 0; r < 4; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c < 5; c++) A[r][c] -= f * A[i][c]; }
  }
  return A.map((r, i) => r[4] / r[i]);
}

// ---------------------------------------------------------------- lip shapes

const BRIDGE_YAW = 45, BRIDGE_MS = 130, FADE_MS = 200; // without landmarks: the look stays this long, then fades
const ALONG = [-1, -0.9, -0.76, -0.55, -0.28, 0, 0.28, 0.55, 0.76, 0.9, 1]; // where the landmarks sit: corner, middle, corner
const curve = (f) => ALONG.map(f);
/** Filler goes into the body of the lip; the corners hardly change. */
const BODY = curve((x) => 1 - Math.abs(x) ** 2.6);
const round = (x) => Math.cos(x * Math.PI / 2) ** 0.6;
const hill = (x, at, w) => Math.exp(-(((x - at) / w) ** 2));
const mound = (x, w) => Math.exp(-((x / w) ** 4)); // full middle without a point
const bow = (x, w) => hill(x, -0.25, w) + hill(x, 0.25, w);
/**
 * A style is a form to reach, not a factor. All numbers are cm on a face of average size, along the mouth, at medium volume;
 * past medium the slider leaves what one treatment gives and glides to an overdone version of the same form (BOLD).
 *   form  : lip height the style aims at. A thin lip grows towards it, each lip on its own, so the balance improves too.
 *   least : growth of a lip that already has that height.
 *   push  : forward projection.
 */
export const SHAPES = {
  // even, true to the person's own lip
  natural: {
    form: { up: curve((x) => 0.80 * round(x) + 0.12 * bow(x, 0.2)), low: curve((x) => 1.08 * round(x)) },
    least: { up: curve((x) => 0.21 * round(x)), low: curve((x) => 0.21 * round(x)) }, push: curve((x) => 0.23 * round(x)),
  },
  // fuller middle, defined bow, corners almost untouched
  heart: {
    form: { up: curve((x) => (0.52 + 0.46 * bow(x, 0.26)) * round(x)), low: curve((x) => (0.62 + 0.54 * mound(x, 0.58)) * round(x)) },
    least: { up: curve((x) => 0.29 * bow(x, 0.26) * round(x)), low: curve((x) => (0.06 + 0.24 * mound(x, 0.58)) * round(x)) }, push: curve((x) => 0.27 * mound(x, 0.62) * round(x)),
  },
  // height instead of projection, bow lifted: the look asked for as "Russian lips"
  russian: {
    form: { up: curve((x) => 0.90 * round(x) + 0.18 * bow(x, 0.2)), low: curve((x) => 1.02 * round(x)) },
    least: { up: curve((x) => 0.24 * round(x) + 0.12 * bow(x, 0.2)), low: curve((x) => 0.2 * round(x)) }, push: curve((x) => 0.13 * round(x)),
  },
};
/** What the red lip can give: it cannot be stretched to any height, however thin it started. Shared out as the style prefers, so styles stay distinct on thin lips. */
const PLAIN = { form: 1, least: 1, stretch: 0.85, most: 0.42 };
const BOLD = { form: 1.45, least: 2.5, stretch: 1.7, most: 0.8, push: 2.3 };
const PHILTRUM = 0.44; // the skin between nose and lip folds beyond this share of its own height
for (const s of Object.values(SHAPES)) {
  const top = Math.max(...s.least.up, ...s.least.low);
  s.part = { up: s.least.up.map((v) => 0.45 + 0.55 * v / top), low: s.least.low.map((v) => 0.45 + 0.55 * v / top) };
}
SHAPES.natural.part = { up: curve(() => 0.8), low: curve(() => 0.8) };

const softMax = (a, b, k) => k * Math.log(Math.exp(a / k) + Math.exp(b / k));
/** Growth (cm) of a lip `have` cm high towards one of the two forms of a style. */
export function growth(have, form, least, part = 1, kind = PLAIN) {
  form *= kind.form; least *= kind.least;
  const over = Math.min(1, Math.max(0, (have / Math.max(form, 0.05) - 1) / 0.5)); // clearly fuller than the form: add less
  const wish = softMax(form - have, least * (1 - 0.4 * over), 0.03);
  return -softMax(-wish, -part * Math.min(kind.stretch * have + 0.02, kind.most), 0.02);
}

// ---------------------------------------------------------------- engine

// Two places whose shade gets lighter: where the skin lies, when it shows, what is found there and how pictures are put together, whether the eye must be open for it, and where its flat picture goes
const HOLLOWS = { net: hollowNet, seen: hollowSeen, find: findHollow, light: (map, fill) => map.map((v) => v * fill), mean: settle, open: true, soft: 5, after: (PROBE * PROBE + EDGE[0] * EDGE[1] + 2 * STRIP[0] * STRIP[1]) * 4 };
const FOLDS = { net: foldNet, seen: foldSeen, find: findFold, light: foldLight, mean: follow, open: false, soft: 6, after: HOLLOWS.after + 2 * PATCH[0] * PATCH[1] * 4 };

export class LipEngine {
  static async load(base) {
    const [meta, bin] = await Promise.all([
      fetch(new URL('patch.json', base)).then((r) => r.json()), fetch(new URL('patch.bin', base)).then((r) => r.arrayBuffer())]);
    return { meta, bin };
  }

  constructor(canvas, { meta, bin }) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: true, stencil: false, powerPreference: 'high-performance', desynchronized: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('webgl2');
    this.meta = meta;
    this.chin = { height: 0, wish: null, on: 0 };
    this.cheek = { width: 0, wish: null, on: 0 };
    this.jaw = { wish: null, on: 0 };
    this.slim = { wish: null, on: 0 };
    this.buccal = { wish: null, on: 0 };
    this.temple = { wish: null, on: 0 };
    this.hollow = { fill: 0, on: 0, eyes: [0, 1].map(() => ({ flat: null, known: null, now: null, tint: null, skin: 1, show: 0 })) }; // flat: the skin below the eye, laid flat; known: the shade at the NET places as the picture says, now: as it is drawn
    this.fold = { fill: 0, on: 0, eyes: [0, 1].map(() => ({ flat: null, known: null, now: null, tint: null, skin: 1, show: 0 })) }; // the same for the folds from nose to mouth, left and right
    this.brow = { form: null, wish: null, on: 0 };
    this.lid = { wish: null, on: 0, eyes: [0, 1].map(() => ({ known: null, now: null, show: 0, high: 0, gap: 0 })) }; // known: lashes and crease of the open lid, now: the same as drawn, eased in; high, gap: how it usually stands open
    this.sites = []; // places of injection of this frame
    this.here = 0;   // how much of them shows, 0 to 1
    this.canonical = new Float32Array(meta.canonical);
    this.marks = new Float32Array(478 * 3);
    this.local = new Float32Array(478 * 3);
    this.packed = new Float32Array(32 * 15 * 4);
    this.filter = new OneEuro(478 * 3, 1, 8, 5, 0.6);
    this.poise = { minCutoff: 1, beta: 2, speedCutoff: 3, still: 1 };
    this.slow = { shape: new OneEuro(478 * 3, 0.3, 1, 3, 1), poise: { minCutoff: 0.25, beta: 2, speedCutoff: 3, still: 1 }, marks: new Float32Array(32 * 15 * 4), head: null }; // what the camera is moved back by: it may come late, it must not tremble
    this.grow = { up: new Float32Array(LIP * 3), low: new Float32Array(LIP * 3) };
    this.uniformsUp = new Float32Array(LIP * 3);
    this.uniformsLow = new Float32Array(LIP * 3);
    this.push = new Float32Array(LIP);
    this.settings = { volume: 0.6, volumeLow: 0.6, chin: 0, chinShape: 'natural', cheek: 0, cheekShape: 'natural', jaw: 0, jawShape: 'natural', slim: 0, buccal: 0, temple: 0, brow: 0, browShape: 'natural', lid: 0, lidShape: 'natural', hollow: 0, fold: 0, stick: null, shape: 'natural', compare: false, mirror: true, camera: false, stamp: false, debug: 0 };
    this.want = new Float32Array(LIP * 3);
    this.stretch = { up: 0, low: 0 }; // growth as a share of the own height
    this.shown = { up: { push: new Float32Array(LIP), amount: 0, calm: 0 }, low: { push: new Float32Array(LIP), amount: 0, calm: 0 }, on: 0 }; // on: lens faded in, amount: how strong the look is
    this.edge = { up: new Float32Array(LIP).fill(1), low: new Float32Array(LIP).fill(1), line: new Float32Array(LIP), known: false }; // true lip line as a share of the landmark line; true mouth line, cm off the landmarks
    this.now = { up: new Float32Array(LIP).fill(1), low: new Float32Array(LIP).fill(1), line: new Float32Array(LIP) };
    this.closed = 0;
    this.usual = { up: new Float32Array(LIP), low: new Float32Array(LIP), fresh: true }; // the person's own lip height at rest, cm
    this.light = [0, 0, 0, 0.6];
    this.relief = [0, 0, 0, 1];
    this.skin = [0.75, 0.55, 0.47];
    this.lipColor = [0.62, 0.35, 0.33];
    this.presence = 0;
    this.away = 0; // how much of the nearness of the camera is taken away: 1 = all that camera.js allows
    this.frame = 0;
    this.last = 0;
    this.probeNormals();
    this.setup(bin);
  }

  setup(bin) {
    const gl = this.gl, { vertices: n, triangles: t, floats: f } = this.meta;
    const pad = (x) => x + (-x & 3);
    this.programs = { copy: this.program(FULL_VS, COPY_FS), blur: this.program(FULL_VS, BLUR_FS), lip: this.program(LIP_VS, LIP_FS), net: this.program(NET_VS, NET_FS), skin: this.program(SKIN_VS, SKIN_FS), flat: this.program(FULL_VS, FLAT_FS), lid: this.program(LID_VS, LID_FS),
      hollow: this.program(HOLLOW_VS, HOLLOW_FS), depth: this.program(DEPTH_VS, DEPTH_FS), even: this.program(FULL_VS, EVEN_FS), far: this.program(farVS(GRID), COPY_FS) };
    this.empty = gl.createVertexArray();
    this.patch = gl.createVertexArray();
    gl.bindVertexArray(this.patch);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(bin, 0, n * f), gl.STATIC_DRAW);
    [[0, 3, 0], [1, 4, 3], [2, 2, 7], [3, 3, 9], [4, 2, 12]].forEach(([loc, size, at]) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, f * 4, at * 4);
    });
    const at = pad(n * f * 4);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Uint16Array(bin, at, n * 3), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribIPointer(5, 3, gl.UNSIGNED_SHORT, 6, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(bin, at + pad(n * 6), t * 3), gl.STATIC_DRAW);
    this.setupFace(bin, this.setupSkin(bin, at + pad(n * 6) + pad(t * 6)));

    this.video = this.texture(gl.LINEAR);
    this.markTexture = this.texture(gl.NEAREST);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 32, 15);
    this.soft = [this.target(160, 112), this.target(160, 112), this.target(PROBE, PROBE), this.target(...EDGE), this.target(2 * STRIP[0], STRIP[1]), this.target(2 * PATCH[0], PATCH[1]), this.target(2 * PATCH[0], PATCH[1])];
    this.readback = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.readback);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, (PROBE * PROBE + EDGE[0] * EDGE[1] + 2 * STRIP[0] * STRIP[1] + 4 * PATCH[0] * PATCH[1]) * 4, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.probeBytes = new Uint8Array(PROBE * PROBE * 4);
    this.edgeBytes = new Uint8Array(EDGE[0] * EDGE[1] * 4);
    this.lidBytes = new Uint8Array(2 * STRIP[0] * STRIP[1] * 4);
    this.hollowBytes = new Uint8Array(2 * PATCH[0] * PATCH[1] * 4);
    this.foldBytes = new Uint8Array(2 * PATCH[0] * PATCH[1] * 4);
    this.hollowNet = gl.createVertexArray();
    this.hollowPlaces = new Float32Array(2 * NET[0] * NET[1] * 3);
    gl.bindVertexArray(this.hollowNet);
    this.hollowBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.hollowBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.hollowPlaces.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([...netTriangles(0), ...netTriangles(NET[0] * NET[1])]), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.fence = null;
    this.videoSize = [0, 0];
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.disable(gl.DITHER);
  }

  setupSkin(bin, from) {
    const gl = this.gl, { vertices: n, triangles: t, floats: f } = this.meta.skin, pad = (x) => x + (-x & 3);
    this.net = gl.createVertexArray();
    gl.bindVertexArray(this.net);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(Array.from({ length: GRID * GRID }, (_, i) => {
      const a = i + Math.floor(i / GRID), b = a + GRID + 1;
      return [a, a + 1, b + 1, a, b + 1, b];
    }).flat()), gl.STATIC_DRAW);
    this.skinPatch = gl.createVertexArray();
    gl.bindVertexArray(this.skinPatch);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(bin, from, n * f), gl.STATIC_DRAW);
    for (let k = 0; k < 3; k++) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 3, gl.FLOAT, false, f * 4, k * 12); }
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 2, gl.FLOAT, false, f * 4, 36);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Uint16Array(bin, from + n * f * 4, n * 3), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribIPointer(3, 3, gl.UNSIGNED_SHORT, 6, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(bin, from + n * f * 4 + pad(n * 6), t * 3), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return from + n * f * 4 + pad(n * 6) + pad(t * 6);
  }

  /** The whole face as triangles between landmarks, and the small pictures its depth is worked out in. */
  setupFace(bin, from) {
    const gl = this.gl, c = CAMERA.cells;
    this.face = gl.createVertexArray();
    gl.bindVertexArray(this.face);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(bin, from, this.meta.face * 3), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const fine = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'); // without it a depth jumps in steps that move the ears by a sixth of a pixel
    this.depth = Array.from({ length: 4 }, () => this.target(c, c, fine ? gl.RGBA16F : gl.RGB10_A2)); // as measured, sharp, wide, and one in between
    this.middle = fine ? 0 : 0.5; // what stands for "no depth" once the map is evened out: numbers are finest around 0
  }

  program(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
    const at = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const name = gl.getActiveUniform(p, i).name.replace('[0]', '');
      at[name] = gl.getUniformLocation(p, name);
    }
    return { p, at };
  }

  texture(filter) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  target(w, h, format = this.gl.RGBA8) {
    const gl = this.gl, tex = this.texture(gl.LINEAR), fbo = gl.createFramebuffer();
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo, w, h };
  }

  /** Skin landmarks (no lips, eyes, brows, nostrils) with the canonical normal at each. */
  probeNormals() {
    const c = this.canonical;
    const skin = [50, 101, 118, 117, 123, 187, 205, 36, 142, 280, 330, 347, 346, 352, 411, 425, 266, 371, 9, 8, 151, 108, 69, 337, 299, 107, 336, 168, 6, 197, 195, 5, 199, 200, 175, 208, 428, 32, 262, 171, 396];
    // sphere-like normals from the landmark's neighbours are not needed: a smooth head is close to an ellipsoid
    this.skinMarks = skin.map((i) => {
      const n = [c[i * 3] / 49, (c[i * 3 + 1] - 0.5) / 100, (c[i * 3 + 2] + 2.5) / 72];
      const l = Math.hypot(...n);
      return { i, n: n.map((v) => v / l) };
    });
  }

  /** volume: upper lip, volumeLow: lower lip (the same when left out), chin, cheek, jaw, slim (a slimmer lower face), buccal (less fat in the cheek), temple, brow, lid, hollow (under the eye), fold (from nose to mouth): 0...1 as well. */
  set(settings) { Object.assign(this.settings, 'volume' in settings ? { volumeLow: settings.volume } : null, settings); }

  /**
   * source: VideoFrame | ImageBitmap | video | canvas; landmarks: 478 normalised points of the same source, or null.
   */
  draw(source, width, height, landmarks, now) {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    if (this.canvas.width !== width || this.canvas.height !== height) { this.canvas.width = width; this.canvas.height = height; }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.video);
    if (this.videoSize[0] !== width || this.videoSize[1] !== height) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
      this.videoSize = [width, height];
    } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);

    const dt = Math.min(Math.max((now - this.last) / 1000, 1 / 120), 0.2);
    if (now - this.last > 600) { this.filter.fresh = this.usual.fresh = true; this.edge.known = false; }
    this.last = now;
    this.frame++;
    // The tracker drops single pictures of a head turned far: the last landmarks bridge them, then the look fades. Not from the front: there the
    // face has really gone, and lipstick would be left on the wall for a moment.
    if (landmarks) this.held = { landmarks, now };
    else if (this.held && now - this.held.now > 600) for (const e of [...this.lid.eyes, ...this.hollow.eyes, ...this.fold.eyes]) e.known = e.now = e.flat = e.tint = null; // the next face may be another one
    const since = landmarks ? 0 : this.held && Math.abs(this.head.yaw) > BRIDGE_YAW ? now - this.held.now : Infinity, seen = since < BRIDGE_MS + FADE_MS ? this.held.landmarks : null;
    if (seen) this.follow(seen, width, height, dt);
    if (landmarks || since > BRIDGE_MS) this.presence += ((landmarks ? 1 : 0) - this.presence) * Math.min(1, dt * (landmarks ? 9 : 14));
    this.ease(dt);

    const on = seen && !this.settings.compare && Math.max(this.shown.up.amount, this.shown.low.amount, this.settings.stick ? 1 : 0) > 0.004;
    gl.disable(gl.DEPTH_TEST);
    const own = seen && !this.settings.compare && Math.max(this.lid.on, this.hollow.on, this.fold.on) > 0.004 ? this.drawEyes(width, height) : this.video;
    this.scene = seen && !this.settings.compare && Math.max(this.chin.on, this.cheek.on, this.jaw.on, this.slim.on, this.buccal.on, this.temple.on, this.brow.on) > 0.004 ? this.drawSkin(width, height, own) : own; // what the lips are drawn from
    if (on) this.soften();
    // Everything above and the lips are made in the picture as the camera sees it; only then the camera moves back, for "before" just the same.
    this.away += ((this.settings.camera && seen ? 1 : 0) - this.away) * (1 - Math.exp(-dt / AWAY_S));
    const last = this.away > 0.004 && this.slow.head ? this.finished(width, height) : null, flip = [this.settings.mirror ? -1 : 1, -1], screen = this.settings.mirror ? [1, 1, -1, -1] : [0, 1, 1, -1];
    gl.bindFramebuffer(gl.FRAMEBUFFER, last ? last.fbo : null);
    gl.viewport(0, 0, width, height);
    this.full(this.programs.copy, this.scene, last ? [0, 0, 1, 1] : screen);
    if (on) this.lips(width, height, last ? [1, 1] : flip);
    if (last) this.fromAway(last.tex, width, height, flip, screen);
    if (this.settings.stamp && this.stamp) this.drawStamp(width, height);
    if (landmarks) this.probe(width, height);
  }

  /** The picture before the camera moves back, with a depth buffer for the lips. */
  finished(W, H) {
    if (this.done?.w === W && this.done.h === H) return this.done;
    const gl = this.gl;
    if (this.done) { gl.deleteTexture(this.done.tex); gl.deleteFramebuffer(this.done.fbo); gl.deleteRenderbuffer(this.done.near); }
    this.done = this.target(W, H);
    this.done.near = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.done.near);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, W, H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.done.fbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.done.near);
    return this.done;
  }

  /** What camera.js needs to know about a picture: lens and head. */
  view(W, H) {
    const { x, y, z, scale, at } = this.slow.head, e = CAMERA.eye;
    const face = [0, 1].map((q) => at[q] + (e[0] * x[q] + e[1] * y[q] + e[2] * z[q]) * scale), middle = [W / 2, H / 2];
    return { focal: focalLength(W, H), middle, face, distance: cameraDistance(W, H, scale), share: this.away * turnShare(this.head.yaw) * roomShare(face, W, H, scale) };
  }

  /** Draws the finished picture as it looks from further away: camera.js. */
  fromAway(picture, W, H, flip, screen) {
    const gl = this.gl, { x, y, scale, at } = this.slow.head, { depth, even, far, copy } = this.programs, view = this.view(W, H);
    const [raw, sharp, wide, between] = this.depth, cell = 1 / CAMERA.cells, cm = CAMERA.cells / (2 * CAMERA.half);
    gl.viewport(0, 0, CAMERA.cells, CAMERA.cells);
    gl.bindFramebuffer(gl.FRAMEBUFFER, raw.fbo);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(depth.p);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.markTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 32, 15, gl.RGBA, gl.FLOAT, this.slow.marks);
    gl.uniform1i(depth.at.uLandmarks, 1);
    gl.uniform3fv(depth.at.uAt, at);
    gl.uniform3fv(depth.at.uHigh, y);
    gl.uniform2fv(depth.at.uFace, view.face);
    gl.uniform1f(depth.at.uCm, scale);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.bindVertexArray(this.face);
    gl.drawElements(gl.TRIANGLES, this.meta.face * 3, gl.UNSIGNED_SHORT, 0);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    gl.useProgram(even.p);
    for (const [from, to, spread, step] of [[raw, sharp, CAMERA.sharp * cm, 1], [sharp, wide, CAMERA.wide * cm, 1.5]]) { // steps between cells: read in between them
      gl.uniform1f(even.at.uFall, spread / step);
      for (const [a, b, way] of [[from, between, [step * cell, 0]], [between, to, [0, step * cell]]]) {
        gl.uniform1i(even.at.uRaw, a === raw ? 1 : 0);
        gl.uniform1f(even.at.uMiddle, this.middle);
        gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo);
        this.full(even, a.tex, null, way);
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    this.full(copy, picture, screen);
    gl.useProgram(far.p);
    [picture, sharp.tex, wide.tex].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform4f(far.at.uRect, 0, 0, 1, 1);
    gl.uniform1i(far.at.uTex, 0); gl.uniform1i(far.at.uSharp, 1); gl.uniform1i(far.at.uWide, 2);
    gl.uniform3fv(far.at.uAt, at);
    gl.uniform3fv(far.at.uSide, x);
    gl.uniform3fv(far.at.uHigh, y);
    gl.uniform2fv(far.at.uFace, view.face);
    gl.uniform2f(far.at.uSize, W, H);
    gl.uniform2fv(far.at.uFlip, flip);
    gl.uniform1f(far.at.uCm, scale);
    gl.uniform1f(far.at.uMiddle, this.middle);
    gl.uniform1f(far.at.uFocal, view.focal);
    gl.uniform1f(far.at.uDistance, view.distance);
    gl.uniform1f(far.at.uShare, view.share);
    gl.uniform1f(far.at.uChin, this.upAt(CHIN_TIP));
    gl.bindVertexArray(this.net);
    gl.drawElements(gl.TRIANGLES, GRID * GRID * 6, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
  }

  full(prog, tex, rect, step) {
    const gl = this.gl;
    gl.useProgram(prog.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(prog.at.uTex, 0);
    if (rect) gl.uniform4fv(prog.at.uRect, rect);
    if (step) gl.uniform2fv(prog.at.uStep, step);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** The same for the head as a whole, with one measure for place, size and turn: camera noise must not shake it, a real movement must not wait. */
  calmHead(head, dt, p = this.poise) {
    const ARM = 8, { x, y, z, at, scale } = head; // a turn counts as the way of a point 8 cm from the axis
    if (this.filter.fresh || !p.v) { p.cm = scale; p.v = new Float32Array(13); p.x = null; }
    const now = [at[0] / p.cm, at[1] / p.cm, at[2] / p.cm, Math.log(scale) * ARM, ...x.map((v) => v * ARM), ...y.map((v) => v * ARM), ...z.map((v) => v * ARM)];
    if (!p.x) { p.x = now; return; }
    const quick = OneEuro.alpha(p.speedCutoff, dt);
    let speed = 0;
    for (let i = 0; i < 13; i++) { p.v[i] += quick * ((now[i] - p.x[i]) / dt - p.v[i]); speed += p.v[i] ** 2; }
    const follow = OneEuro.alpha(p.minCutoff + p.beta * Math.max(0, Math.sqrt(speed) - p.still), dt);
    for (let i = 0; i < 13; i++) p.x[i] += follow * (now[i] - p.x[i]);
    const unit = (v) => { const n = Math.hypot(...v); return v.map((c) => c / n); }, cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    head.at = p.x.slice(0, 3).map((v) => v * p.cm);
    head.scale = Math.exp(p.x[3] / ARM);
    head.z = unit(p.x.slice(10, 13));
    head.x = unit(cross(p.x.slice(7, 10), head.z));
    head.y = cross(head.z, head.x);
  }

  /** Head and face for camera.js, calmer still. */
  calmShape(dt, fresh) {
    const s = this.slow, m = s.marks;
    if (!s.head || fresh) { s.shape.fresh = true; s.poise.v = null; }
    this.calmHead(s.head = { ...this.head }, dt, s.poise);
    const { x, y, z, scale, at } = s.head, f = s.shape.run(this.local, dt);
    for (let i = 0; i < 478; i++) for (let c = 0; c < 3; c++) m[i * 4 + c] = at[c] + scale * (f[i * 3] * x[c] + f[i * 3 + 1] * y[c] + f[i * 3 + 2] * z[c]);
  }

  /** Landmarks -> head pose, filtered face shape with the true lip line, growth vectors along both lips. */
  follow(lm, W, H, dt) {
    const m = this.marks, n = lm.length / 3;
    for (let i = 0; i < n * 3; i++) m[i] = lm[i] * (i % 3 === 1 ? H : W);
    const head = this.head = fitHead(this.canonical, this.meta.basis, this.meta.basisWeights, m);
    // expression in the head's own frame (cm): head motion cannot leave the filter behind
    let { x, y, z, scale, at } = head;
    const loc = this.local;
    for (let i = 0; i < n; i++) {
      const a = m[i * 3] - at[0], b = m[i * 3 + 1] - at[1], c = m[i * 3 + 2] - at[2];
      loc[i * 3] = (a * x[0] + b * x[1] + c * x[2]) / scale;
      loc[i * 3 + 1] = (a * y[0] + b * y[1] + c * y[2]) / scale;
      loc[i * 3 + 2] = (a * z[0] + b * z[1] + c * z[2]) / scale;
    }
    const f = loc, pk = this.packed;
    this.calmHead(head, dt);
    ({ x, y, z, scale, at } = head); // from here on the calm one
    const fresh = this.filter.fresh;
    f.set(this.filter.run(loc, dt));
    if (this.settings.camera || this.away > 0.004) this.calmShape(dt, fresh);
    else this.slow.head = null;
    // What the picture says about the lip lines arrives a few times a second and is eased in.
    const ease = this.edge.known && this.presence > 0.05 ? 1 - Math.exp(-dt / 0.12) : 1, { upper, lower } = this.meta;
    for (const key of ['up', 'low', 'line']) for (let k = 0; k < LIP; k++) this.now[key][k] += ease * (this.edge[key][k] - this.now[key][k]);
    let gap = 0;
    for (let k = 3; k < 8; k++) gap += Math.abs(f[upper[3][k] * 3 + 1] - f[lower[3][k] * 3 + 1]) / 5;
    this.gap = gap;
    const shut = 1 - Math.min(1, Math.max(0, (gap - 0.10) / 0.22));
    const turn = Math.abs(shut - this.closed); // lips that part by a millimetre must not flip it, a mouth that opens must not wait
    this.closed += (this.usual.fresh ? 1 : 1 - Math.exp(-dt * (1 + 3 * turn * turn) / 0.12)) * (shut - this.closed);
    this.toEdge = [];
    for (const [key, rings] of [['up', upper], ['low', lower]]) for (let k = 0; k < LIP; k++) {
      const i = rings[3][k] * 3, o = rings[0][k] * 3, line = [f[i], f[i + 1], f[i + 2], f[o], f[o + 1], f[o + 2]];
      this.toEdge.push(line);
      if (k === 0 || k === LIP - 1) continue; // shared mouth corners
      const full = Math.hypot(line[3] - line[0], line[4] - line[1]) || 1e-3, move = this.now.line[k] * this.closed;
      for (let j = 0; j < 4; j++) {
        const p = rings[j][k] * 3, share = Math.min(1, Math.hypot(f[p] - line[0], f[p + 1] - line[1]) / full);
        for (let c = 0; c < 3; c++) f[p + c] = line[c] + (f[p + c] - line[c]) * this.now[key][k];
        f[p + 1] += move * (1 - share); // the mouth line moves, the outer line stays
      }
    }
    for (let i = 0; i < n; i++) {
      const a = f[i * 3] * scale, b = f[i * 3 + 1] * scale, c = f[i * 3 + 2] * scale;
      pk[i * 4] = m[i * 3] = at[0] + a * x[0] + b * y[0] + c * z[0];
      pk[i * 4 + 1] = m[i * 3 + 1] = at[1] + a * x[1] + b * y[1] + c * z[1];
      pk[i * 4 + 2] = m[i * 3 + 2] = at[2] + a * x[2] + b * y[2] + c * z[2];
    }
    const quick = this.presence < 0.05 ? 1 : 1 - Math.exp(-dt / 0.12), slow = this.usual.fresh ? 1 : 1 - Math.exp(-dt / 1.2);
    const style = SHAPES[this.settings.shape] || SHAPES.natural;
    const skin = Math.hypot(f[2 * 3] - f[0], f[2 * 3 + 1] - f[1]); // nose base to upper lip
    this.philtrum = this.usual.fresh || !this.philtrum ? skin : this.philtrum + slow * (skin - this.philtrum);
    const room = PHILTRUM * this.philtrum;
    for (const [key, rings] of [['up', this.meta.upper], ['low', this.meta.lower]]) {
      const volume = this.settings[key === 'up' ? 'volume' : 'volumeLow'], past = Math.max(0, (volume - MEDIUM) / (1 - MEDIUM));
      let most = 0, stretch = 0;
      for (let k = 0; k < LIP; k++) {
        const o = rings[0][k] * 3, i = rings[3][k] * 3;
        const d = [f[o] - f[i], f[o + 1] - f[i + 1]], len = Math.hypot(...d) || 1e-3;
        // The amount belongs to the person's lip at rest; pressing or stretching the lips only bends it.
        const usual = this.usual[key][k] += slow * (len - this.usual[key][k]);
        const [plain, bold] = [PLAIN, BOLD].map((kind) => growth(usual, style.form[key][k], style.least[key][k], style.part[key][k], kind));
        const want = (volume < MEDIUM ? plain * volume / MEDIUM : plain + (Math.max(bold, plain) - plain) * past) * BODY[k] * Math.sqrt(Math.min(1.3, Math.max(0.45, len / Math.max(usual, 0.02))));
        most = Math.max(most, want);
        if (k > 2 && k < LIP - 3) stretch += want / Math.max(len, 0.1) / 5;
        // mostly along the lip, but never inwards over the teeth
        const s = key === 'up' ? 1 : -1, dir = [d[0] / len * 0.6, d[1] / len, 0];
        if (dir[1] * s < 0.35) dir[1] = 0.35 * s;
        const l2 = Math.hypot(dir[0], dir[1]);
        for (let c = 0; c < 3; c++) this.want[k * 3 + c] = dir[c] / l2 * want;
      }
      const fit = key === 'up' && most > room ? room / most : 1; // one measure for the whole lip, so its form survives
      for (let c = 0; c < LIP * 3; c++) this.grow[key][c] += quick * (this.want[c] * fit - this.grow[key][c]);
      this.stretch[key] = stretch * fit;
    }
    this.shapeChin(slow, quick);
    this.shapeCheek(slow, quick);
    this.shapeBrow(slow, quick);
    this.shapeLid(dt, quick);
    this.shapeHollow(dt, quick);
    this.usual.fresh = false;
  }

  /** How much the chin gains, from the person's own chin, the form and the slider; glides from one form to the next. */
  shapeChin(slow, quick) {
    const c = this.chin, have = chinHeight(this.local);
    c.height = this.usual.fresh || !c.height ? have : c.height + slow * (have - c.height);
    const wish = chinWish(this.settings.chinShape, this.settings.chin, c.height);
    c.wish ||= { ...wish, push: 0, fold: 0, long: 0, side: 0 };
    for (const k of Object.keys(wish)) c.wish[k] += quick * (wish[k] - c.wish[k]);
  }

  /** The same for the cheeks, the jaw and the temples. The width of the face is only learnt from the front. */
  shapeCheek(slow, quick) {
    const c = this.cheek, have = cheekWidth(this.local);
    c.width = !c.width ? have : c.width + slow * this.fade(12, 25) * (have - c.width);
    const wish = cheekWish(this.settings.cheekShape, this.settings.cheek, c.width);
    c.wish ||= { ...wish, bone: 0, arch: 0, front: 0, under: 0 };
    for (const k of Object.keys(wish)) c.wish[k] += quick * (wish[k] - c.wish[k]);
    const j = this.jaw, line = jawWish(this.settings.jawShape, this.settings.jaw, 1 / c.width);
    j.wish ||= { ...line, angle: 0, ramus: 0, body: 0, front: 0 };
    for (const k of Object.keys(line)) j.wish[k] += quick * (line[k] - j.wish[k]);
    const s = this.slim, thin = slimWish(this.settings.slim, 1 / c.width);
    s.wish ||= { ...thin, less: 0 };
    for (const k of Object.keys(thin)) s.wish[k] += quick * (thin[k] - s.wish[k]);
    const b = this.buccal, flat = buccalWish(this.settings.buccal, this.settings);
    b.wish ||= { ...flat, less: 0 };
    for (const k of Object.keys(flat)) b.wish[k] += quick * (flat[k] - b.wish[k]);
    const t = this.temple, full = templeWish(this.settings.temple);
    t.wish ||= { ...full, fill: 0 };
    for (const k of Object.keys(full)) t.wish[k] += quick * (full[k] - t.wish[k]);
  }

  /** The same for the brows. Raised or drawn together they keep the lift of the brow at rest. */
  shapeBrow(slow, quick) {
    const c = this.brow, have = browForm(this.local), learn = c.form ? slow * this.fade(20, 35) : 1;
    c.form ||= { ...have };
    for (const k of Object.keys(have)) c.form[k] += learn * (have[k] - c.form[k]);
    const wish = browWish(this.settings.browShape, this.settings.brow, c.form);
    c.wish ||= { ...wish, at0: 0, at1: 0, at2: 0, at3: 0, at4: 0 };
    for (const k of Object.keys(wish)) c.wish[k] += quick * (wish[k] - c.wish[k]);
  }

  /** The same for the upper lids. How far they usually stand open is learnt from the open eye: quickly upwards, slowly down, so a blink hardly counts. */
  shapeLid(dt, quick) {
    const c = this.lid, wish = lidWish(this.settings.lidShape, this.settings.lid);
    c.wish ||= { ...wish, gain: 0 };
    for (const k of Object.keys(wish)) c.wish[k] += quick * (wish[k] - c.wish[k]);
    lidOpen(this.local).forEach((now, i) => {
      const e = c.eyes[i];
      for (const k of ['high', 'gap']) e[k] = this.usual.fresh ? now[k] : e[k] + (1 - Math.exp(-dt / (now[k] > e[k] ? 0.4 : 4))) * (now[k] - e[k]);
      e.open = now.gap / Math.max(e.gap, 0.2);
      e.down = Math.max(-0.2, e.high - now.high);
      e.show += quick * ((e.known ? 1 : 0) - e.show);
      if (e.known && e.now) for (const [k, v] of Object.entries(e.now)) for (let q = 0; q < COLS; q++) v[q] += (1 - Math.exp(-dt / LID_S)) * (e.known[k][q] - v[q]);
    });
  }

  /** How much of the shade under the eyes and in the folds goes; what the picture says about it comes in gently. */
  shapeHollow(dt, quick) {
    this.shapeShade(this.hollow, hollowFill(this.settings.hollow), dt, quick, LID_S);
    this.shapeShade(this.fold, foldFill(this.settings.fold), dt, quick, LET_GO);
  }

  shapeShade(c, fill, dt, quick, less) {
    c.fill += quick * (fill - c.fill);
    for (const e of c.eyes) {
      e.show += quick * ((e.known ? 1 : 0) - e.show);
      if (e.known) for (let q = 0; q < e.now.length; q++) e.now[q] += (1 - Math.exp(-dt / (e.known[q] < e.now[q] ? less : LID_S))) * (e.known[q] - e.now[q]);
    }
  }

  /** The upper lids at places `ts` as the shaders take them: the edge and 1 cm up from it, texture space. */
  lidColumns(ts, W, H) {
    const { x, y, z, scale, at } = this.head, to = (v, q) => scale * (v[0] * x[q] + v[1] * y[q] + v[2] * z[q]);
    return lidShape(this.local, ts).map(({ base, up, room }) => ({ room, cols: base.flatMap((p, i) => [(at[0] + to(p, 0)) / W, (at[1] + to(p, 1)) / H, to(up[i], 0) / W, to(up[i], 1) / H]) }));
  }

  /** The frame with new upper lids and less shade under the eyes, in a picture of its own. */
  drawEyes(W, H) {
    const gl = this.gl;
    if (this.lids?.w !== W || this.lids.h !== H) {
      if (this.lids) { gl.deleteTexture(this.lids.tex); gl.deleteFramebuffer(this.lids.fbo); }
      this.lids = this.target(W, H);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.lids.fbo);
    gl.viewport(0, 0, W, H);
    this.full(this.programs.copy, this.video, [0, 0, 1, 1]);
    if (this.lid.on > 0.004) this.drawLids(W, H);
    if (this.hollow.on > 0.004) this.drawShade(W, H, this.hollow, HOLLOWS);
    if (this.fold.on > 0.004) this.drawShade(W, H, this.fold, FOLDS);
    return this.lids.tex;
  }

  drawLids(W, H) {
    const gl = this.gl, { lid } = this.programs, { x, y, z } = this.head, seen = lidSeen(x, y, z);
    gl.useProgram(lid.p);
    gl.uniform1i(lid.at.uTex, 0);
    this.lidColumns(LID_T, W, H).forEach(({ cols, room }, i) => {
      const e = this.lid.eyes[i], open = Math.min(1, Math.max(0, (e.open - 0.3) / 0.45)), on = this.here * e.show * seen[i] * open * open * (3 - 2 * open); // a closed lid has no fold
      if (!e.now || on < 0.004) return;
      const plan = lidPlan(e.now, this.lid.wish, room, e.down, on);
      gl.uniform4fv(lid.at.uCol, cols);
      gl.uniform4fv(lid.at.uFit, plan.flatMap((p) => [p.low, p.crease, p.up, p.seen]));
      gl.uniform1fv(lid.at.uRest, plan.map((p) => p.rest));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 2 * COLS);
    });
  }

  /** The skin of `nets` (below the eyes, beside the folds): sides(i) draws one of them; `more`: how much lighter each place gets (log), one list a side. */
  hollowSides(W, H, nets, flat, more) {
    const gl = this.gl, { hollow } = this.programs, { x, y, z, scale, at } = this.head, n = NET[0] * NET[1], to = this.hollowPlaces;
    nets.forEach((net, i) => {
      for (let k = 0, o = i * n * 3; k < n; k++, o += 3) {
        const a = net[k * 3], b = net[k * 3 + 1], c = net[k * 3 + 2];
        to[o] = (at[0] + scale * (a * x[0] + b * y[0] + c * z[0])) / W;
        to[o + 1] = (at[1] + scale * (a * x[1] + b * y[1] + c * z[1])) / H;
        to[o + 2] = more?.[i] ? more[i][k] : 0;
      }
    });
    gl.bindVertexArray(this.hollowNet);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.hollowBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, to);
    gl.useProgram(hollow.p);
    gl.uniform1i(hollow.at.uTex, 0);
    gl.uniform1i(hollow.at.uFlat, flat ? 1 : 0);
    const corners = (NET[0] - 1) * (NET[1] - 1) * 6;
    return (i) => gl.drawElements(gl.TRIANGLES, corners, gl.UNSIGNED_SHORT, i * corners * 2);
  }

  drawShade(W, H, c, area) {
    const gl = this.gl, { x, y, z } = this.head, seen = area.seen(x, y, z);
    const nets = area.net(this.local), clear = hollowClear(nets, this.local, x, y, z);
    const more = c.eyes.map((e, i) => { const on = this.here * e.show * seen[i]; return e.now && on * c.fill > 0.004 ? area.light(e.now, c.fill).map((v, k) => v * on * clear[i][k]) : null; });
    gl.bindTexture(gl.TEXTURE_2D, this.video);
    const side = this.hollowSides(W, H, nets, false, more), { at } = this.programs.hollow;
    more.forEach((m, i) => { if (m) { gl.uniform3fv(at.uTint, c.eyes[i].tint); side(i); } });
    gl.bindVertexArray(null);
  }

  /** Why the slider for the hollow has nothing to take away: 'glasses' are in the way, or there is 'noHollow' to speak of under either eye. Empty when it has. */
  get noHollow() {
    const known = this.hollow.eyes.filter((e) => e.known);
    return !known.length || known.some((e) => hollowDepth(e.known) >= FAINT) ? '' : known.some((e) => e.skin < 0.6) ? 'glasses' : 'noHollow';
  }

  /** True when there is no fold to speak of on either side. */
  get noFold() {
    const known = this.fold.eyes.filter((e) => e.known);
    return known.length > 0 && known.every((e) => hollowDepth(e.known) < FAINT_FOLD);
  }

  /** Learns the shade of each side from its flat picture (`bytes`). */
  findShade(jobs, c, area, bytes) {
    const [w, h] = PATCH, one = new Uint8Array(w * h * 4);
    jobs.forEach((job, i) => {
      if (!job) return;
      for (let r = 0; r < h; r++) one.set(bytes.subarray((r * 2 + i) * w * 4, (r * 2 + i + 1) * w * 4), r * w * 4);
      const e = c.eyes[i];
      e.flat = area.mean(e.flat, one);
      const { map, tint, skin } = area.find(e.flat);
      e.known = map;
      e.skin = skin;
      e.now ??= map.slice();
      e.tint = e.tint ? e.tint.map((v, k) => v + 0.25 * (tint[k] - v)) : tint;
    });
  }

  /** Learns the crease of each open lid that faces the camera from its flat picture. */
  findLids(rooms) {
    const [w, h] = STRIP, one = new Uint8Array(w * h * 4);
    rooms.forEach((job, i) => {
      if (!job) return;
      for (let r = 0; r < h; r++) one.set(this.lidBytes.subarray((r * 2 + i) * w * 4, (r * 2 + i + 1) * w * 4), r * w * 4);
      const e = this.lid.eyes[i], now = findCrease(one, job.room);
      now.crease = atRest(now.crease, job.down);
      if (!e.known) { e.known = now; e.now = { lash: now.lash.slice(), crease: now.crease.slice(), seen: now.seen.slice() }; return; }
      const far = now.crease.reduce((q, v, k) => q + Math.abs(v - e.known.crease[k]), 0) / COLS, k = 0.12 + 0.4 * Math.min(1, Math.max(0, far - 0.05) / 0.1);
      for (const key of ['lash', 'crease', 'seen']) now[key].forEach((v, q) => { e.known[key][q] += k * (v - e.known[key][q]); });
    });
  }

  /** Where a place of the picture goes (pixels); the same as shift() in the shaders. */
  shift(gx, gy) {
    const [W, H] = this.videoSize;
    let sx = 0, sy = 0;
    for (const { mid, move, reach, side, tilt } of this.sites) {
      const clear = side ? besideNose(this.nose, side, gx, gy) : 1;
      if (!clear) continue;
      const k = clear * pictureShare({ mid, reach, tilt }, gx, gy, this.head);
      sx += k * (move[0] + (gx - W / 2) * move[2]); sy += k * (move[1] + (gy - H / 2) * move[2]);
    }
    return [sx, sy];
  }

  /** The edge of the jaw in the picture, and how much darker the neck gets below it. */
  jawShade(on, turn) {
    const { x, y, z, scale, at } = this.head, place = (p) => turn(p).slice(0, 2).map((v, q) => at[q] + v * scale), chin = place(this.local.slice(14 * 3, 14 * 3 + 3));
    return jawEdges(this.local, this.jaw.wish).map(({ at: edge, before, after, way, dark }) => {
      const p = place(edge), [a, b] = [place(before), place(after)], n = Math.max(1e-3, Math.hypot(b[0] - a[0], b[1] - a[1])) * scale, down = [(b[1] - a[1]) / n, (a[0] - b[0]) / n];
      const sign = down[0] * (p[0] - chin[0]) + down[1] * (p[1] - chin[1]) < 0 ? -1 : 1; // away from the mouth
      return { at: [...p, down[0] * sign, down[1] * sign], dark: dark * on * jawSeen(way, x, y, z) };
    });
  }

  /** The square of the picture that may move: `mid` and `half` its side, pixels. */
  netBox(sites, chin) {
    const s = this.head.scale, box = [Infinity, Infinity, -Infinity, -Infinity];
    const add = ([x, y], r) => { box[0] = Math.min(box[0], x - r); box[1] = Math.min(box[1], y - r); box[2] = Math.max(box[2], x + r); box[3] = Math.max(box[3], y + r); };
    if (chin) add(sites[0].mid, 6 * s);
    for (const p of sites.slice(chin ? CHIN_SITES : 0)) add(p.mid, (p.brow ? 4.6 : 3.4) * s);
    return { mid: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], half: Math.min(Math.max(box[2] - box[0], box[3] - box[1]) / 2, GRID * NET_CM / 2 * s) };
  }

  /** The frame with the stronger chin and cheeks, in a picture of its own; moves the landmarks for the lips along. */
  drawSkin(W, H, from) {
    const gl = this.gl, { x, y, z, scale, at } = this.head, { net, skin, copy } = this.programs;
    if (this.stage?.w !== W || this.stage.h !== H) {
      if (this.stage) { gl.deleteTexture(this.stage.tex); gl.deleteFramebuffer(this.stage.fbo); }
      this.stage = this.target(W, H);
    }
    const on = this.here, chin = this.chin.on > 0.004, cheeks = this.cheek.on > 0.004, jaw = this.jaw.on > 0.004, slim = this.slim.on > 0.004, buccal = this.buccal.on > 0.004, temples = this.temple.on > 0.004, brow = this.brow.on > 0.004, turn = (v) => [0, 1, 2].map((q) => v[0] * x[q] + v[1] * y[q] + v[2] * z[q]), far = Math.max(W, H); // the camera's distance: a phone sees about as wide as it is far
    const sites = this.sites = [...(chin ? chinSites(this.local, this.chin.wish) : []), ...(cheeks ? cheekSites(this.local, this.cheek.wish) : []), ...(jaw ? jawSites(this.local, this.jaw.wish) : []), ...(slim ? slimSites(this.local, this.slim.wish) : []), ...(buccal ? buccalSites(this.local, this.buccal.wish) : []), ...(temples ? templeSites(this.local, this.temple.wish) : [])], lit = sites.length, lifted = brow ? browSites(this.local, this.brow.wish, this.brow.form.open) : [];
    for (const p of lifted) p.mid = turn(p.at).map((v, q) => at[q] + v * scale);
    browShares(lifted, this.head).forEach((k, i) => { lifted[i].give = lifted[i].give.map((v) => v * k); });
    sites.push(...lifted);
    const nose = this.nose = noseOutline(this.marks, x, scale), edges = Array.from({ length: NOSE_ROWS }, (_, r) => [nose.edge[r], nose.edge[r + NOSE_ROWS], nose.strip[r], nose.strip[r + NOSE_ROWS]]).flat();
    for (const p of sites) {
      const share = p.way ? on * (p.seen || (p.brow ? browSeen : jawSeen))(p.way, x, y, z) : on;
      p.give = p.give.map((v) => v * share);
      p.mid = turn(p.at).map((v, q) => at[q] + v * scale);
      if (p.temple) p.tilt = templeTilt(turn(p.way));
      const g = turn(p.give).map((v) => v * scale);
      p.move = [g[0], g[1], -g[2] / far]; // what comes closer looks bigger
    }
    const part = nose.share = cheekShares(nose, sites, this.head), parts = Array.from({ length: NOSE_ROWS }, (_, r) => [part[r], part[r + NOSE_ROWS]]).flat();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.stage.fbo);
    gl.viewport(0, 0, W, H);
    this.full(copy, from, [0, 0, 1, 1]);
    const rims = jaw ? this.jawShade(on, turn) : [];
    const send = (u) => {
      gl.uniform1i(u.uEdges, rims.length);
      if (jaw) {
        const c = turn(NECK.at), m = Math.hypot(y[0], y[1]) * scale, across = [y[1] / m, -y[0] / m]; // beside the line in which the neck goes down
        gl.uniform4fv(u.uJaw, rims.flatMap((p) => p.at));
        gl.uniform1fv(u.uDark, rims.map((p) => p.dark));
        gl.uniform3f(u.uNeck, ...across, across[0] * (at[0] + c[0] * scale) + across[1] * (at[1] + c[1] * scale));
      }
      gl.uniform3fv(u.uMid, sites.flatMap((p) => [p.mid[0], p.mid[1], p.side || 2 * (p.temple || 0)]));
      gl.uniform3fv(u.uMove, sites.flatMap((p) => p.move));
      gl.uniform4fv(u.uReach, sites.flatMap((p) => p.reach));
      gl.uniform3fv(u.uAcross, nose.across);
      gl.uniform3fv(u.uAlong, nose.along);
      if (temples) gl.uniform2fv(u.uTilt, sites.flatMap((p) => p.tilt || []));
      gl.uniform4fv(u.uEdge, edges);
      gl.uniform2fv(u.uPart, parts);
      gl.uniform1i(u.uCount, sites.length);
      gl.uniformMatrix3fv(u.uHead, false, [...x, ...y, ...z]);
      gl.uniform1f(u.uCm, scale);
      gl.uniform2f(u.uSize, W, H);
      gl.uniform1i(u.uTex, 0);
    };
    gl.useProgram(net.p);
    send(net.at);
    const { mid, half } = this.netBox(sites, chin), grid = Math.round(2 * half / scale / NET_CM);
    gl.uniform4f(net.at.uBox, mid[0] - half, mid[1] - half, 2 * half, 2 * half);
    gl.uniform1i(net.at.uGrid, grid);
    gl.bindVertexArray(this.net);
    gl.drawElements(gl.TRIANGLES, GRID * GRID * 6, gl.UNSIGNED_SHORT, 0); // squares beyond `grid` have no size
    gl.useProgram(skin.p);
    send(skin.at);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.markTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 32, 15, gl.RGBA, gl.FLOAT, this.packed);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(skin.at.uLandmarks, 1);
    gl.uniform3fv(skin.at.uAt, at);
    gl.uniform4fv(skin.at.uLight, this.light);
    gl.uniform4fv(skin.at.uRelief, reliefLight(this.relief));
    if (lit) {
      gl.uniform3fv(skin.at.uSpot, sites.slice(0, lit).flatMap((p) => p.at));
      gl.uniform3fv(skin.at.uGive, sites.slice(0, lit).flatMap((p) => p.give));
    }
    gl.uniform1i(skin.at.uLit, lit);
    gl.uniform2f(skin.at.uSure, this.fade(50, 64), this.fade(70, 84));
    gl.uniform1i(skin.at.uDebug, this.settings.debug);
    gl.bindVertexArray(this.skinPatch);
    const { triangles, chin: first, temple: last } = this.meta.skin, start = chin || jaw || slim || buccal ? 0 : first, to = temples ? triangles : cheeks || jaw || slim || buccal ? last : first; // the file has the chin first, then the cheeks, then what the temples need besides; the brows alone need none of it
    gl.drawElements(gl.TRIANGLES, (to - start) * 3, gl.UNSIGNED_SHORT, start * 6);
    gl.bindVertexArray(null);
    const pk = this.packed;
    for (let i = 0; i < 478; i++) {
      const a = pk[i * 4], b = pk[i * 4 + 1];
      if (this.canonical[i * 3 + 1] > ABOVE_LIPS) continue; // the lips need only what is around them
      if (Math.abs(a - mid[0]) > half || Math.abs(b - mid[1]) > half) continue;
      const [sx, sy] = this.shift(a, b);
      pk[i * 4] = a + sx; pk[i * 4 + 1] = b + sy;
    }
    return this.stage.tex;
  }

  /** For the measurements on the page. */
  report() {
    return { size: `${this.canvas.width}x${this.canvas.height}`, lip: [this.usual.up[5], this.usual.low[5]].map((v) => +(v * 10).toFixed(1)), chin: +(this.chin.height * 10).toFixed(1), light: this.light.map((v) => +v.toFixed(2)), skin: this.skin };
  }

  /** Mouth centre and width, and the heights of the brows, the cheeks and the lower edge of the chin, in the picture as shown, pixels. */
  mouth() {
    const [a, b, left, right, chin, brow, other] = [61, 291, 50, 280, 152, 105, 334].map((i) => this.shownAt(i)), x = (a[0] + b[0]) / 2;
    return { x: this.settings.mirror ? this.videoSize[0] - x : x, y: (a[1] + b[1]) / 2, cheek: (left[1] + right[1]) / 2, chin: chin[1], brow: (brow[1] + other[1]) / 2, width: Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), 4.4 * (this.head?.scale || 1)) };
  }

  /** Where a landmark is in the picture as drawn, with the camera moved back. */
  shownAt(i) {
    const p = [this.marks[i * 3], this.marks[i * 3 + 1]];
    if (!this.slow.head || this.away < 0.004) return p;
    const view = this.view(...this.videoSize), to = moved(p, this.upAt(i), view);
    return p.map((v, q) => v + (to[q] - v) * view.share);
  }

  /** How much nearer to the camera than the middle of the head a landmark is, cm. */
  upAt(i) {
    const { y, scale, at } = this.slow.head, off = [0, 1, 2].map((c) => (this.slow.marks[i * 4 + c] - at[c]) / scale);
    return upright(-off[2], off[0] * y[0] + off[1] * y[1] + off[2] * y[2]);
  }

  /** 1 up to a turn of the head of `from` degrees, 0 beyond `to`: landmarks are guesses near full profile. */
  fade(from, to) { return this.head ? Math.min(1, Math.max(0, (to - Math.abs(this.head.yaw)) / (to - from))) : 1; }

  /** Glides from the current look to the chosen one. */
  ease(dt) {
    const { shape } = this.settings, s = SHAPES[shape] || SHAPES.natural, k = 1 - Math.exp(-dt / 0.13), sh = this.shown;
    const on = this.presence * this.fade(48, 68);
    sh.on += k * (on - sh.on);
    this.here += k * (this.presence * this.fade(76, 88) - this.here); // wide and soft, so it bears landmarks a centimetre off, and from the side it shows best
    this.chin.on = this.chin.wish ? this.here * (this.chin.wish.push + this.chin.wish.long + this.chin.wish.side) : 0;
    this.cheek.on = this.cheek.wish ? this.here * (this.cheek.wish.bone + this.cheek.wish.arch) : 0;
    this.brow.on = this.brow.wish ? this.here * browLift(this.brow.wish) : 0;
    this.lid.on = this.lid.wish ? this.here * this.lid.wish.gain * Math.max(...this.lid.eyes.map((e) => e.show)) : 0;
    this.hollow.on = this.here * this.hollow.fill * Math.max(...this.hollow.eyes.map((e) => e.show));
    this.fold.on = this.here * this.fold.fill * Math.max(...this.fold.eyes.map((e) => e.show));
    this.jaw.on = this.jaw.wish ? this.here * (this.jaw.wish.angle + this.jaw.wish.body + this.jaw.wish.front) : 0;
    this.temple.on = this.temple.wish ? this.here * this.temple.wish.fill : 0;
    this.slim.on = this.slim.wish ? this.here * this.slim.wish.less : 0;
    this.buccal.on = this.buccal.wish ? this.here * this.buccal.wish.less : 0;
    for (const [key, volume] of [['up', this.settings.volume], ['low', this.settings.volumeLow]]) {
      const v = volume < MEDIUM ? volume / MEDIUM : 1 + (BOLD.push - 1) * (volume - MEDIUM) / (1 - MEDIUM), lip = sh[key];
      for (let i = 0; i < LIP; i++) lip.push[i] += k * (s.push[i] * v * on - lip.push[i]);
      lip.amount += k * (Math.min(1, v) * on - lip.amount); // highlights and creases
      lip.calm += k * (Math.min(0.85, Math.max(0, this.stretch[key] - 0.2)) * on - lip.calm);
    }
  }

  /** Blurred copy of the mouth area: the base for highlights and creases. */
  soften() {
    const gl = this.gl;
    this.region = this.mouthRect();
    gl.disable(gl.DEPTH_TEST);
    const [a, b] = this.soft;
    gl.viewport(0, 0, a.w, a.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.fbo);
    this.full(this.programs.copy, this.scene, this.region);
    for (const wide of [1, 1.9]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo);
      this.full(this.programs.blur, a.tex, null, [wide / a.w, 0]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.fbo);
      this.full(this.programs.blur, b.tex, null, [0, wide / a.h]);
    }
  }

  /** The mouth and some skin around it in texture space: x, y, width, height. */
  mouthRect() {
    const m = this.marks, [W, H] = this.videoSize;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const r of [this.meta.upper[0], this.meta.lower[0]]) for (const i of r) {
      x0 = Math.min(x0, m[i * 3]); x1 = Math.max(x1, m[i * 3]); y0 = Math.min(y0, m[i * 3 + 1]); y1 = Math.max(y1, m[i * 3 + 1]);
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = Math.max(x1 - x0, (y1 - y0) * 1.43, 3 * this.head.scale) * 1.7, h = w / 1.43;
    return [(cx - w / 2) / W, (cy - h / 2) / H, w / W, h / H];
  }

  lips(W, H, flip) {
    const gl = this.gl, { p, at } = this.programs.lip, { x, y, z, scale, at: o } = this.head, sh = this.shown;
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.markTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 32, 15, gl.RGBA, gl.FLOAT, this.packed);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.soft[0].tex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene);
    gl.uniform1i(at.uTex, 0); gl.uniform1i(at.uLandmarks, 1); gl.uniform1i(at.uSoft, 2);
    for (const [key, u] of [['up', this.uniformsUp], ['low', this.uniformsLow]]) {
      for (let k = 0; k < LIP; k++) {
        const g = this.grow[key], s = sh.on * scale, a = g[k * 3] * s, b = g[k * 3 + 1] * s;
        for (let c = 0; c < 3; c++) u[k * 3 + c] = a * x[c] + b * y[c];
      }
    }
    gl.uniform3fv(at.uUp, this.uniformsUp);
    gl.uniform3fv(at.uLow, this.uniformsLow);
    gl.uniform1fv(at.uPush, sh.up.push); gl.uniform1fv(at.uPushLow, sh.low.push);
    gl.uniform2f(at.uAmount, sh.up.amount, sh.low.amount); gl.uniform2f(at.uCalm, sh.up.calm, sh.low.calm);
    gl.uniformMatrix3fv(at.uHead, false, [...x, ...y, ...z]);
    gl.uniform1f(at.uCm, scale);
    gl.uniform2f(at.uSize, W, H);
    gl.uniform2f(at.uCentre, o[2] + 4 * scale * z[2], 14 * scale);
    gl.uniform4fv(at.uRegion, this.region);
    gl.uniform4fv(at.uLight, this.light);
    // in the dark the fine detail of the picture is mostly noise: do not polish it
    const level = 0.299 * this.skin[0] + 0.587 * this.skin[1] + 0.114 * this.skin[2], clean = Math.min(1, Math.max(0, (level - 0.15) / 0.25));
    gl.uniform4f(at.uLook, 0, 0.45 * clean, 0.06, 0.13);
    gl.uniform1f(at.uTexel, Math.max(0.07, 1.2 / scale));
    gl.uniform3fv(at.uSkin, this.skin);
    gl.uniform3fv(at.uLipColor, this.lipColor);
    const stick = this.settings.stick;
    gl.uniform4f(at.uStick, (stick?.cover ?? 0) * sh.on, stick?.shine ?? 0, (stick?.gloss ?? 0) * sh.on, (stick?.contour ?? 0) * sh.on);
    if (stick) { // a colour is given as it looks next to skin of brightness SKIN; without one, the lip's own colour evens it out
      const lit = stick.color ? (0.299 * this.skin[0] + 0.587 * this.skin[1] + 0.114 * this.skin[2]) / SKIN : 1;
      gl.uniform3fv(at.uShade, (stick.color || this.lipColor).map((c) => c * lit));
    }
    gl.uniform1i(at.uDebug, this.settings.debug);
    gl.uniform1f(at.uClosed, this.closed);
    gl.uniform2fv(at.uFlip, flip);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.bindVertexArray(this.patch);
    gl.drawElements(gl.TRIANGLES, this.meta.triangles * 3, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
  }

  /** Small "Nice, simulation" mark on saved pictures and videos. */
  setStamp(bitmap) {
    const gl = this.gl;
    this.stamp = { tex: this.texture(gl.LINEAR), w: bitmap.width, h: bitmap.height };
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  drawStamp(W, H) {
    const gl = this.gl, w = Math.round(W * 0.34), h = Math.round(w * this.stamp.h / this.stamp.w);
    gl.viewport(Math.round(W * 0.035), Math.round(W * 0.035), w, h);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.full(this.programs.copy, this.stamp.tex, [0, 1, 1, -1]);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, W, H);
  }

  /** Light and colours from the person's own skin, read back without stalling the GPU. */
  probe(W, H) {
    const gl = this.gl;
    if (this.fence) {
      const s = gl.clientWaitSync(this.fence.sync, 0, 0);
      if (s === gl.TIMEOUT_EXPIRED) return;
      gl.deleteSync(this.fence.sync);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.readback);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.probeBytes);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, PROBE * PROBE * 4, this.edgeBytes);
      if (this.fence.hollows) gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, HOLLOWS.after, this.hollowBytes);
      if (this.fence.folds) gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, FOLDS.after, this.foldBytes);
      if (this.fence.lids) gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, (PROBE * PROBE + EDGE[0] * EDGE[1]) * 4, this.lidBytes);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      const job = this.fence;
      this.fence = null;
      this.measure(job);
      this.findEdge(job);
      if (job.lids) this.findLids(job.lids);
      if (job.hollows) this.findShade(job.hollows, this.hollow, HOLLOWS, this.hollowBytes);
      if (job.folds) this.findShade(job.folds, this.fold, FOLDS, this.foldBytes);
      return;
    }
    if (this.frame % STILL_LIGHT && this.measured) return;
    const m = this.marks, s = 9 * this.head.scale, cx = m[1 * 3], cy = m[1 * 3 + 1];
    const rect = [(cx - s) / W, (cy - s * 1.15) / H, 2 * s / W, 2 * s / H], t = this.soft[2];
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.viewport(0, 0, PROBE, PROBE);
    this.full(this.programs.copy, this.video, rect);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.readback);
    gl.readPixels(0, 0, PROBE, PROBE, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const near = this.mouthRect(), e = this.soft[3];
    gl.bindFramebuffer(gl.FRAMEBUFFER, e.fbo);
    gl.viewport(0, 0, e.w, e.h);
    this.full(this.programs.copy, this.video, near);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.readback);
    gl.readPixels(0, 0, e.w, e.h, gl.RGBA, gl.UNSIGNED_BYTE, PROBE * PROBE * 4);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const lids = this.settings.lid > 0 ? this.flatLids(W, H) : null, hollows = this.settings.hollow > 0 ? this.flatShade(W, H, HOLLOWS) : null, folds = this.settings.fold > 0 ? this.flatShade(W, H, FOLDS) : null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const uv = (i) => [(m[i * 3] / W - rect[0]) / rect[2], (m[i * 3 + 1] / H - rect[1]) / rect[3]];
    const { x, y, z, scale, at, yaw } = this.head;
    const spot = (a, b, c) => [0, 1].map((q) => ((at[q] + scale * (a * x[q] + b * y[q] + c * z[q])) / (q ? H : W) - near[q]) / near[q + 2] * EDGE[q]);
    this.fence = {
      lines: Math.abs(yaw) < 35 ? this.toEdge.map((p) => [spot(p[0], p[1], p[2]), spot(p[3], p[4], p[5])]) : null, closed: this.closed, near, down: [0, 1].map((q) => spot(0, 0, 0)[q] - spot(0, 1, 0)[q]), // one centimetre down the face, in picture pixels
      sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), lids, hollows, folds,
      skin: this.skinMarks.map(({ i, n }) => ({ uv: uv(i), n: [0, 1, 2].map((c) => n[0] * x[c] + n[1] * y[c] + n[2] * z[c]) })),
      lip: [...this.meta.upper[1].slice(3, 8), ...this.meta.lower[1].slice(3, 8)].map(uv),
    };
    gl.flush();
  }

  /** The same for the skin below the eyes or beside the folds, for findShade(). */
  flatShade(W, H, area) {
    const gl = this.gl, t = this.soft[area.soft], { x, y, z } = this.head, seen = area.seen(x, y, z);
    if (this.presence < 0.3) return null;
    const nets = area.net(this.local), clear = hollowClear(nets, this.local, x, y, z); // with the nose or the edge of the face in it the picture says nothing
    const jobs = seen.map((v, i) => v > 0.9 && (!area.open || this.lid.eyes[i].open > 0.85) && hollowDepth(clear[i]) > 0.97);
    if (!jobs[0] && !jobs[1]) return null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.bindTexture(gl.TEXTURE_2D, this.video);
    const side = this.hollowSides(W, H, nets, true);
    jobs.forEach((job, i) => { if (job) { gl.viewport(i * PATCH[0], 0, PATCH[0], PATCH[1]); side(i); } });
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.readback);
    gl.readPixels(0, 0, t.w, t.h, gl.RGBA, gl.UNSIGNED_BYTE, area.after);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return jobs;
  }

  /** Sends the flat pictures of the lids that are open and face the camera on their way back; what findLids() needs to know about them, or null. */
  flatLids(W, H) {
    const gl = this.gl, { flat } = this.programs, t = this.soft[4], { x, y, z } = this.head, seen = lidSeen(x, y, z);
    const jobs = this.lid.eyes.map((e, i) => (seen[i] > 0.6 && e.open > 0.85 && this.presence > 0.3 ? { down: e.down } : null));
    if (!jobs[0] && !jobs[1]) return null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.useProgram(flat.p);
    gl.bindTexture(gl.TEXTURE_2D, this.video);
    gl.uniform1i(flat.at.uTex, 0);
    gl.bindVertexArray(this.empty);
    this.lidColumns(STRIP_T, W, H).forEach(({ cols, room }, i) => {
      if (!jobs[i]) return;
      jobs[i].room = room;
      gl.viewport(i * STRIP[0], 0, STRIP[0], STRIP[1]);
      gl.uniform4fv(flat.at.uCol, cols);
      gl.uniform1f(flat.at.uFrom, i * STRIP[0]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.readback);
    gl.readPixels(0, 0, t.w, t.h, gl.RGBA, gl.UNSIGNED_BYTE, (PROBE * PROBE + EDGE[0] * EDGE[1]) * 4);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return jobs;
  }

  /**
   * The upper lip line, wherever the landmarks have put it: with a raised face they sit well inside the lip, on a thin lip far outside.
   * Going outwards the redness drops and the brightness rises within a millimetre or two; that step is followed from one side to the other.
   */
  upperEdge(lines, at, cm) {
    const FROM = 0.5, STEP = 0.05, N = 29, FINE = 0.025, scores = []; // shares of the landmark line
    for (let k = 2; k < LIP - 2; k++) {
      const [i, o] = lines[k], wide = Math.max(1, Math.round(Math.max(0.12 * cm, 2) / Math.max(Math.hypot(o[0] - i[0], o[1] - i[1]), 1) / FINE)); // compared stretches: 1.2 mm on either side
      const sum = [0];
      for (let n = 0; n < 2 * (N - 1) + 2 * wide; n++) {
        const t = FROM + (n - wide + 0.5) * FINE, x = i[0] + (o[0] - i[0]) * t, y = i[1] + (o[1] - i[1]) * t, c = [0, 0, 0];
        for (let d = -2; d <= 2; d++) at(x + d, y).forEach((v, q) => { c[q] += v; });
        sum.push(sum[n] + (c[0] - c[1]) / (c[0] + c[1] + c[2]) / 0.03 - Math.log(0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 0.3);
      }
      scores.push(Array.from({ length: N }, (_, n) => {
        const m = 2 * n + wide, t = FROM + n * STEP, before = this.edge.known ? (t - this.edge.up[k]) / 0.15 : 0;
        return (2 * sum[m] - sum[m - wide] - sum[m + wide]) / wide - 0.5 * ((t - 1) / 0.45) ** 2 - 0.2 * Math.min(1, before * before);
      }));
    }
    let best = scores[0];
    const back = scores.slice(1).map((row) => {
      const from = row.map((_, n) => { let top = -1e9, q = 0; for (let m = 0; m < N; m++) { const v = best[m] - 4 * ((n - m) * STEP) ** 2 / 0.25; if (v > top) { top = v; q = m; } } return [q, top]; });
      best = row.map((v, n) => v + from[n][1]);
      return from.map((v) => v[0]);
    });
    const path = [best.indexOf(Math.max(...best))];
    for (const b of back.reverse()) path.unshift(b[path[0]]);
    const found = path.map((n, k) => {
      const [a, b, c] = [scores[k][Math.max(0, n - 1)], scores[k][n], scores[k][Math.min(N - 1, n + 1)]];
      return FROM + STEP * (n + Math.max(-0.5, Math.min(0.5, (a - c) / (2 * (a - 2 * b + c) - 1e-6)))); // between two steps
    });
    const spot = (k) => found[Math.min(LIP - 5, Math.max(0, k - 2))];
    return { sure: path.reduce((q, n, k) => q + scores[k][n], 0) / path.length, share: Array.from({ length: LIP }, (_, k) => (spot(k - 1) + 2 * spot(k) + spot(k + 1)) / 4) };
  }

  /**
   * Where the red lip really ends. The landmark model has seen mostly average lips and draws thin ones too full, so the picture decides:
   * for the upper lip the step in colour (upperEdge); for the lower one, with its shadow below, the best split into "like the lip" and "like the skin".
   */
  findEdge({ lines, closed, down }) {
    if (!lines) return;
    const [W, H] = EDGE, px = this.edgeBytes;
    const at = (x, y) => {
      // between two rows, seen from pixel centres; a whole-pixel error is already half a millimetre
      const X = Math.min(W - 1, Math.max(0, Math.floor(x))), v = Math.min(H - 1.001, Math.max(0, y - 0.5)), Y = Math.floor(v), q = v - Y, k = (Y * W + X) * 4, n = k + W * 4;
      return [0, 1, 2].map((c) => px[k + c] * (1 - q) + px[n + c] * q + 1);
    };
    const look = ([i, o], t) => { // redness, yellowness and a little brightness, averaged over 5 pixels across the line
      const x = i[0] + (o[0] - i[0]) * t, y = i[1] + (o[1] - i[1]) * t, c = [0, 0, 0];
      for (let d = -2; d <= 2; d++) at(x + d, y).forEach((v, n) => { c[n] += v; });
      const sum = c[0] + c[1] + c[2];
      return [(c[0] - c[1]) / sum, (c[1] - c[2]) / sum, 0.1 * Math.log(sum)];
    };
    const upper = this.upperEdge(lines.slice(0, LIP), at, Math.hypot(...down));
    this.edge.upSure = upper.sure;
    const clear = Math.min(1, Math.max(0, (upper.sure - 0.2) / 0.4)), far = upper.share.reduce((q, v, k) => q + Math.abs(v - this.edge.up[k]), 0) / LIP;
    const step = this.edge.known ? clear * (0.2 + 0.6 * Math.min(1, Math.max(0, far - 0.03) / 0.1)) : upper.sure > 0.3 ? 1 : 0; // small doubts slowly, a head that has just been raised at once
    upper.share.forEach((v, k) => { this.edge.up[k] += step * (v - this.edge.up[k]); });
    const searchLower = () => {
      const rows = lines.slice(LIP).map((l) => STEPS.map((t) => look(l, t)));
      const inner = [], outer = [];
      for (let k = 2; k < LIP - 2; k++) STEPS.forEach((t, n) => { if (t < 0.51) inner.push(rows[k][n]); else if (t > 1.34) outer.push(rows[k][n]); });
      const stat = (a) => [0, 1, 2].map((c) => { const m = a.reduce((q, v) => q + v[c], 0) / a.length; return [m, a.reduce((q, v) => q + (v[c] - m) ** 2, 0) / a.length]; });
      const lip = stat(inner), skin = stat(outer), weight = [0, 1, 2].map((c) => (lip[c][0] - skin[c][0]) / ((lip[c][1] + skin[c][1]) / 2 + 2.5e-5));
      const apart = [0, 1, 2].reduce((q, c) => q + weight[c] * (lip[c][0] - skin[c][0]), 0);
      this.edge.lowSure = apart;
      if (apart < 6) return; // lip and skin look alike here: keep what is known
      const found = rows.map((row) => {
        const v = row.map((p) => Math.max(-1, Math.min(1, 2 * [0, 1, 2].reduce((q, c) => q + weight[c] * (p[c] - (lip[c][0] + skin[c][0]) / 2), 0) / apart)));
        let sum = -v.reduce((p, q) => p + q, 0), best = -1e9, cut = 0;
        for (let n = 0; n < v.length; n++) { sum += 2 * v[n]; const p = sum - 1.5 * ((STEPS[n] - 0.95) / 0.2) ** 2; if (p > best) { best = p; cut = n; } } // where the picture is vague, stay near the landmarks
        const n = Math.min(cut, v.length - 2), slope = v[n] - v[n + 1];
        return STEPS[n] + 0.05 * (slope > 0.05 ? Math.min(1, Math.max(0, v[n] / slope)) : 0.5);
      });
      // The shadow right below a full lip is dark and reddish too. Where the brightness falls into a valley, the lip ends on the way down.
      lines.slice(LIP).forEach(([i, o], k) => {
        const tone = STEPS.map((t) => { let v = 0; for (let d = -2; d <= 2; d++) { const c = at(i[0] + (o[0] - i[0]) * t + d, i[1] + (o[1] - i[1]) * t); v += (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 5; } return v; });
        let deep = -1;
        for (let n = 9; n < STEPS.length - 2; n++) if (tone[n] <= tone[n - 1] && tone[n] < tone[n + 1] && (deep < 0 || tone[n] < tone[deep])) deep = n;
        if (deep < 0) return;
        const from = Math.max(...tone.slice(Math.max(0, deep - 9), deep)), to = Math.max(...tone.slice(deep)), half = (from + tone[deep]) / 2;
        if (tone[deep] > from * 0.86 || tone[deep] > to * 0.92) return;
        let n = deep;
        while (n > 0 && tone[n] < half) n--;
        found[k] = Math.min(found[k], STEPS[n] + 0.05 * (tone[n] - half) / Math.max(tone[n] - tone[n + 1], 0.1));
      });
      const trust = Math.min(1, (apart - 6) / 14), most = 1.1 + 0.25 * Math.min(1, Math.max(0, (apart - 20) / 20)), share = this.edge.low, gain = this.edge.known ? 0.15 : 1;
      for (let k = 0; k < LIP; k++) {
        const q = Math.min(LIP - 3, Math.max(2, k)), near = [found[q - 1], found[q], found[q + 1]].sort((x, y) => x - y)[1];
        share[k] += gain * (1 + trust * (Math.min(most, Math.max(0.5, near)) - 1) - share[k]);
      }
    };
    searchLower();
    // The mouth line of closed lips: the darkest place between the two lips, not far from the landmarks.
    if (closed > 0.3) {
      const off = new Float32Array(LIP), seen = [];
      for (let k = 2; k < LIP - 2; k++) {
        const [u, l] = [lines[k], lines[LIP + k]], N = 28, dark = [];
        const from = (p, t, c) => p[0][c] + (p[1][c] - p[0][c]) * t, a = [from(u, 0.7, 0), from(u, 0.7, 1)], b = [from(l, 0.5, 0), from(l, 0.5, 1)];
        // measured in the picture: the lips are curved, so heights on the face do not compare directly
        const mark = [0, 1].map((c) => (u[0][c] + l[0][c]) / 2), per = down[0] ** 2 + down[1] ** 2;
        const rise = (t) => -((a[0] + (b[0] - a[0]) * t - mark[0]) * down[0] + (a[1] + (b[1] - a[1]) * t - mark[1]) * down[1]) / per;
        for (let n = 0; n <= N; n++) {
          let v = 0;
          for (let d = -3; d <= 3; d++) { const c = at(a[0] + (b[0] - a[0]) * n / N + d, a[1] + (b[1] - a[1]) * n / N); v += 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; }
          dark.push(v);
        }
        const mean = dark.reduce((p, q) => p + q, 0) / dark.length;
        let best = 0.04, cut = null;
        dark.forEach((v, n) => { const y = rise(n / N), q = 1 - v / mean - 1.0 * y * y; if (q > best) { best = q; cut = y; } });
        if (cut !== null) { off[k] = Math.max(-0.3, Math.min(0.3, cut)); seen.push(k); }
      }
      // where a blurred picture shows no line, take it from the places beside it
      for (let k = 2; k < LIP - 2; k++) if (!seen.includes(k)) {
        const l = seen.filter((q) => q < k).pop(), h = seen.find((q) => q > k);
        off[k] = l === undefined && h === undefined ? this.edge.line[k] * 0.5 : l === undefined ? off[h] : h === undefined ? off[l] : off[l] + (off[h] - off[l]) * (k - l) / (h - l);
      }
      off[1] = off[2] * 0.5; off[LIP - 2] = off[LIP - 3] * 0.5;
      for (let k = 1; k < LIP - 1; k++) {
        const near = k > 2 && k < LIP - 3 ? [off[k - 1], off[k], off[k + 1]].sort((x, y) => x - y)[1] : off[k];
        this.edge.line[k] += (this.edge.known ? 0.5 : 1) * (near - this.edge.line[k]);
      }
    }
    if (!this.edge.known) this.usual.fresh = true;
    this.edge.known = true;
  }

  measure({ skin, lip }) {
    const px = ([u, v]) => {
      const x = Math.floor(u * PROBE), y = Math.floor(v * PROBE);
      if (x < 0 || y < 0 || x >= PROBE || y >= PROBE) return null;
      const k = (y * PROBE + x) * 4, b = this.probeBytes;
      return [b[k] / 255, b[k + 1] / 255, b[k + 2] / 255];
    };
    const luma = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
    const seen = skin.map((s) => ({ ...s, c: px(s.uv) })).filter((s) => s.c && s.n[2] < -0.25);
    if (seen.length < 12) return;
    const mid = (a) => a.slice().sort((p, q) => p - q)[a.length >> 1];
    const tone = [0, 1, 2].map((c) => mid(seen.map((s) => s.c[c])));
    const k = this.measured ? 0.15 : 1, blend = (a, b) => a.map((v, i) => v + k * (b[i] - v));
    this.skin = blend(this.skin, tone);
    const lips = lip.map(px).filter(Boolean);
    if (lips.length > 5) this.lipColor = blend(this.lipColor, [0, 1, 2].map((c) => mid(lips.map((q) => q[c]))));
    const level = luma(tone), l = seen.map((s) => luma(s.c) / level);
    const lit = (odd, hold) => {
      let w = l.map((v) => (v < 0.45 || v > 1.7 ? 0 : 1)), fit = null;
      for (let round = 0; round < 3; round++) { // beards, hair and shine drop out
        fit = fitLight(seen.map((s) => s.n), l, w, hold) || fit;
        if (!fit) return null;
        w = l.map((v, i) => 1 / (1 + ((v - fit[3] - vec.dot(fit, seen[i].n)) / odd) ** 2));
      }
      return fit;
    }, fit = lit(0.08, 0.03), relief = lit(0.2, 0.005); // the careful fit takes shade for a beard and comes out too flat for the cheeks
    if (!fit || !relief) return;
    // a light that comes from inside the face is a bad fit, not a light
    const strength = Math.hypot(fit[0], fit[1], fit[2]), cap = Math.min(1, 0.6 / Math.max(strength, 1e-3));
    const next = [fit[0] * cap, fit[1] * cap, Math.min(fit[2] * cap, -0.05), 1];
    this.light = blend(this.light, next);
    this.relief = blend(this.relief, relief.map((v) => v / Math.max(relief[3], 0.3)));
    this.measured = true;
  }
}

// Live face mesh with the new nose: only the person's face is shown (as a mesh on a dark background, the camera
// image itself is never drawn). The face mesh (MediaPipe, 468 points) has its old nose pressed down to a smooth
// membrane; the chosen library nose (lens/<id>.bin from tools/lab/nose_library/export_lens_mesh.py) sits on it,
// placed by the owner-approved canons (onface/place2.py). Everything is textured with the person's own camera
// pixels: each point takes the colour of the original face at the same place (head frame x, y), and the shading
// of the old shape is swapped for the shading of the new one with a light fitted to the skin (a + b . n per
// channel). The canon measurements are averaged over time so the nose does not jump. Nothing leaves the phone.
const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const NOSES = { man_natural: 'مرد طبیعی', man_fancy: 'مرد فانتزی', woman_natural: 'زن طبیعی', woman_fancy: 'زن فانتزی' };
// skin landmarks used for the light fit: forehead, cheeks, chin, nose sides
const SKIN = [10, 67, 109, 338, 297, 151, 108, 337, 50, 101, 118, 117, 123, 147, 280, 330, 347, 346, 352, 376,
  205, 425, 36, 266, 152, 175, 199, 200, 428, 208, 129, 358, 49, 279, 4, 1, 5, 195];
const ALAR = [64, 294, 98, 327, 48, 278, 129, 358];
const GRID = 48;
const FOOT = 1.15; // old-nose footprint half width / own alar half width (covers the alar creases)
// how the new nose is coloured: with the colour of the corresponding point of the old nose (default), or
// (?tex=paint, experiment) painted with the own skin (old nose painted out) and the new shape's light
// ?tex=photo: old-nose colour; ?tex=paint: experiment; default (flat): one skin colour everywhere, lit with the
// light fitted to the skin and the new shape's normals; only eyes, brows and lips keep the photo
const TEX = new URLSearchParams(location.search).get('tex') ?? 'flat';
const PAINT = TEX === 'paint', FLAT = TEX === 'flat';
// feature outlines kept from the photo (MediaPipe indices) and how far each is grown (x eye distance)
// nostrils: skin colour at the rim to black this far inside (mm); outer eye corners taken as this far apart (mm)
const NOSTRIL_MM = 4, EYE_CORNERS_MM = 93;
const FEATURES = [
  [[33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246], 0.07],
  [[263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466], 0.07],
  [[70, 63, 105, 66, 107, 55, 65, 52, 53, 46], 0.05],
  [[300, 293, 334, 296, 336, 285, 295, 282, 283, 276], 0.05],
  [[61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185], 0.025]];
const DEBUG = Number(new URLSearchParams(location.search).get('debug') ?? 0);
const EYES = [[33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
  [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466]];

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: new URLSearchParams(location.search).has('still') });

const FACE_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
layout(location = 2) in vec3 aRatio;
uniform vec3 uOrigin;
uniform mat3 uView;
uniform vec2 uSize;
out vec2 vUv;
out vec3 vRatio;
void main() {
  vUv = aUv;
  vRatio = aRatio;
  vec3 c = uOrigin + uView * (aPos - uOrigin);
  gl_Position = vec4(2.0 * c.x / uSize.x - 1.0, 1.0 + 2.0 * c.y / uSize.y, -(c.z - uOrigin.z) / uSize.x, 1.0);
}`;
const FACE_FS = `#version 300 es
precision highp float;
uniform sampler2D uVideo;
in vec2 vUv;
in vec3 vRatio;
out vec4 color;
void main() { color = vec4(texture(uVideo, vUv).rgb * vRatio, 1.0); }`;

const NOSE_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in float aAlpha;
uniform vec3 uLibNasion, uScale, uNasion, uOrigin;
uniform mat3 uPitch, uHead, uView;
uniform vec2 uSize, uCell;
uniform vec4 uGrid;
uniform sampler2D uBase, uOrig, uRaw;
uniform float uSoft, uTop;
uniform vec3 uA, uBr, uBg, uBb;
uniform vec4 uMapNew, uMapOld;  // y of nasion, tip, subnasale (new / old nose, head frame) and the nose length
uniform float uWidth;           // old alar width / new alar width
out vec2 vUv;
out vec3 vRatio;
out float vAlpha;
out float vLod;
// where a point of the new nose takes its colour on the old nose: tip to tip, subnasale to subnasale,
// alar width to alar width, so the old nostrils and alae move with the new shape instead of staying put
vec2 toOld(vec2 p) {
  float y;
  if (p.y >= uMapNew.y) y = uMapOld.x - (uMapNew.x - p.y) / (uMapNew.x - uMapNew.y) * (uMapOld.x - uMapOld.y);
  else if (p.y >= uMapNew.z) y = uMapOld.y - (uMapNew.y - p.y) / (uMapNew.y - uMapNew.z) * (uMapOld.y - uMapOld.z);
  else y = uMapOld.z + (p.y - uMapNew.z);
  float t = clamp((uMapNew.x - p.y) / uMapNew.w, 0.0, 1.0);
  return vec2(p.x * mix(1.0, uWidth, smoothstep(0.0, 0.7, t)), y);
}
vec3 shade(vec3 n) { return uA + vec3(dot(uBr, n), dot(uBg, n), dot(uBb, n)); }
void main() {
  vec3 q = uPitch * ((aPos - uLibNasion) * uScale) + uNasion;   // head frame, pixels
  vec2 g = clamp((q.xy - uGrid.xy) * uGrid.zw, 0.0, 1.0);
  // height above the face without its nose (pushed under the nose proper; the extension walls use the unpushed face)
  float lift = q.z - mix(texture(uRaw, g).r, texture(uBase, g).r, smoothstep(0.9, 1.0, aAlpha));
  vAlpha = aAlpha * smoothstep(0.0, uSoft, lift) * smoothstep(uTop, uTop - 0.1, aPos.y); // the cut top eases in
  // colour of the corresponding point of the old nose, and its normal there
  vec2 m = toOld(q.xy);
  vec2 gm = clamp((m - uGrid.xy) * uGrid.zw, 0.0, 1.0);
  vec2 d = vec2(1.0 / ${GRID}.0, 0.0);
  float zo = texture(uOrig, gm).r;
  float dx = (texture(uOrig, gm + d.xy).r - texture(uOrig, gm - d.xy).r) / (2.0 * uCell.x);
  float dy = (texture(uOrig, gm + d.yx).r - texture(uOrig, gm - d.yx).r) / (2.0 * uCell.y);
  vec3 before = normalize(uHead * vec3(-dx, -dy, 1.0));
  vLod = clamp((0.65 - before.z) * 6.0, 0.0, 3.0); // walls the camera saw at a grazing angle: blurred, not streaked
  vec3 after = normalize(uHead * (uPitch * (aNormal / uScale)));
  vRatio = clamp(shade(after) / max(shade(before), vec3(0.05)), 0.6, 2.5);
  vec3 o = uOrigin + uHead * vec3(m, zo);
  vUv = vec2(o.x / uSize.x, -o.y / uSize.y);
  vec3 c = uOrigin + uView * (uHead * q);
  gl_Position = vec4(2.0 * c.x / uSize.x - 1.0, 1.0 + 2.0 * c.y / uSize.y, -(c.z - uOrigin.z) / uSize.x, 1.0);
}`;
const NOSE_FS = `#version 300 es
precision highp float;
uniform sampler2D uVideo;
in vec2 vUv;
in vec3 vRatio;
in float vAlpha;
in float vLod;
out vec4 color;
uniform int uDebug;
void main() {
  color = vec4(textureLod(uVideo, vUv, vLod).rgb * vRatio, vAlpha);
  if (uDebug == 1) color = vec4(vAlpha, 1.0 - vAlpha, 0.0, 1.0);
}`;

// ---- the whole face and the new nose as ONE connected mesh (a mask laid over the face).
// Every vertex is bound to a triangle of the live landmark mesh (barycentric) plus a height along the head's z
// axis, so the nose moves exactly with the face. Texture: the own skin (old nose painted out) and, on the new
// nose, the colour of the corresponding point of the old nose; shading swapped old -> new with the fitted light.
const MASK_VS = `#version 300 es
layout(location = 0) in vec3 aTri;
layout(location = 1) in vec3 aBary;
layout(location = 2) in vec3 aSrcTri;
layout(location = 3) in vec3 aSrcBary;
layout(location = 4) in vec3 aNNew;
layout(location = 5) in vec3 aNOwn;
layout(location = 6) in vec3 aNSrc;
layout(location = 7) in vec4 aMisc; // height above the own face, nose weight, painted-out mask, edge alpha
layout(location = 8) in vec3 aExtra; // eyes/brows/lips weight, cavity darkening of the new shape, nostril black
uniform sampler2D uLm;
uniform mat3 uHead, uView;
uniform vec3 uOrigin, uA, uBr, uBg, uBb;
uniform vec2 uSize;
uniform float uScale;
uniform int uPaint;
uniform vec3 uLight;
out vec2 vUvOwn, vUvSrc;
out float vGeo, vGeoSrc, vNostril;
out vec3 vRatioSkin, vRatioNose, vShade, vNormal, vRatioFeat;
out float vW, vAlpha, vLod, vFeat, vCav, vMask;
vec3 lm(float i) { return texelFetch(uLm, ivec2(int(i + 0.5), 0), 0).xyz; }
vec3 at(vec3 t, vec3 b) { return b.x * lm(t.x) + b.y * lm(t.y) + b.z * lm(t.z); }
vec3 shade(vec3 n) { return max(uA + vec3(dot(uBr, n), dot(uBg, n), dot(uBb, n)), vec3(0.05)); }
void main() {
  vec3 own = at(aTri, aBary), src = at(aSrcTri, aSrcBary);
  vec3 p = own + uScale * aMisc.x * uHead[2];
  vUvOwn = vec2(own.x / uSize.x, -own.y / uSize.y);
  vUvSrc = vec2(src.x / uSize.x, -src.y / uSize.y);
  vec3 nNew = normalize(uHead * aNNew), nOwn = normalize(uHead * aNOwn), nSrc = normalize(uHead * aNSrc);
  vec3 sNew = shade(nNew);
  // painted: the old nose is painted out of the skin image, so the skin there is lit like the membrane (nOwn);
  // aMisc.z is then the cavity darkening of the new shape (creases, nostrils). Otherwise aMisc.z is the paint mask.
  vRatioSkin = uPaint == 1 ? clamp(sNew / shade(nOwn), 0.5, 2.0) * aMisc.z
    : clamp(sNew / mix(shade(nOwn), sNew, aMisc.z), 0.5, 2.0);
  vRatioNose = clamp(sNew / shade(nSrc), 0.6, 2.5);
  vLod = clamp((0.65 - nSrc.z) * 6.0, 0.0, 3.0); // walls the camera saw at a grazing angle: blurred, not streaked
  vW = aMisc.y;
  vAlpha = aMisc.w;
  vShade = sNew;
  vNormal = nNew;
  vRatioFeat = clamp(sNew / shade(nOwn), 0.7, 1.4);
  // flat mode: the light of the photo stays; only where the shape changed, the brightness follows the change
  vec3 l = normalize(vec3(0.6 * uLight.xy, 1.0));
  float iNew = 0.65 + 0.35 * max((dot(nNew, l) + 0.3) / 1.3, 0.0), iOwn = 0.65 + 0.35 * max((dot(nOwn, l) + 0.3) / 1.3, 0.0);
  vGeo = clamp(iNew / iOwn, 0.5, 1.6);
  float iSrc = 0.65 + 0.35 * max((dot(nSrc, l) + 0.3) / 1.3, 0.0);
  vGeoSrc = clamp(iNew / iSrc, 0.5, 1.6);
  vFeat = aExtra.x;
  vNostril = aExtra.z;
  vCav = aExtra.y;
  vMask = aMisc.z;
  vec3 c = uOrigin + uView * (p - uOrigin);
  gl_Position = vec4(2.0 * c.x / uSize.x - 1.0, 1.0 + 2.0 * c.y / uSize.y, -(c.z - uOrigin.z) / uSize.x, 1.0);
}`;
const MASK_FS = `#version 300 es
precision highp float;
uniform sampler2D uVideo, uSkin;
uniform int uDebug;
uniform highp int uPaint;
uniform vec3 uAlb;   // the skin colour (fitted light on a surface facing the camera)
uniform vec3 uLight; // main light direction (camera space), from the fitted light
in vec2 vUvOwn, vUvSrc;
in vec3 vRatioSkin, vRatioNose, vShade, vNormal, vRatioFeat;
in float vW, vAlpha, vLod, vFeat, vCav, vMask, vGeo, vGeoSrc, vNostril;
uniform float uBlur; // mip level of the skin image that keeps the light but not the skin's own marks
out vec4 color;
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
// fine skin grain of the photo (pores), without its shading or its features
float grain(vec2 uv) { return clamp(lum(texture(uVideo, uv).rgb) / max(lum(textureLod(uVideo, uv, 3.0).rgb), 0.02), 0.9, 1.1); }
void main() {
  if (uPaint == 2) {
    vec3 n = normalize(vNormal);
    // one skin colour: the fitted light already holds the skin albedo, so the colour is the light on the new normal
    // (one colour: only the brightness of the fitted light follows the normal, a little stronger than fitted)
    // key light mostly from the camera side, tilted the way the fitted light leans; wrapped Lambert (skin)
    vec3 l = normalize(vec3(0.6 * uLight.xy, 1.0));
    // light of the photo: the camera image outside the old nose, the painted-out skin over its footprint, and on the
    // new nose the light of the corresponding point of the old nose; each corrected by the change of the normal
    vec2 px = 1.5 * exp2(uBlur) / vec2(textureSize(uSkin, 0));
    float Lv = 0.0, Ls = 0.0, Ln = 0.0;
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
      vec2 o = vec2(i, j) * px;
      Lv += lum(textureLod(uVideo, vUvOwn + o, uBlur).rgb);
      Ls += lum(textureLod(uSkin, vUvOwn + o, uBlur).rgb);
      Ln += lum(textureLod(uVideo, vUvSrc + 0.5 * o, uBlur - 1.0).rgb);
    }
    float L = mix(mix(Lv, Ls, vMask) * vGeo, Ln * vGeoSrc, vW) / 9.0;
    float I = L / max(lum(uAlb), 0.02);
    if (uDebug == 12) { color = vec4(vNostril, vW, 0.0, 1.0); return; }
    if (uDebug == 10) { color = vec4(0.5 * vGeo, 0.5 * vGeoSrc, vMask, 1.0); return; }
    if (uDebug == 11) { color = vec4(vec3(Lv, Ls, Ln) / 9.0, 1.0); return; }
    if (uDebug == 3) { color = vec4(vec3(0.5 * I), 1.0); return; }
    vec3 base = uAlb * I * mix(vCav, 1.0, smoothstep(0.3, 0.8, vW)); // cavities at the rim, not over the nose
    // a soft skin sheen: broad highlight towards the light, strongest where the surface faces it
    vec3 h = normalize(l + vec3(0.0, 0.0, 1.0));
    float spec = 0.04 * vW * pow(max(dot(n, h), 0.0), 24.0); // the photo's light has its own sheen; only the new nose gets one
    // subsurface: shadowed parts warm up a little instead of going grey
    float dark = clamp(1.0 - lum(base) / max(lum(uAlb), 0.02), 0.0, 1.0);
    base *= mix(vec3(1.0), vec3(1.12, 0.94, 0.88), clamp(1.6 * dark, 0.0, 1.0));
    float g = mix(mix(grain(vUvOwn), 1.0, vMask), grain(vUvSrc), vW);
    vec3 fc = base * mix(1.0, g, 0.4) + spec;
    fc *= 1.0 - vNostril;
    vec3 feat = texture(uVideo, vUvOwn).rgb * vRatioFeat;
    color = vec4(mix(fc, feat, vFeat), vAlpha);
    if (uDebug == 2) color = vec4(vFeat, vCav, 0.0, 1.0);
    if (uDebug == 3) color = vec4(vec3(0.5 * I), 1.0);
    if (uDebug == 7) color = vec4(n * 0.5 + 0.5, 1.0);
    if (uDebug == 8) color = vec4(fc, 1.0);
    if (uDebug == 9) color = vec4(vec3(vAlpha), 1.0);
    if (uDebug == 5) color = vec4(vec3(g - 0.5), 1.0);
    return;
  }
  vec3 skin = texture(uSkin, vUvOwn).rgb * vRatioSkin;
  vec3 nose = textureLod(uVideo, vUvSrc, vLod).rgb * vRatioNose;
  color = vec4(uPaint == 1 ? skin : mix(skin, nose, vW), vAlpha);
  if (uDebug == 1) color = vec4(vW, 1.0 - vW, 0.0, 1.0);
  if (uDebug == 6) color = vec4(fract(vUvOwn * 40.0), 0.0, 1.0);
}`;
// the camera image as the background (screen orientation)
const BG_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vUv = vec2(0.5 + 0.5 * p.x, 0.5 - 0.5 * p.y);
  gl_Position = vec4(p, 0.999, 1.0);
}`;

// ---- the old nose painted out of the camera image (pull-push fill from the skin around it)
// pass 1: the camera image with the old nose cut out (premultiplied alpha); the face grid in the head frame is
// drawn with its own heights, so in a turned head the old nose also hides what it covers
const QUAD_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vUv = vec2(0.5 + 0.5 * p.x, 0.5 + 0.5 * p.y);  // targets are stored top row first, like the camera image
  gl_Position = vec4(p, 0.999, 1.0);
}`;
const COPY_FS = `#version 300 es
precision highp float;
uniform sampler2D uVideo;
in vec2 vUv;
out vec4 color;
void main() { color = vec4(texture(uVideo, vUv).rgb, 1.0); }`;
const CUT_VS = `#version 300 es
layout(location = 0) in vec2 aCell;
uniform sampler2D uOrig, uMask;
uniform vec4 uGrid;
uniform vec2 uCell, uSize;
uniform vec3 uOrigin;
uniform mat3 uHead;
out vec2 vUv;
out float vMask;
void main() {
  ivec2 c = ivec2(aCell);
  vec3 o = uOrigin + uHead * vec3(uGrid.xy + (aCell + 0.5) * uCell, texelFetch(uOrig, c, 0).r);
  vMask = texelFetch(uMask, c, 0).r;
  vUv = vec2(o.x / uSize.x, -o.y / uSize.y);
  gl_Position = vec4(2.0 * vUv.x - 1.0, 2.0 * vUv.y - 1.0, -(o.z - uOrigin.z) / uSize.x, 1.0);
}`;
const CUT_FS = `#version 300 es
precision highp float;
uniform sampler2D uVideo;
in vec2 vUv;
in float vMask;
out vec4 color;
void main() { color = vec4(texture(uVideo, vUv).rgb * (1.0 - vMask), 1.0 - vMask); }`;
// pass 2: holes filled from the coarser levels (each level normalised by its own coverage)
const FILL_FS = `#version 300 es
precision highp float;
uniform sampler2D uCut, uVideo;
uniform float uCenter, uShift;  // nose centre and the shift to the cheek beside it (image x, 0..1)
in vec2 vUv;
out vec4 color;
void main() {
  vec4 s = textureLod(uCut, vUv, 0.0);
  vec3 fill = vec3(0.0);
  float got = 0.0;
  for (int l = 1; l < 12; l++) {
    vec4 c = textureLod(uCut, vUv, float(l));
    float w = (1.0 - got) * clamp(c.a * 3.0, 0.0, 1.0);
    fill += w * c.rgb / max(c.a, 1e-4);
    got += w;
  }
  fill /= max(got, 1e-4);
  // pores and hairs: the fine detail of the cheek beside the nose (only where that cheek is itself kept)
  vec2 qa = vUv - vec2(uShift, 0.0), qb = vUv + vec2(uShift, 0.0);
  float wa = textureLod(uCut, qa, 0.0).a, wb = textureLod(uCut, qb, 0.0).a;
  // pores only: strong edges there (an alar crease, a fold) are clipped, else they show as arcs on the cheek
  vec3 da = clamp(texture(uVideo, qa).rgb - textureLod(uVideo, qa, 3.0).rgb, -0.035, 0.035);
  vec3 db = clamp(texture(uVideo, qb).rgb - textureLod(uVideo, qb, 3.0).rgb, -0.035, 0.035);
  fill += (wa * da + wb * db) / max(wa + wb, 1e-3) * min(wa + wb, 1.0);
  color = vec4(s.rgb + (1.0 - s.a) * fill, 1.0);
}`;

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const cache = {};
  return { p, u: (name) => (cache[name] ??= gl.getUniformLocation(p, name)) };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const value = (id) => Number($(id).value) / 100;

// ---- landmarks: One Euro filter per coordinate (steady when still, quick when moving)
const euro = { x: null, dx: null, t: 0 };
function filter(raw, t) {
  if (!euro.x || t - euro.t > 0.5) { euro.x = raw.slice(); euro.dx = new Float32Array(raw.length); euro.t = t; return euro.x; }
  const dt = Math.max(t - euro.t, 1 / 120);
  euro.t = t;
  const a = (fc) => 1 / (1 + 1 / (2 * Math.PI * fc * dt));
  const ad = a(1.0);
  for (let i = 0; i < raw.length; i++) {
    const d = (raw[i] - euro.x[i]) / dt;
    euro.dx[i] += ad * (d - euro.dx[i]);
    euro.x[i] += a(1.2 + 0.02 * Math.abs(euro.dx[i])) * (raw[i] - euro.x[i]);
  }
  return euro.x;
}

// ---- library noses
const noses = {};
async function loadNose(id) {
  const meta = await (await fetch(`lens/${id}.json`)).json();
  const buf = await (await fetch(`lens/${id}.bin`)).arrayBuffer();
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(buf, 0, meta.vertices * 7), gl.STATIC_DRAW);
  for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 28, i * 12); }
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(buf, meta.vertices * 28, meta.indices), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  const v = new Float32Array(buf, 0, meta.vertices * 7);
  let top = -1e9;
  for (let i = 0; i < meta.vertices; i++) if (v[i * 7 + 6] > 0.5) top = Math.max(top, v[i * 7 + 1]);
  noses[id] = { meta, vao, top, v: v.slice(), idx: new Uint16Array(buf, meta.vertices * 28, meta.indices).slice() };
}

// ---- head frame; the person's own measurements, averaged over time (they do not change)
function headFrame(p) {
  const y = norm(sub(p[168], p[2]));
  const r = sub(p[263], p[33]);
  const x = norm(sub(r, y.map((v) => v * dot(r, y))));
  return [x, y, cross(x, y)];
}
const MEASURED = [8, 168, 6, 2, 133, 362];
let measure = null, measureCount = 0;
function remember(lp) {
  const k = Math.max(1 / ++measureCount, 1 / 90);
  if (!measure) measure = MEASURED.map((i) => lp[i].slice());
  else MEASURED.forEach((i, j) => { for (let d = 0; d < 3; d++) measure[j][d] += k * (lp[i][d] - measure[j][d]); });
}

// canon placement (port of onface/place2.py) from the averaged measurements
function placement(meta) {
  const [m8, m168, m6, sn, e1, e2] = measure;
  const nas = [m8, m168, m6].reduce((a, b) => (b[2] < a[2] ? b : a)); // deepest point between the eyes
  const eyes = Math.hypot(...sub(e1, e2));
  const [, yN, zN] = meta.nasion, [, yT, zT] = meta.tip, [, ySn, zSn] = meta.subnasale;
  const sy = (nas[1] - sn[1]) / (yN - ySn);
  const sx = eyes / (2 * meta.ha);
  const a = zT - meta.z_ac, b = sy * (yN - yT), c = zT - zN;
  const sz = clamp(0.6 * b / Math.sqrt(Math.max(a * a - 0.36 * c * c, 1e-9)), 0.9 * sy, 1.1 * sy);
  // pitch about the nasion: the library subnasale onto the own subnasale (at most 20 degrees)
  const lib = Math.atan2((zSn - zN) * sz, (ySn - yN) * sy), own = Math.atan2(sn[2] - nas[2], sn[1] - nas[1]);
  const t = clamp(own - lib, -0.35, 0.35), co = Math.cos(t), si = Math.sin(t);
  return { scale: [sx, sy, sz], nasion: [0, nas[1], nas[2]], pitch: [1, 0, 0, 0, co, si, 0, -si, co], L: nas[1] - sn[1], eyes };
}

// ---- height maps of the face in the head frame: as it is (orig) and with the old nose pressed to a membrane (base)
let faces = null;
const raw = new Float32Array(GRID * GRID), mask = new Float32Array(GRID * GRID), orig = new Float32Array(GRID * GRID), base = new Float32Array(GRID * GRID), known = new Uint8Array(GRID * GRID);
function rowFill(map, ok) {
  for (let v = 0; v < GRID; v++) {
    const row = v * GRID;
    let last = -1;
    for (let u = 0; u <= GRID; u++) {
      if (u < GRID && !ok[row + u]) continue;
      const za = last >= 0 ? map[row + last] : u < GRID ? map[row + u] : 0, zb = u < GRID ? map[row + u] : za;
      for (let m = last + 1; m < u; m++) map[row + m] = za + (zb - za) * (m - last) / (u - last);
      last = u;
    }
  }
}
// max height of a triangle into a head-frame grid
function raster(A, B, C, map, x0, y0, sx, sy) {
  const ax = (A[0] - x0) * sx, ay = (A[1] - y0) * sy, bx = (B[0] - x0) * sx, by = (B[1] - y0) * sy, cx = (C[0] - x0) * sx, cy = (C[1] - y0) * sy;
  const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  if (Math.abs(d) < 1e-9) return;
  const u0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), u1 = Math.min(GRID - 1, Math.ceil(Math.max(ax, bx, cx)));
  const v0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), v1 = Math.min(GRID - 1, Math.ceil(Math.max(ay, by, cy)));
  for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) {
    const px = u + 0.5, py = v + 0.5;
    const w0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d, w1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d, w2 = 1 - w0 - w1;
    if (w0 < -0.01 || w1 < -0.01 || w2 < -0.01) continue;
    const z = w0 * A[2] + w1 * B[2] + w2 * C[2];
    if (z > map[v * GRID + u]) map[v * GRID + u] = z;
  }
}
function heightMaps(lp, place) {
  const L = place.L, x0 = -0.9 * L, x1 = 0.9 * L, y0 = place.nasion[1] - 1.35 * L, y1 = place.nasion[1] + 0.3 * L;
  const sx = GRID / (x1 - x0), sy = GRID / (y1 - y0);
  orig.fill(-1e9);
  for (const [i, j, k] of faces) raster(lp[i], lp[j], lp[k], orig, x0, y0, sx, sy);
  // footprint of the old nose: narrow at the root, own alar width (+15 %) from 70 % of the length down
  const ha = FOOT * Math.max(...ALAR.map((i) => Math.abs(lp[i][0])));
  const top = 0.3 * place.eyes, yN = place.nasion[1];
  const covered = new Uint8Array(GRID * GRID);
  for (let v = 0; v < GRID; v++) {
    const y = y0 + (v + 0.5) / sy, t = (yN - y) / L;
    const w = t < -0.05 || t > 1.05 ? -1 : top + (ha - top) * clamp(t / 0.7, 0, 1);
    for (let u = 0; u < GRID; u++) {
      const x = x0 + (u + 0.5) / sx, k = v * GRID + u;
      covered[k] = orig[k] > -1e8 ? 1 : 0;
      known[k] = covered[k] && Math.abs(x) > w ? 1 : 0;
    }
  }
  rowFill(orig, covered);
  base.set(orig);
  rowFill(base, known);
  for (let it = 0; it < 40; it++) for (let v = 1; v < GRID - 1; v++) for (let u = 1; u < GRID - 1; u++) {
    const k = v * GRID + u;
    if (!known[k]) base[k] = 0.25 * (base[k - 1] + base[k + 1] + base[k - GRID] + base[k + GRID]);
  }
  // the membrane never rises above the original face, and the root (where the new nose fades in) keeps the own skin
  for (let v = 0; v < GRID; v++) {
    const t = clamp((yN - (y0 + (v + 0.5) / sy)) / (0.4 * L), 0, 1), w = t * t * (3 - 2 * t);
    for (let u = 0, k = v * GRID; u < GRID; u++, k++) base[k] = orig[k] + w * (Math.min(base[k], orig[k]) - orig[k]);
  }
  // where the old nose is painted out: its footprint, a little wider (alar creases), soft edge, own skin at the root
  const tmp = new Float32Array(GRID * GRID);
  for (let k = 0; k < GRID * GRID; k++) mask[k] = covered[k] && !known[k] ? 1 : 0;
  for (let pass = 0; pass < 5; pass++) {
    tmp.set(mask);
    for (let v = 1; v < GRID - 1; v++) for (let u = 1; u < GRID - 1; u++) {
      const k = v * GRID + u, nb = [tmp[k - 1], tmp[k + 1], tmp[k - GRID], tmp[k + GRID]];
      mask[k] = pass < 3 ? Math.max(tmp[k], ...nb) : (2 * tmp[k] + nb[0] + nb[1] + nb[2] + nb[3]) / 6;
    }
  }
  for (let v = 0; v < GRID; v++) {
    const t = clamp((yN - (y0 + (v + 0.5) / sy)) / (0.4 * L), 0, 1), w = t * t * (3 - 2 * t);
    for (let u = 0, k = v * GRID; u < GRID; u++, k++) mask[k] *= w;
  }
  const maskAt = (x, y) => {
    const u = Math.round((x - x0) * sx - 0.5), v = Math.round((y - y0) * sy - 0.5);
    return u < 0 || v < 0 || u >= GRID || v >= GRID ? 0 : mask[v * GRID + u];
  };
  // skin behind the new nose is pushed back under its surface (as onface/push.py), feathered into an alar crease
  const nose = noses[current], m = nose.meta, nv = nose.v, P = place.pitch, S = place.scale, n = m.vertices;
  const hp = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const dx = (nv[i * 7] - m.nasion[0]) * S[0], dy = (nv[i * 7 + 1] - m.nasion[1]) * S[1], dz = (nv[i * 7 + 2] - m.nasion[2]) * S[2];
    hp[i * 3] = dx; hp[i * 3 + 1] = place.nasion[1] + P[4] * dy + P[7] * dz; hp[i * 3 + 2] = place.nasion[2] + P[5] * dy + P[8] * dz;
  }
  const noseZ = new Float32Array(GRID * GRID).fill(-1e9), push = new Float32Array(GRID * GRID);
  for (let t = 0; t < nose.idx.length; t += 3) {
    const [i, j, k] = [nose.idx[t], nose.idx[t + 1], nose.idx[t + 2]];
    if (nv[i * 7 + 6] < 0.99 || nv[j * 7 + 6] < 0.99 || nv[k * 7 + 6] < 0.99) continue; // extension walls never push
    raster([hp[i * 3], hp[i * 3 + 1], hp[i * 3 + 2]], [hp[j * 3], hp[j * 3 + 1], hp[j * 3 + 2]], [hp[k * 3], hp[k * 3 + 1], hp[k * 3 + 2]], noseZ, x0, y0, sx, sy);
  }
  raw.set(base);
  const margin = 0.02 * L;
  for (let k = 0; k < GRID * GRID; k++) push[k] = noseZ[k] > -1e8 ? Math.max(0, base[k] - (noseZ[k] - margin)) : 0;
  const under = push.slice();
  for (let pass = 0; pass < 5; pass++) {
    tmp.set(push);
    for (let v = 1; v < GRID - 1; v++) for (let u = 1; u < GRID - 1; u++) {
      const k = v * GRID + u, nb = [tmp[k - 1], tmp[k + 1], tmp[k - GRID], tmp[k + GRID]];
      push[k] = pass < 2 ? Math.max(tmp[k], ...nb) : Math.max(under[k], (2 * tmp[k] + nb[0] + nb[1] + nb[2] + nb[3]) / 6);
    }
  }
  for (let v = 0; v < GRID; v++) {
    const t = clamp((yN - (y0 + (v + 0.5) / sy)) / (0.4 * L), 0, 1), w = t * t * (3 - 2 * t);
    for (let u = 0, k = v * GRID + u; u < GRID; u++, k++) base[k] -= DEBUG === 5 ? 0 : w * push[k];
  }
  const sample = (x, y) => {
    const gx = clamp((x - x0) * sx - 0.5, 0, GRID - 1.001), gy = clamp((y - y0) * sy - 0.5, 0, GRID - 1.001);
    const u = Math.floor(gx), v = Math.floor(gy), fx = gx - u, fy = gy - v, k = v * GRID + u;
    const top2 = base[k] + fx * (base[k + 1] - base[k]), bottom = base[k + GRID] + fx * (base[k + GRID + 1] - base[k + GRID]);
    const kk = Math.round(gy) * GRID + Math.round(gx);
    return { z: top2 + fy * (bottom - top2), inside: !known[kk] || push[kk] > 0 };
  };
  return { grid: [x0, y0, sx / GRID, sy / GRID], cell: [1 / sx, 1 / sy], sample, maskAt, inFootprint: (x, y) => x > x0 && x < x1 && y > y0 && y < y1 };
}

// ---- the fused mask mesh, built once per nose (and again when the averaged measurements settle)
const CELL = 1 / 64; // grid cell of the mask, in nose lengths
const EDGE = 4;      // cells over which the mask fades in at the face outline
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function baryOf(A, B, C, x, y) {
  const d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
  const w0 = ((B[1] - C[1]) * (x - C[0]) + (C[0] - B[0]) * (y - C[1])) / d, w1 = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / d;
  return [w0, w1, 1 - w0 - w1];
}
function coarse(map, maps, x, y) {
  const [gx0, gy0, zx, zy] = maps.grid;
  const gx = clamp((x - gx0) * zx * GRID - 0.5, 0, GRID - 1.001), gy = clamp((y - gy0) * zy * GRID - 0.5, 0, GRID - 1.001);
  const u = Math.floor(gx), v = Math.floor(gy), fx = gx - u, fy = gy - v, k = v * GRID + u;
  const a = map[k] + fx * (map[k + 1] - map[k]), b = map[k + GRID] + fx * (map[k + GRID + 1] - map[k + GRID]);
  return a + fy * (b - a);
}
function toOld(x, y, mp) {
  const [nN, nT, nS, L] = mp.mapNew, [oN, oT, oS] = mp.mapOld;
  let yy;
  if (y >= nT) yy = oN - (nN - y) / (nN - nT) * (oN - oT);
  else if (y >= nS) yy = oT - (nT - y) / (nT - nS) * (oT - oS);
  else yy = oS + (y - nS);
  return [x * (1 + (mp.width - 1) * smooth(0, 0.7, (nN - y) / L)), yy];
}
function buildMask(lp, place, maps, mp, tris) {
  const L = place.L, cell = CELL * L;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const t of tris) for (const i of t) {
    x0 = Math.min(x0, lp[i][0]); x1 = Math.max(x1, lp[i][0]); y0 = Math.min(y0, lp[i][1]); y1 = Math.max(y1, lp[i][1]);
  }
  const nx = Math.ceil((x1 - x0) / cell) + 1, ny = Math.ceil((y1 - y0) / cell) + 1, n = nx * ny;
  const X = (k) => x0 + (k % nx) * cell, Y = (k) => y0 + Math.floor(k / nx) * cell;
  // own face: front-most landmark triangle under every grid point (barycentric), and its height
  const T = new Int32Array(n).fill(-1), Z = new Float32Array(n).fill(-1e9), B = new Float32Array(n * 3);
  const rasterMax = (A, Bp, C, cb) => {
    const d = (Bp[1] - C[1]) * (A[0] - C[0]) + (C[0] - Bp[0]) * (A[1] - C[1]);
    if (Math.abs(d) < 1e-9) return;
    const u0 = Math.max(0, Math.ceil((Math.min(A[0], Bp[0], C[0]) - x0) / cell)), u1 = Math.min(nx - 1, Math.floor((Math.max(A[0], Bp[0], C[0]) - x0) / cell));
    const v0 = Math.max(0, Math.ceil((Math.min(A[1], Bp[1], C[1]) - y0) / cell)), v1 = Math.min(ny - 1, Math.floor((Math.max(A[1], Bp[1], C[1]) - y0) / cell));
    for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) {
      const x = x0 + u * cell, y = y0 + v * cell;
      const w0 = ((Bp[1] - C[1]) * (x - C[0]) + (C[0] - Bp[0]) * (y - C[1])) / d, w1 = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / d, w2 = 1 - w0 - w1;
      if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
      cb(v * nx + u, w0, w1, w2, w0 * A[2] + w1 * Bp[2] + w2 * C[2]);
    }
  };
  tris.forEach(([i, j, k], f) => rasterMax(lp[i], lp[j], lp[k], (q, w0, w1, w2, z) => {
    if (z > Z[q]) { Z[q] = z; T[q] = f; B[q * 3] = w0; B[q * 3 + 1] = w1; B[q * 3 + 2] = w2; }
  }));
  // the own face with the old nose pressed to the membrane (depression taken from the coarse maps)
  // Zr: the own face with the old nose pressed to a smooth membrane, solved on this fine grid (footprint as in
  // heightMaps: narrow at the root, own alar width +15 % from 70 % of the length down), started from the coarse one
  const yN = place.nasion[1], top = 0.3 * place.eyes, ha = FOOT * Math.max(...ALAR.map((i) => Math.abs(lp[i][0])));
  const Zr = Z.slice(), free = new Uint8Array(n);
  for (let q = 0; q < n; q++) {
    if (T[q] < 0) continue;
    const x = X(q), y = Y(q), t = (yN - y) / L;
    const w = t < -0.05 || t > 1.05 ? -1 : top + (ha - top) * clamp(t / 0.7, 0, 1);
    if (Math.abs(x) > w) continue;
    const u = q % nx;
    if (u === 0 || u === nx - 1 || q < nx || q >= n - nx || T[q - 1] < 0 || T[q + 1] < 0 || T[q - nx] < 0 || T[q + nx] < 0) continue;
    free[q] = 1;
    Zr[q] = Z[q] - Math.max(0, coarse(orig, maps, x, y) - coarse(raw, maps, x, y));
  }
  const freeList = [];
  for (let q = 0; q < n; q++) if (free[q]) freeList.push(q);
  for (let it = 0; it < 400; it++) for (const q of freeList) Zr[q] = 0.25 * (Zr[q - 1] + Zr[q + 1] + Zr[q - nx] + Zr[q + nx]);
  // never above the own face; the root keeps the own skin; the border of the footprint eases in over a few cells
  // (no shading line on the cheek beside the alae)
  const df = new Float32Array(n);
  for (let q = 0; q < n; q++) df[q] = free[q] ? 1e9 : 0;
  for (let q = 0; q < n; q++) if (df[q]) df[q] = Math.min(df[q], df[q - 1] + 1, df[q - nx] + 1);
  for (let q = n - 1; q >= 0; q--) if (df[q]) df[q] = Math.min(df[q], df[q + 1] + 1, df[q + nx] + 1);
  for (const q of freeList) {
    const w = smooth(0, 0.4, (yN - Y(q)) / L) * smooth(0, 8, df[q]);
    Zr[q] = Z[q] + w * (Math.min(Zr[q], Z[q]) - Z[q]);
  }
  // the library nose (with its extension walls, which dive into the face) in the same grid
  const nose = noses[current], m = nose.meta, nv = nose.v, P = place.pitch, S = place.scale;
  const hp = [];
  for (let i = 0; i < m.vertices; i++) {
    const dx = (nv[i * 7] - m.nasion[0]) * S[0], dy = (nv[i * 7 + 1] - m.nasion[1]) * S[1], dz = (nv[i * 7 + 2] - m.nasion[2]) * S[2];
    hp.push([dx, place.nasion[1] + P[4] * dy + P[7] * dz, place.nasion[2] + P[5] * dy + P[8] * dz]);
  }
  // nose proper and extension walls in separate maps: the walls only fill a seam where they stand above the
  // unpushed skin, they never add nose where the face already reaches
  const NZ = new Float32Array(n).fill(-1e9), NW = new Float32Array(n).fill(-1e9);
  for (let t = 0; t < nose.idx.length; t += 3) {
    const [i, j, k] = [nose.idx[t], nose.idx[t + 1], nose.idx[t + 2]];
    const wall = nv[i * 7 + 6] < 0.99 || nv[j * 7 + 6] < 0.99 || nv[k * 7 + 6] < 0.99, map = wall ? NW : NZ;
    rasterMax(hp[i], hp[j], hp[k], (q, w0, w1, w2, z) => { if (z > map[q]) map[q] = z; });
  }
  for (let q = 0; q < n; q++) if (NW[q] > Zr[q] && NW[q] > NZ[q]) NZ[q] = NW[q];
  // one surface: smooth union of the face and the nose (eased in at the root)
  // the root eases in from the cut top edge of the nose, so no step remains there
  let yTop = -Infinity;
  for (let i = 0; i < m.vertices; i++) if (nv[i * 7 + 6] > 0.99) yTop = Math.max(yTop, hp[i][1]);
  // the rim of the nose (alae, columella base) comes down onto the skin over a short band instead of ending
  // in a cliff: distance (cells) from the outside of the nose footprint
  const dn = new Float32Array(n);
  for (let q = 0; q < n; q++) dn[q] = NZ[q] < -1e8 ? 0 : 1e9;
  for (let q = 0; q < n; q++) if (dn[q]) { const u = q % nx; dn[q] = Math.min(dn[q], (u > 0 ? dn[q - 1] : 0) + 1, (q >= nx ? dn[q - nx] : 0) + 1, (u > 0 && q >= nx ? dn[q - nx - 1] : 0) + 1.41, (u < nx - 1 && q >= nx ? dn[q - nx + 1] : 0) + 1.41); }
  for (let q = n - 1; q >= 0; q--) if (dn[q]) { const u = q % nx; dn[q] = Math.min(dn[q], (u < nx - 1 ? dn[q + 1] : 0) + 1, (q + nx < n ? dn[q + nx] : 0) + 1, (u < nx - 1 && q + nx < n ? dn[q + nx + 1] : 0) + 1.41, (u > 0 && q + nx < n ? dn[q + nx - 1] : 0) + 1.41); }
  const RIM = 0.07 / CELL; // cells
  const ks = Math.max(value('soft'), 0.01) * L;
  const Zf = new Float32Array(n), W = new Float32Array(n);
  for (let q = 0; q < n; q++) {
    if (T[q] < 0) continue;
    if (NZ[q] < -1e8) { Zf[q] = Zr[q]; continue; }
    const wr = smooth(0, 0.25, (yTop - Y(q)) / L) * smooth(0, RIM, dn[q]);
    const zn = Zr[q] + wr * (NZ[q] - Zr[q]), diff = zn - Zr[q];
    const h = Math.max(ks - Math.abs(diff), 0) / ks;
    Zf[q] = Math.max(Zr[q], zn) + h * h * ks / 4;
    W[q] = smooth(0, 0.25, (yTop - Y(q)) / L) * smooth(0, 0.5 * RIM, dn[q]) * smooth(-ks, ks, NZ[q] - Zr[q]);
  }
  // normals from slightly smoothed heights (the landmark mesh is faceted); same smoothing old and new
  const blur = (src) => {
    let a = src.slice();
    for (let pass = 0; pass < 3; pass++) {
      const b = a.slice();
      for (let q = 0; q < n; q++) {
        if (T[q] < 0) continue;
        let s = 0, c = 0;
        for (const o of [-nx - 1, -nx, -nx + 1, -1, 0, 1, nx - 1, nx, nx + 1]) {
          const r = q + o;
          if (r >= 0 && r < n && T[r] >= 0 && Math.abs((r % nx) - (q % nx)) <= 1) { s += a[r]; c++; }
        }
        b[q] = s / c;
      }
      a = b;
    }
    return a;
  };
  const sZ = blur(Z), sZf = blur(Zf), sZr = blur(Zr);
  // cavities of the new shape (alar creases, nostrils): how far the surface lies below its wider neighbourhood
  // (of the change only, so the face outline and the eyes are never darkened)
  const lift = Zf.map((z, q) => z - Zr[q]);
  let wide = lift;
  for (let i = 0; i < 3; i++) wide = blur(wide);
  const normal = (map, q) => {
    const u = q % nx, ok = (r) => r >= 0 && r < n && T[r] >= 0;
    const l = u > 0 && ok(q - 1) ? q - 1 : q, r = u < nx - 1 && ok(q + 1) ? q + 1 : q;
    const dn = ok(q - nx) ? q - nx : q, up = ok(q + nx) ? q + nx : q;
    const dx = r === l ? 0 : (map[r] - map[l]) / ((r - l) * cell), dy = up === dn ? 0 : (map[up] - map[dn]) / ((up - dn) / nx * cell);
    return norm([-dx, -dy, 1]);
  };
  // edge fade: chamfer distance to the outside of the face
  const dist = new Float32Array(n);
  for (let q = 0; q < n; q++) dist[q] = T[q] < 0 ? 0 : 1e9;
  for (let q = 0; q < n; q++) if (dist[q]) { const u = q % nx; dist[q] = Math.min(dist[q], (u > 0 ? dist[q - 1] : 0) + 1, (q >= nx ? dist[q - nx] : 0) + 1); }
  for (let q = n - 1; q >= 0; q--) if (dist[q]) { const u = q % nx; dist[q] = Math.min(dist[q], (u < nx - 1 ? dist[q + 1] : 0) + 1, (q + nx < n ? dist[q + nx] : 0) + 1); }
  // eyes, brows, lips (kept from the photo): 1 inside the grown outline, easing out over 0.04 eye distances
  const eyeD = Math.hypot(...sub(lp[263], lp[33]));
  const feature = (x, y) => {
    let best = 0;
    for (const [ids, grow] of FEATURES) {
      const P = ids.map((i) => lp[i]);
      let inside = false, d = Infinity;
      for (let a = 0, b = P.length - 1; a < P.length; b = a++) {
        const [ax, ay] = P[a], [bx, by] = P[b];
        if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
        const ex = bx - ax, ey = by - ay, t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1), 0, 1);
        d = Math.min(d, Math.hypot(x - ax - t * ex, y - ay - t * ey));
      }
      const s = (inside ? -d : d) / eyeD;
      best = Math.max(best, 1 - smooth(grow, grow + 0.04, s));
    }
    return best;
  };
  // flat mode: soft, wide cavity darkening (a thin dark rim reads as a drawn outline)
  let cav = Float32Array.from(lift, (l, q) => Math.max(0, wide[q] - l) / (0.03 * L));
  for (let i = 0; i < 3; i++) cav = blur(cav);
  // nostrils: depressions of the new nose (closing of the height map minus the height), below the tip only
  // (the corners where the nose walls meet the cheeks are depressions too, higher up and at the faded rim)
  const nost = new Float32Array(n);
  {
    const R = 6, filt = (src, op) => {
      const a = new Float32Array(n), b = new Float32Array(n);
      for (let q = 0; q < n; q++) { const u = q % nx; let m = src[q]; for (let k = -R; k <= R; k++) if (u + k >= 0 && u + k < nx) m = op(m, src[q + k]); a[q] = m; }
      for (let q = 0; q < n; q++) { const v = Math.floor(q / nx); let m = a[q]; for (let k = -R; k <= R; k++) if (v + k >= 0 && v + k < ny) m = op(m, a[q + k * nx]); b[q] = m; }
      return b;
    };
    const closed = filt(filt(Zf, Math.max), Math.min);
    let yTip = 0, zTip = -Infinity;
    for (let q = 0; q < n; q++) if (W[q] > 0.9 && Zf[q] > zTip) { zTip = Zf[q]; yTip = Y(q); }
    const inside = new Uint8Array(n);
    for (let q = 0; q < n; q++) {
      const y = Y(q);
      inside[q] = W[q] > 0.6 && y < yTip && y > yTip - 0.35 * L && closed[q] - Zf[q] > 0.015 * L ? 1 : 0;
    }
    // distance from the rim inwards along the surface (pixels; the depth into the nostril counts), chamfer passes
    const dd = Float32Array.from(inside, (v) => (v ? 1e9 : 0));
    const step = (q, r, len) => dd[r] + Math.hypot(len * cell, Zf[q] - Zf[r]);
    const fw = [[-1, 1], [-nx, 1], [-nx - 1, 1.41], [-nx + 1, 1.41]];
    for (let round = 0; round < 3; round++) {
      for (let q = nx + 1; q < n - nx - 1; q++) if (inside[q]) for (const [o, len] of fw) dd[q] = Math.min(dd[q], step(q, q + o, len));
      for (let q = n - nx - 2; q > nx; q--) if (inside[q]) for (const [o, len] of fw) dd[q] = Math.min(dd[q], step(q, q - o, len));
    }
    const mmPerPx = EYE_CORNERS_MM / Math.hypot(...sub(lp[263], lp[33]));
    for (let q = 0; q < n; q++) if (inside[q]) nost[q] = smooth(0, NOSTRIL_MM, dd[q] * mmPerPx);
  }
  // vertices
  const remap = new Int32Array(n).fill(-1), data = [];
  let count = 0;
  for (let q = 0; q < n; q++) {
    if (T[q] < 0) continue;
    remap[q] = count++;
    const tri = tris[T[q]], bary = [B[q * 3], B[q * 3 + 1], B[q * 3 + 2]];
    let srcTri = tri, srcBary = bary, nSrc = normal(sZ, q);
    if (W[q] > 0) {
      const [sx, sy] = toOld(X(q), Y(q), mp);
      const r = clamp(Math.round((sy - y0) / cell), 0, ny - 1) * nx + clamp(Math.round((sx - x0) / cell), 0, nx - 1);
      if (T[r] >= 0) {
        srcTri = tris[T[r]];
        srcBary = baryOf(lp[srcTri[0]], lp[srcTri[1]], lp[srcTri[2]], sx, sy);
        nSrc = normal(sZ, r);
      }
    }
    data.push(...tri, ...bary, ...srcTri, ...srcBary, ...normal(sZf, q), ...normal(PAINT || FLAT ? sZr : sZ, q), ...nSrc,
      Zf[q] - Z[q], W[q], PAINT ? clamp(1 - 0.6 * Math.max(0, wide[q] - lift[q]) / (0.03 * L), 0.4, 1) : maps.maskAt(X(q), Y(q)),
      smooth(0, EDGE, dist[q]),
      FLAT ? feature(X(q), Y(q)) : 0, clamp(1 - 0.35 * cav[q], 0.8, 1), FLAT ? nost[q] : 0);
  }
  if (DEBUG) window.__dbg = { nost: [...nost], nx, ny, Z: [...Z], Zr: [...Zr], NZ: [...NZ], W: [...W], Zf: [...Zf] };
  const idx = [];
  for (let v = 0; v < ny - 1; v++) for (let u = 0; u < nx - 1; u++) {
    const a = remap[v * nx + u], b = remap[v * nx + u + 1], c = remap[(v + 1) * nx + u], d = remap[(v + 1) * nx + u + 1];
    if (a >= 0 && b >= 0 && c >= 0 && d >= 0) idx.push(a, b, c, b, d, c);
  }
  return { data: new Float32Array(data), indices: new Uint32Array(idx), eyes: Math.hypot(...sub(lp[263], lp[33])) };
}

// ---- light fitted to the skin: colour = a + b . n per channel (least squares, b damped)
const small = document.createElement('canvas'), smallCtx = small.getContext('2d', { willReadFrequently: true });
let light = null;
function vertexNormals(p) {
  const N = p.map(() => [0, 0, 0]);
  for (const [i, j, k] of faces) {
    const f = cross(sub(p[j], p[i]), sub(p[k], p[i]));
    for (const m of [i, j, k]) for (let d = 0; d < 3; d++) N[m][d] += f[d];
  }
  const s = N[1][2] < 0 ? -1 : 1; // outward: the nose tip faces the camera
  return N.map((n) => norm(n.map((c) => c * s)));
}
function solve4(M, b) {
  const A = M.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 4; c++) {
    let piv = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < 4; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 5; k++) A[r][k] -= f * A[c][k]; }
  }
  return A.map((r, i) => r[4] / r[i]);
}
function fitLight(source, p, N, W, H) {
  const w = 160, h = Math.round(160 * H / W);
  if (small.width !== w || small.height !== h) { small.width = w; small.height = h; }
  smallCtx.drawImage(source, 0, 0, w, h);
  const img = smallCtx.getImageData(0, 0, w, h).data;
  const M = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], rhs = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  for (const i of SKIN) {
    const x = clamp(Math.round(p[i][0] / W * w), 0, w - 1), y = clamp(Math.round(-p[i][1] / H * h), 0, h - 1);
    const f = [1, ...N[i]];
    for (let r = 0; r < 4; r++) { for (let c = 0; c < 4; c++) M[r][c] += f[r] * f[c]; for (let ch = 0; ch < 3; ch++) rhs[ch][r] += f[r] * img[(y * w + x) * 4 + ch] / 255; }
  }
  for (let r = 1; r < 4; r++) M[r][r] += 0.15 * SKIN.length; // keep the light direction modest
  const fit = rhs.map((b) => solve4(M, b));
  const next = { a: fit.map((f) => f[0]), b: fit.map((f) => f.slice(1)) };
  if (!light) { light = next; return; }
  light.a = light.a.map((v, i) => v + 0.3 * (next.a[i] - v));
  light.b = light.b.map((v, i) => v.map((c, j) => c + 0.3 * (next.b[i][j] - c)));
}
const shade = (n) => [0, 1, 2].map((ch) => Math.max(light.a[ch] + dot(light.b[ch], n), 0.05));

// ---- UI
let current = 'man_natural', original = false, compare = false, frozen = false, yaw = 0, tilt = 0;
for (const [id, name] of Object.entries(NOSES)) {
  const b = Object.assign(document.createElement('button'), { textContent: name, className: id === current ? 'on' : '' });
  b.onclick = () => { current = id; for (const o of $('noses').children) o.classList.toggle('on', o === b); };
  $('noses').append(b);
}
for (const input of document.querySelectorAll('label input')) {
  input.value = localStorage.getItem('lens_' + input.id) ?? input.value;
  const show = () => { input.nextElementSibling.textContent = input.value; localStorage.setItem('lens_' + input.id, input.value); };
  input.oninput = show;
  show();
}
$('original').onclick = () => { original = !original; compare = false; $('original').classList.toggle('on', original); $('compare').classList.remove('on'); $('split').hidden = $('splitLine').hidden = true; };
$('compare').onclick = () => {
  compare = !compare; original = false;
  $('compare').classList.toggle('on', compare); $('original').classList.remove('on');
  $('split').hidden = $('splitLine').hidden = !compare;
};
$('split').oninput = () => { $('splitLine').style.left = $('split').value + '%'; };
function setFrozen(on) {
  frozen = on;
  yaw = tilt = 0;
  $('freeze').classList.toggle('on', on);
  $('freeze').textContent = on ? 'ادامه‌ی دوربین' : 'ثابت کن';
}
$('freeze').onclick = () => setFrozen(!frozen);
let drag = null;
canvas.onpointerdown = (e) => {
  if (!frozen) setFrozen(true);
  drag = [e.clientX, e.clientY];
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove = (e) => {
  if (!drag) return;
  yaw -= (e.clientX - drag[0]) * 0.01; // the canvas is mirrored
  tilt = clamp(tilt + (e.clientY - drag[1]) * 0.01, -1, 1);
  drag = [e.clientX, e.clientY];
};
canvas.onpointerup = canvas.onpointercancel = () => { drag = null; };
// rotation of the view about the nasion, in camera space (y up)
function viewMatrix() {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(tilt), sx = Math.sin(tilt);
  // R = Rx(tilt) * Ry(yaw), column-major
  return new Float32Array([cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy]);
}

function faceDrawable(indices) {
  const vao = gl.createVertexArray(), buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 32, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 32, 20);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  const data = new Float32Array(468 * 8);
  return {
    data,
    upload() { gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW); },
    draw() { gl.bindVertexArray(vao); gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0); gl.bindVertexArray(null); },
  };
}

function floatTexture(unit) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

async function start() {
  if (!gl) throw new Error('WebGL2 در دسترس نیست.');
  const faceShader = program(FACE_VS, FACE_FS), maskShader = program(MASK_VS, MASK_FS), bgShader = program(BG_VS, COPY_FS);
  // live landmarks as a 468 x 1 float texture (unit 7), read by the mask vertex shader
  const lmTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE7);
  gl.bindTexture(gl.TEXTURE_2D, lmTex);
  for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
  const lmData = new Float32Array(468 * 3);
  // the mask mesh
  const maskVao = gl.createVertexArray(), maskBuf = gl.createBuffer(), maskIdx = gl.createBuffer();
  let fused = null;
  function uploadMask(m) {
    gl.bindVertexArray(maskVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, maskBuf);
    gl.bufferData(gl.ARRAY_BUFFER, m.data, gl.STATIC_DRAW);
    for (let i = 0; i < 7; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 112, i * 12); }
    gl.enableVertexAttribArray(7); gl.vertexAttribPointer(7, 4, gl.FLOAT, false, 112, 84);
    gl.enableVertexAttribArray(8); gl.vertexAttribPointer(8, 3, gl.FLOAT, false, 112, 100);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, maskIdx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }
  const copyShader = program(QUAD_VS, COPY_FS), cutShader = program(CUT_VS, CUT_FS), fillShader = program(QUAD_VS, FILL_FS);
  const video = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, video);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const baseTex = floatTexture(1), origTex = floatTexture(2), maskTex = floatTexture(5), rawTex = floatTexture(6);
  // render targets for the painted-out image: cut (mipmapped, unit 4) and skin (unit 3)
  const target = (unit, mip) => {
    const t = floatTexture(unit);
    if (mip) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const fb = gl.createFramebuffer();
    return { t, fb, unit, w: 0, h: 0 };
  };
  const cut = target(4, true), skin = target(3, true), depth = gl.createRenderbuffer();
  function resize(tg, W, H) {
    if (tg.w === W && tg.h === H) return;
    tg.w = W; tg.h = H;
    gl.activeTexture(gl.TEXTURE0 + tg.unit);
    gl.bindTexture(gl.TEXTURE_2D, tg.t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, tg.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tg.t, 0);
    if (tg === cut) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, W, H);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  // the head-frame grid as a mesh (for pass 1)
  const gridVao = gl.createVertexArray(), quadVao = gl.createVertexArray();
  gl.bindVertexArray(gridVao);
  const cells = new Float32Array(GRID * GRID * 2), quads = [];
  for (let v = 0; v < GRID; v++) for (let u = 0; u < GRID; u++) {
    cells.set([u, v], (v * GRID + u) * 2);
    if (u < GRID - 1 && v < GRID - 1) { const k = v * GRID + u; quads.push(k, k + 1, k + GRID, k + 1, k + GRID + 1, k + GRID); }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, cells, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(quads), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  function paintOut(scene, W, H) {
    resize(cut, W, H); resize(skin, W, H);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, maskTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, GRID, GRID, 0, gl.RED, gl.FLOAT, mask);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, cut.fb);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(copyShader.p);
    gl.uniform1i(copyShader.u('uVideo'), 0);
    gl.bindVertexArray(quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    const u = cutShader.u;
    gl.useProgram(cutShader.p);
    gl.uniform1i(u('uVideo'), 0);
    gl.uniform1i(u('uOrig'), 2);
    gl.uniform1i(u('uMask'), 5);
    gl.uniform4fv(u('uGrid'), scene.maps.grid);
    gl.uniform2fv(u('uCell'), scene.maps.cell);
    gl.uniform2f(u('uSize'), W, H);
    gl.uniform3fv(u('uOrigin'), scene.origin);
    gl.uniformMatrix3fv(u('uHead'), false, scene.R.flat());
    gl.bindVertexArray(gridVao);
    gl.drawElements(gl.TRIANGLES, quads.length, gl.UNSIGNED_SHORT, 0);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, cut.t);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, skin.fb);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(fillShader.p);
    gl.uniform1i(fillShader.u('uCut'), 4);
    gl.uniform1i(fillShader.u('uVideo'), 0);
    gl.uniform1f(fillShader.u('uCenter'), scene.origin[0] / W);
    gl.uniform1f(fillShader.u('uShift'), 1.6 * scene.haOld / W);
    gl.bindVertexArray(quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, skin.t);
    gl.generateMipmap(gl.TEXTURE_2D); // flat mode reads the light of the photo from a blurred level
  }
  await Promise.all(Object.keys(NOSES).map(loadNose));

  const vision = await import(`${CDN}/vision_bundle.mjs`);
  const files = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
  const tess = vision.FaceLandmarker.FACE_LANDMARKS_TESSELATION;
  faces = [];
  for (let i = 0; i + 2 < tess.length; i += 3) {
    const f = [...new Set(tess.slice(i, i + 3).flatMap((e) => [e.start, e.end]))];
    if (f.length === 3) faces.push(f);
  }
  // the mesh has holes at the eyes: close them with fans so the person's own eyes show
  const fans = EYES.flatMap((ring) => ring.slice(1, -1).flatMap((v, i) => [ring[0], v, ring[i + 2]]));
  const indices = new Uint16Array([...faces.flat(), ...fans]);
  const allTris = [];
  for (let i = 0; i < indices.length; i += 3) allTris.push([indices[i], indices[i + 1], indices[i + 2]]);
  const before = faceDrawable(indices);
  const landmarker = await vision.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: 'face_landmarker.task', delegate: 'GPU' }, runningMode: 'VIDEO', numFaces: 1 });

  const still = new URLSearchParams(location.search).get('still'); // a photo instead of the camera, for testing
  let testView = new URLSearchParams(location.search).get('view')?.split(',').map(Number) ?? null; // yaw,tilt
  let source;
  if (still) {
    source = new Image();
    source.src = still;
    await source.decode();
  } else {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    source = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream });
    await source.play();
  }

  let last = -1, points = null, frame = 0, fps = 0, fpsTime = performance.now(), fpsCount = 0, scene = null, lost = 0;
  const tick = () => {
    if (still) setTimeout(tick, 100); else requestAnimationFrame(tick); // a still photo also runs in a hidden tab
    const W = source.videoWidth || source.naturalWidth, H = source.videoHeight || source.naturalHeight;
    if (!W) return;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const time = still ? frame : source.currentTime;
    const fresh = !frozen && (time !== last || still) && !(still && scene);
    if (fresh) {
      last = time;
      const lm = landmarker.detectForVideo(source, performance.now()).faceLandmarks[0];
      if (lm) {
        lost = 0;
        const raw = new Float32Array(468 * 3);
        for (let i = 0; i < 468; i++) { raw[i * 3] = lm[i].x * W; raw[i * 3 + 1] = -lm[i].y * H; raw[i * 3 + 2] = -lm[i].z * W; }
        const f = filter(raw, performance.now() / 1000);
        points = Array.from({ length: 468 }, (_, i) => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]]);
      } else if (++lost > 30) { points = null; measure = null; measureCount = 0; scene = null; }
      if (points) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, video);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.generateMipmap(gl.TEXTURE_2D);
        scene = build(source, points, W, H, frame++);
        paintOut(scene, W, H);
        if (testView) { setFrozen(true); [yaw, tilt] = testView; testView = null; }
      }
    }
    fpsCount++;
    if (performance.now() - fpsTime > 1000) { fps = fpsCount; fpsCount = 0; fpsTime = performance.now(); }
    $('status').textContent = frozen ? 'با انگشت بچرخانید.' : scene ? `${fps} فریم در ثانیه` : 'صورت خود را جلوی دوربین بگیرید.';

    gl.viewport(0, 0, W, H);
    gl.clearColor(0.055, 0.063, 0.078, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!scene) return;
    const turned = frozen && (yaw !== 0 || tilt !== 0);
    const view = turned ? viewMatrix() : new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const split = Math.round(W * (1 - $('split').value / 100)); // the canvas is mirrored on screen
    gl.disable(gl.BLEND);
    if (DEBUG === 4) { // the painted-out camera image itself (upside down)
      gl.disable(gl.DEPTH_TEST); gl.useProgram(copyShader.p); gl.uniform1i(copyShader.u('uVideo'), 3);
      gl.bindVertexArray(quadVao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.bindVertexArray(null); return;
    }
    // the camera image behind the mask (not when the frozen face is turned by finger: then only the mesh)
    gl.disable(gl.DEPTH_TEST);
    if (!turned) {
      gl.useProgram(bgShader.p);
      gl.uniform1i(bgShader.u('uVideo'), 0);
      gl.bindVertexArray(quadVao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.bindVertexArray(null);
    }
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    if (original || compare) {
      if (compare) { gl.enable(gl.SCISSOR_TEST); gl.scissor(split, 0, W - split, H); }
      if (turned) {
        gl.useProgram(faceShader.p);
        gl.uniform1i(faceShader.u('uVideo'), 0);
        gl.uniform3fv(faceShader.u('uOrigin'), scene.origin);
        gl.uniformMatrix3fv(faceShader.u('uView'), false, view);
        gl.uniform2f(faceShader.u('uSize'), W, H);
        before.draw();
      }
      if (original) return;
      gl.scissor(0, 0, split, H);
      gl.clear(gl.DEPTH_BUFFER_BIT);
    }

    const u = maskShader.u;
    gl.useProgram(maskShader.p);
    gl.uniform1i(u('uVideo'), 0);
    gl.uniform1i(u('uSkin'), 3);
    gl.uniform1i(u('uLm'), 7);
    gl.uniform3fv(u('uOrigin'), scene.origin);
    gl.uniformMatrix3fv(u('uHead'), false, scene.R.flat());
    gl.uniformMatrix3fv(u('uView'), false, view);
    gl.uniform2f(u('uSize'), W, H);
    gl.uniform1f(u('uScale'), scene.eyes / fused.eyes);
    gl.uniform3fv(u('uA'), light.a);
    gl.uniform3fv(u('uBr'), light.b[0]);
    gl.uniform3fv(u('uBg'), light.b[1]);
    gl.uniform3fv(u('uBb'), light.b[2]);
    gl.uniform1i(u('uDebug'), DEBUG);
    gl.uniform1i(u('uPaint'), FLAT ? 2 : PAINT ? 1 : 0);
    {
      const b = light.b, d = [0, 1, 2].map((k) => 0.299 * b[0][k] + 0.587 * b[1][k] + 0.114 * b[2][k]);
      const l = Math.hypot(...d) || 1;
      gl.uniform3f(u('uLight'), d[0] / l, d[1] / l, Math.max(d[2] / l, 0.3));
      gl.uniform1f(u('uBlur'), Math.max(0, Math.log2(scene.eyes / 25)));
      gl.uniform3f(u('uAlb'), ...[0, 1, 2].map((k) => light.a[k] + b[k][2]));
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(maskVao);
    gl.drawElements(gl.TRIANGLES, fused.indices.length, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
    gl.disable(gl.SCISSOR_TEST);
  };

  // per camera frame: head frame, averaged measurements, height maps, light, both face meshes
  function build(src, p, W, H, n) {
    const R = headFrame(p), origin = p[168];
    const lp = p.map((v) => { const d = sub(v, origin); return [dot(R[0], d), dot(R[1], d), dot(R[2], d)]; });
    remember(lp);
    const N0 = vertexNormals(p);
    if (n % 8 === 0 || !light) fitLight(src, p, N0, W, H);
    const place = placement(noses[current].meta);
    const maps = heightMaps(lp, place);
    for (const [tex, map, unit] of [[baseTex, base, 1], [origTex, orig, 2], [rawTex, raw, 6]]) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, GRID, GRID, 0, gl.RED, gl.FLOAT, map);
    }
    for (let i = 0; i < 468; i++) {
      const uv = [p[i][0] / W, -p[i][1] / H];
      before.data.set([...p[i], ...uv, 1, 1, 1], i * 8);
      lmData.set(p[i], i * 3);
    }
    before.upload();
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, lmTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB32F, 468, 1, 0, gl.RGB, gl.FLOAT, lmData);
    // correspondence new nose -> old nose (head frame y of nasion, tip, subnasale; alar widths)
    const haOld = Math.max(...[64, 294, 48, 278].map((i) => Math.abs(lp[i][0]))); // alar rims, not the crease points
    const tipOld = [1, 4, 5].reduce((a, i) => (lp[i][2] > lp[a][2] ? i : a), 4); // most forward point of the old nose
    const map = (pl, meta) => {
      const y = (pt) => pl.nasion[1] + pl.pitch[4] * (pt[1] - meta.nasion[1]) * pl.scale[1] + pl.pitch[7] * (pt[2] - meta.nasion[2]) * pl.scale[2];
      const yN = pl.nasion[1];
      return { mapNew: [yN, y(meta.tip), y(meta.subnasale), pl.L], mapOld: [yN, lp[tipOld][1], lp[2][1], pl.L], width: clamp(haOld / (meta.ha * pl.scale[0]), 0.6, 1.8) };
    };
    // the one-piece mask: rebuilt for a new nose or edge softness, and when the averaged measurements settle
    const soft = value('soft');
    if (!fused || fused.id !== current || fused.soft !== soft || measureCount === 30 || measureCount === 90) {
      const t0 = performance.now();
      fused = buildMask(lp, place, maps, map(place, noses[current].meta), allTris);
      Object.assign(fused, { id: current, soft });
      uploadMask(fused);
      console.log(`mask: ${fused.data.length / 28} vertices, ${fused.indices.length / 3} triangles, ${(performance.now() - t0).toFixed(0)} ms`);
    }
    return { origin, R, maps, map, haOld, eyes: Math.hypot(...sub(p[263], p[33])) };
  }
  tick();
}

start().catch((e) => { console.error(e); $('status').textContent = 'خطا: ' + e.message; });

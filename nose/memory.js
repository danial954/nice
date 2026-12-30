// The memory of the face: the skin of both cheeks as the camera saw it best, laid out flat by the landmarks of the tracker. On a turned head the old nose hides
// a part of the far cheek that a smaller nose would show; that part comes from here, in the light of this picture (owner, Dec 30: the network can only guess it, and it looked like smoke).
// Nothing but textures on the graphics chip: gone with the page, or when the face is away for a while. Knows no nose of its own, so another lens can use it too.
import { ROWS } from './behind.js';
import { program } from './net.js';

/** Landmarks of the ridge, tip, wings and nostrils: triangles with one of them are no cheek. */
export const CORE = new Set([1, 2, 3, 4, 5, 6, 19, 20, 44, 45, 48, 49, 51, 59, 60, 64, 75, 79, 94, 97, 98, 99, 102, 115, 125, 131, 134, 141, 166, 168, 174, 195, 196, 197, 198, 209, 217, 218, 219, 220, 235, 236, 237, 238, 239, 240, 241, 242,
  248, 250, 274, 275, 278, 279, 281, 289, 290, 294, 305, 309, 326, 327, 328, 331, 344, 354, 360, 363, 370, 392, 399, 419, 420, 429, 437, 438, 439, 440, 455, 456, 457, 458, 459, 460, 461, 462]);
const POINTS = 468, MIDDLE = [0, 0.5, -1]; // a point inside the head, in lengths of the nose from its root (face.json)
export const FAR = 5; // degrees from which the nose hides something of one cheek
const FIRM = [10, 18], GONE = [38, 46]; // degrees over which the memory comes in, and goes again: turned further, the far cheek lies behind the nose, and the tracker sees it where the wall is
const LEAST = 2e-5; // of the flat face
const SIDE = 512, GRID = 32, TAPS = 4; // side of the flat face and of the part shown; places at which the light is compared, and samples in each
const EDGE = [0.03, 0.09]; // half sides of the square: from the tracker's outline of the old nose to where the camera surely sees the cheek
const KEEP = 0.12, POOR = 0.15, BETTER = 0.08; // how much of an equally good view is taken; facing the camera less than this is not kept; so much better replaces all
const NEAR = 0.1, WIDE = 0.35, FEW = 0.03, ALL = 0.001; // how far a compared place speaks, in half sides: beside the seam the closest ones decide, further in the cheek around; weight of the wider circle, and of every place everywhere
const TINT = 0.25; // how much of the tint of the light is taken from near by
const UNLIKE = { light: [0.35, 0.8], colour: [0.1, 0.25], rim: 0.04 }; // differences (logarithm) from which a place is no skin; half sides from the outline of the face
const AWAY = 1500; // milliseconds without a face after which it may be somebody else
const f = (v) => v.toFixed(4);

/** Triangles of the tracker's net without the nose, each turned so that its outside faces the camera on a face from the front. edges: pairs of landmarks, mean: the mean face. */
export function cheeks(edges, mean) {
  const near = Array.from({ length: POINTS }, () => new Set()), flat = chart(mean), out = [];
  for (let i = 0; i < edges.length; i += 2) { const [a, b] = [edges[i], edges[i + 1]]; if (a < POINTS && b < POINTS && a !== b) { near[a].add(b); near[b].add(a); } }
  for (let a = 0; a < POINTS; a++) for (const b of near[a]) if (b > a) for (const c of near[a]) if (c > b && near[b].has(c)) {
    if (CORE.has(a) || CORE.has(b) || CORE.has(c)) continue;
    const n = cross(mean[a], mean[b], mean[c]), away = MIDDLE.map((m, i) => (mean[a][i] + mean[b][i] + mean[c][i]) / 3 - m);
    const t = n[0] * away[0] + n[1] * away[1] + n[2] * away[2] > 0 ? [a, b, c] : [a, c, b], [p, q, r] = t.map((k) => [flat[k * 2], flat[k * 2 + 1]]);
    if ((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > LEAST) out.push(...t); // a few at brows and lips fold over their neighbours on the flat face, and showed as dark specks
  }
  return new Uint16Array(out);
}
function cross(a, b, c) {
  const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}
/** Where each landmark lies on the flat face, -1 to 1: unrolled from a cylinder, so that the sides have room too. */
export function chart(mean) {
  const at = mean.map(([x, y, z]) => [Math.atan2(x, z - 1.5 * MIDDLE[2]), y]), range = [0, 1].map((c) => [Math.min(...at.map((p) => p[c])), Math.max(...at.map((p) => p[c]))]);
  return new Float32Array(at.flatMap((p) => p.map((v, c) => ((v - range[c][0]) / (range[c][1] - range[c][0]) * 2 - 1) * 0.98)));
}
/** How squarely each landmark faces the camera, 1 to -1. spot: places in the picture, z towards the camera. */
export function facing(spot, triangles) {
  const sum = new Float32Array(POINTS * 3), out = new Float32Array(POINTS);
  for (let i = 0; i < triangles.length; i += 3) {
    const t = [triangles[i], triangles[i + 1], triangles[i + 2]], n = cross(...t.map((k) => spot[k]));
    for (const k of t) for (let c = 0; c < 3; c++) sum[k * 3 + c] += n[c];
  }
  for (let k = 0; k < POINTS; k++) out[k] = sum[k * 3 + 2] / (Math.hypot(sum[k * 3], sum[k * 3 + 1], sum[k * 3 + 2]) || 1);
  return out;
}

/** 0 at the landmarks on the rim of the net (beside the nose, around the eyes and the mouth), 1 inside: there the memory ends softly. */
export function inside(triangles) {
  const sides = new Map(), out = new Float32Array(POINTS).fill(1);
  for (let i = 0; i < triangles.length; i += 3) for (let k = 0; k < 3; k++) { const a = triangles[i + k], b = triangles[i + (k + 1) % 3], key = Math.min(a, b) * POINTS + Math.max(a, b); sides.set(key, (sides.get(key) || 0) + 1); }
  for (const [key, n] of sides) if (n === 1) out[key % POINTS] = out[Math.floor(key / POINTS)] = 0;
  return out;
}
/** How much the memory is used at this turn of the head, in degrees to either side. */
export function firm(turned) {
  const k = (from, to) => Math.min(1, Math.max(0, (turned - from) / (to - from)));
  return k(...FIRM) * (1 - k(...GONE));
}

/** What the person has shown so far: straight on, and turned to both sides. Tells the page whether to ask for a turn of the head. */
export class Shown {
  constructor() { this.clear(); }
  clear() { Object.assign(this, { front: false, left: 0, right: 0 }); }
  see(yaw) {
    if (Math.abs(yaw) < Shown.FRONT) this.front = true;
    if (this.front) { this.left = Math.max(this.left, -yaw); this.right = Math.max(this.right, yaw); } // a turn before the first look ahead has nothing to compare with
  }
  /** 'front', 'turn' or null when all is there. */
  get lacking() { return !this.front ? 'front' : Math.min(this.left, this.right) < Shown.TURNED ? 'turn' : null; }
}
Shown.FRONT = 8; Shown.TURNED = 18;

// where the old nose stands before the cheek, for shaders that are given uFar and uRims (behind.js): x how far this height has an outline, y the outline of the nose, z that of the face
export const OUTLINE = `uniform float uFar; uniform vec2 uRims[${ROWS}]; uniform vec4 uLine;
vec3 outline(float y) {
  float row = (y * .5 + .5) * ${f(ROWS)} - .5;
  if (row < 0. || row > ${f(ROWS - 1)}) return vec3(0, -9, -9);
  vec2 a = uRims[int(row)], b = uRims[min(int(row) + 1, ${ROWS - 1})];
  float k = fract(row), ha = step(-2., a.y), hb = step(-2., b.y);
  return vec3(mix(ha, hb, k), ha * hb > 0. ? mix(a.y, b.y, k) : max(a.y, b.y), min(a.x, b.x) > -2. ? mix(a.x, b.x, k) : -9.);
}
// 1 on the far side of the line from root to foot of the nose
float beyond(vec2 c) { float t = clamp((c.y - uLine.y) / max(uLine.w - uLine.y, .01), -.5, 1.5), middle = mix(uLine.x, uLine.z, t) * uFar; return smoothstep(middle - .02, middle + .06, c.x * uFar); }
`;
const FLAT_VS = `#version 300 es
layout(location = 0) in vec3 aSpot; layout(location = 1) in vec2 aFlat; layout(location = 2) in float aFacing;
uniform vec4 uAt; uniform vec2 uRight, uSize; out vec2 vSpot, vSquare; out float vFacing;
void main() {
  vec2 d = (aSpot.xy - uAt.xy) / uAt.z;
  vSpot = aSpot.xy / uSize; vSquare = vec2(dot(d, uRight), dot(d, vec2(-uRight.y, uRight.x))); vFacing = aFacing;
  gl_Position = vec4(aFlat, 0., 1.);
}`;
const FLAT_FS = `#version 300 es
precision highp float;
in vec2 vSpot, vSquare; in float vFacing; out vec4 o; uniform sampler2D uA, uB;
${OUTLINE}void main() {
  vec4 old = texelFetch(uB, ivec2(gl_FragCoord.xy), 0);
  vec2 e = min(vSpot, 1. - vSpot);
  float good = clamp(vFacing, 0., 1.) * smoothstep(0., .01, min(e.x, e.y));
  if (uFar != 0.) { vec3 r = outline(vSquare.y); good *= 1. - r.x * beyond(vSquare) * (1. - smoothstep(r.y + ${f(EDGE[0])}, r.y + ${f(EDGE[1])}, vSquare.x * uFar)); }
  float k = good < ${f(POOR)} ? 0. : max(smoothstep(0., ${f(BETTER)}, good - old.a), ${f(KEEP)} * step(old.a, good + .03));
  o = mix(old, vec4(texture(uA, vSpot).rgb, good), k);
}`;
const LAID_VS = `#version 300 es
layout(location = 0) in vec3 aSpot; layout(location = 1) in vec2 aFlat; layout(location = 3) in float aInside;
uniform vec4 uAt; uniform vec2 uRight; out vec2 vFlat; out float vInside;
void main() {
  vec2 d = (aSpot.xy - uAt.xy) / uAt.z;
  vFlat = aFlat * .5 + .5; vInside = aInside;
  gl_Position = vec4(dot(d, uRight), dot(d, vec2(-uRight.y, uRight.x)), -aSpot.z / uAt.z * .2, 1.);
}`;
const LAID_FS = `#version 300 es
precision highp float;
in vec2 vFlat; in float vInside; out vec4 o; uniform sampler2D uA;
void main() { vec4 c = texture(uA, vFlat); float k = smoothstep(${f(POOR)}, ${f(POOR * 2)}, c.a) * smoothstep(0., .7, vInside); o = vec4(c.rgb * k, k); } // times k: between the pixels of its rim nothing dark is mixed in`;
// how much brighter the picture is than the memory (uLevel 0), or how bright the memory is around each place (1), where the camera sees the cheek beside the old nose
const COMPARE_FS = `#version 300 es
precision highp float;
out vec4 o; uniform sampler2D uA, uKept; uniform vec4 uAt; uniform vec2 uRight, uSize; uniform int uLevel;
${OUTLINE}void main() {
  o = vec4(0);
  for (int y = 0; y < ${TAPS}; y++) for (int x = 0; x < ${TAPS}; x++) {
    vec2 p = (floor(gl_FragCoord.xy) + (vec2(x, y) + .5) / ${f(TAPS)}) / ${f(GRID)}, c = p * 2. - 1.;
    vec4 was = texture(uKept, p);
    if (uLevel == 1) { o += vec4(log(was.rgb / max(was.a, .01) + .03) * was.a, was.a); continue; }
    vec3 r = outline(c.y), now = texture(uA, (uAt.xy + (uRight * c.x + vec2(-uRight.y, uRight.x) * c.y) * uAt.z) / uSize).rgb, d = log((now + .03) / (was.rgb / max(was.a, .01) + .03));
    float w = was.a * mix(1., smoothstep(r.y + ${f(EDGE[1])}, r.y + ${f(EDGE[1] * 1.5)}, c.x * uFar), r.x) * mix(.03, 1., beyond(c));
    // no hair, no hand and no wall: another light changes the brightness of skin, not much its colour; and not up to the tracker's outline of the face, which is not that exact
    float most = max(d.r, max(d.g, d.b)), least = min(d.r, min(d.g, d.b));
    w *= (1. - smoothstep(${f(UNLIKE.light[0])}, ${f(UNLIKE.light[1])}, max(most, -least))) * (1. - smoothstep(${f(UNLIKE.colour[0])}, ${f(UNLIKE.colour[1])}, most - least));
    if (r.z > -2.) w *= 1. - smoothstep(r.z - ${f(UNLIKE.rim * 2)}, r.z - ${f(UNLIKE.rim)}, c.x * uFar);
    o += vec4(d * w, w);
  }
  o /= ${f(TAPS * TAPS)};
}`;
const EVEN_FS = `#version 300 es
precision highp float;
out vec4 o; uniform sampler2D uA;
void main() {
  vec4 s = vec4(0, 0, 0, 1e-5), all = s;
  for (int y = 0; y < ${GRID}; y++) for (int x = 0; x < ${GRID}; x++) { vec2 d = (vec2(x, y) + .5 - gl_FragCoord.xy) / ${f(GRID / 2)}; float r = dot(d, d) / 2.; vec4 t = texelFetch(uA, ivec2(x, y), 0); if (t.a > .002) all += vec4(t.rgb / t.a, 1.); s += t * (exp(-r / ${f(NEAR * NEAR)}) + ${f(FEW)} * exp(-r / ${f(WIDE * WIDE)}) + ${f(ALL)}); }
  vec3 one = s.rgb / s.a, whole = all.rgb / all.a; // brightness of the places near by; the tint mostly of the whole face, for a wall colours the far edge of the cheek only
  float bright = dot(one, vec3(1. / 3.));
  o = vec4(bright + mix(whole - dot(whole, vec3(1. / 3.)), one - bright, ${f(TINT)}), 1.);
}`;
const FULL_VS = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;

export class Memory {
  /** edges: the tracker's net, mean: the mean face (face.json). */
  constructor(gl, edges, mean) {
    Object.assign(this, { gl, triangles: cheeks(edges, mean), shown: new Shown(), now: 0, seen: 0, empty: true, ready: 0 });
    this.write = program(gl, FLAT_VS, FLAT_FS); this.lay = program(gl, LAID_VS, LAID_FS); this.compare = program(gl, FULL_VS, COMPARE_FS); this.even = program(gl, FULL_VS, EVEN_FS);
    this.flat = [0, 1].map(() => this.sheet(gl.RGBA8, SIDE)); this.kept = this.sheet(gl.RGBA8, SIDE, true); this.light = [0, 1, 2].map(() => this.sheet(gl.RGBA16F, GRID));
    this.body = gl.createVertexArray(); this.moving = gl.createBuffer(); this.still = gl.createBuffer(); this.index = gl.createBuffer();
    this.values = new Float32Array(POINTS * 4); this.edge = gl.createBuffer();
    gl.bindVertexArray(this.body);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.moving); gl.bufferData(gl.ARRAY_BUFFER, this.values.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 16, 12);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.still); gl.bufferData(gl.ARRAY_BUFFER, chart(mean), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edge); gl.bufferData(gl.ARRAY_BUFFER, inside(this.triangles), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.index); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.triangles, gl.STATIC_DRAW);
    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.none = gl.createVertexArray();
    this.forget();
  }

  sheet(kind, side, deep = false) {
    const gl = this.gl, tex = gl.createTexture(), fbo = gl.createFramebuffer(), depth = deep ? gl.createRenderbuffer() : null;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, kind, side, side);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (deep) { gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, side, side); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth); }
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('memory target');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo, depth, side };
  }

  forget() {
    const gl = this.gl;
    gl.clearColor(0, 0, 0, 0);
    for (const t of this.flat) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.clear(gl.COLOR_BUFFER_BIT); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.shown.clear(); this.empty = true; this.ready = 0;
  }
  /** No face in this picture. */
  lost(time) { this.ready = 0; if (!this.empty && time - this.seen > AWAY) this.forget(); }

  into(t, clear = 0) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.viewport(0, 0, t.side, t.side);
    if (clear) gl.clear(clear);
  }
  use({ p, at }, sq, W, H, far) {
    const gl = this.gl;
    gl.useProgram(p);
    gl.uniform4f(at.uAt, sq.middle[0], sq.middle[1], sq.half, 0); gl.uniform2fv(at.uRight, sq.right);
    if (at.uSize) gl.uniform2f(at.uSize, W, H);
    if (at.uFar) aside(gl, at, far);
  }
  bind(unit, tex) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); }

  /**
   * Looks at this picture, and on a turned head lays the memory on the face of it: textures kept (colour, and how far it is known) and fit (logarithm of the light), both for the square.
   * picture: texture of the camera frame, spot: landmarks (points() of placing.js), sq: the square, yaw: degrees, far: { far, rims, line } or null when nothing is hidden, time: milliseconds.
   */
  look(picture, spot, sq, W, H, yaw, far, time) {
    const gl = this.gl, face = facing(spot, this.triangles);
    this.shown.see(yaw); this.seen = time;
    for (let i = 0; i < POINTS; i++) { this.values.set(spot[i], i * 4); this.values[i * 4 + 3] = face[i]; }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.moving); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.values); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.body);
    this.now ^= 1;
    this.into(this.flat[this.now], gl.COLOR_BUFFER_BIT);
    this.use(this.write, sq, W, H, far);
    this.bind(0, picture); this.bind(1, this.flat[this.now ^ 1].tex);
    gl.drawElements(gl.TRIANGLES, this.triangles.length, gl.UNSIGNED_SHORT, 0);
    this.empty = false;
    this.ready = far ? firm(Math.abs(yaw)) : 0;
    if (this.ready) {
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LESS); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(gl.CCW);
      this.into(this.kept, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      this.use(this.lay, sq, W, H, null);
      this.bind(0, this.flat[this.now].tex);
      gl.drawElements(gl.TRIANGLES, this.triangles.length, gl.UNSIGNED_SHORT, 0);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(this.none);
      for (const level of [0, 1]) {
        this.into(this.light[0]);
        this.use(this.compare, sq, W, H, far);
        gl.uniform1i(this.compare.at.uLevel, level);
        this.bind(0, picture); this.bind(7, this.kept.tex);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        this.into(this.light[1 + level]);
        gl.useProgram(this.even.p);
        this.bind(0, this.light[0].tex);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  get fit() { return this.light[1].tex; }
  /** Logarithm of the remembered colour around each place: the shine of the front view must not stand out from it. */
  get level() { return this.light[2].tex; }

  close() {
    const gl = this.gl;
    for (const t of [...this.flat, this.kept, ...this.light]) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); if (t.depth) gl.deleteRenderbuffer(t.depth); }
    for (const b of [this.moving, this.still, this.edge, this.index]) gl.deleteBuffer(b);
    gl.deleteVertexArray(this.body); gl.deleteVertexArray(this.none);
  }
}

/** Gives a shader with OUTLINE the side that is hidden; null: nothing is. */
export function aside(gl, at, far) {
  gl.uniform1f(at.uFar, far ? far.far : 0);
  if (far) { gl.uniform2fv(at.uRims, far.rims); gl.uniform4fv(at.uLine, far.line); }
}
/** Root and foot of the nose in the square, for uLine. */
export function line(spot, { middle, half, right }) {
  return new Float32Array([168, 2].flatMap((i) => { const x = spot[i][0] - middle[0], y = spot[i][1] - middle[1]; return [(x * right[0] + y * right[1]) / half, (y * right[0] - x * right[1]) / half]; }));
}

// The nose that is drawn, not guessed: the 3D nose of the library lies on the face at the angle of the head (placing.js), and the network only
// gives light, colour and the skin that fills the place of the old nose. So the form is the same in every picture. finish() of tools/lab/nose_lens/model.py does the same sums.
import { apply, laid } from './placing.js';
import { GRID, knots, lying, moves } from './moves.js';
import { ROWS } from './behind.js';
import { WALLS, across, comparable } from './walls.js';
import { Net, SHOW_VS, VS, head, overFS, program, seen } from './net.js';

export const CHANNELS = { input: 28, output: 12 };
const SIDE = 512, SAMPLES = 4, LIGHT = 2, TONE = 16, TAPS = 8, GRAIN = 0.05, FAINT = 0.02, EDGE = [0.06, 0.14]; // side of the maps: twice what the network sees, so that the edge of the nose is sharp on the screen

// The light of the network is coarse (a place in it is some 14 pixels of a phone), so rims, folds and openings are drawn from the 3D nose itself, only on the screen (owner, Dec 30: noses blurred, forms all alike).
// Only lighter, never darker than the network's light, but for the openings: painted shades beside the bridge, in the folds and at the outline looked dirty on the phone (owner, Dec 30).
// side: light on what leans more than its surroundings; fold, bulge: hollows get less of it, rims more; reach: of the surroundings; inward: how far from the outline its light is read; from, to: where an opening begins and is whole; dark: how dark it is; soft: its rim, drawn from triangles, is evened out so far around; warm: shade on skin takes less from the red than from the blue
const RELIEF = { side: 0.65, fold: 0.3, bulge: 0.18, reach: 0.03, most: 1.35, inward: 0.006, above: 0.12, places: 12, from: 0.07, to: 0.85, dark: 0.88, least_dark: 0.76, darkest: 0.94, soft: 0.007, warm: [0.85, 1.05, 1.12] };
const USUAL = [[0.5, 0.3], [0.42, 0.45], [0.58, 0.45], [0.42, 0.6], [0.58, 0.6]], LUMA = [0.3, 0.59, 0.11], STRONG = { light: 0.3, dark: 0.75, below: [0.1, 0.45], held: 0.6, side: 0.6, even: 0.35 }; // places of the square whose mean light counts as neither lit nor in shadow; brightness of a colour; the user's strong shading. side: how much larger the real difference of the two walls gets; even: how much of it goes to what the network darkens on both sides alike; how much of it the lit side gets, how far (logarithm) it may darken at most, and from which slope downwards it lets go: there lie the lip's skin and the strip between the nostrils, which got shining spots (owner, Dec 30)
const SIDES = { near: 0.25, reach: 0.03, most: 0.45, slope: 0.55 }; // light on the walls: the new nose is read a little nearer to its middle; size of a place, in half sides; largest difference taken over (logarithm); how far a wall looks aside
const BELOW = { reach: 0.85, cubed: 3, under: 0.75, slope: [0, 0.6], away: [0.6, 0.8] }; // round the openings (reach: in distances from one to the other) and underneath the network's light is not used: its dark spots lay beside the drawn openings, looked like a second pair and changed with every small turn (owner's phone, Dec 31)
const STRIP = 0.1; // half of the strip between the nostrils and its rims, in lengths of the nose (0.5 cm)
const BEYOND = 0.22, SOFT = 0.04, GAP = [0.05, 0.2]; // half sides of the square: how far beyond the tracker's outline of the old nose the room surely begins; how softly the cheek ends; how wide the gap between both outlines must be: at the root there is none
const f = (v) => v.toFixed(4);

/** Middle of the left and of the right opening on the 3D nose: points in the layout of mesh.points, the seventh number says how much of an opening a point is. */
export function holes(points) {
  const sums = [new Array(7).fill(0), new Array(7).fill(0)];
  for (let i = 0; i < points.length; i += 8) { const w = points[i + 6], s = sums[points[i] < 0 ? 0 : 1]; if (w > 0.5) { for (let c = 0; c < 6; c++) s[c] += w * points[i + c]; s[6] += w; } }
  return sums.map((s) => ({ at: s.slice(0, 3).map((v) => v / s[6]), faces: s.slice(3, 6).map((v) => v / Math.hypot(...s.slice(3, 6))) }));
}
/**
 * The same in the square, and how far round them the network's light is not used: by their distance on the nose, so it does not change with the turn of the head.
 * seen: 0 where the openings look down and not to the camera (lowered head): the tip lies there in the picture, and it lost its form.
 */
export function around(pair, m) {
  const [p, q] = pair.map(({ at }) => apply(m.points, at).map((c, i) => c + m.shift[i])), [a, b] = pair.map(({ at }) => at);
  const away = pair.map(({ faces }) => { const n = apply(m.normals, faces); return n[1] / Math.hypot(...n); }), k = Math.min(1, Math.max(0, (BELOW.away[1] - (away[0] + away[1]) / 2) / (BELOW.away[1] - BELOW.away[0])));
  return { at: [p[0], p[1], q[0], q[1]], far: BELOW.reach * Math.hypot(m.points[1], m.points[4], m.points[7]) * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), seen: k * k * (3 - 2 * k), away: (away[0] + away[1]) / 2 };
}

/** The file of light_mesh.py. */
export function readMesh(buffer) {
  const [points, triangles] = new Uint32Array(buffer, 0, 2), e = new Float32Array(buffer, 8, 6);
  if (buffer.byteLength !== 32 + points * 32 + triangles * 12) throw new Error('3D nose: another size');
  return { root: [...e.slice(0, 3)], foot: [...e.slice(3)], points: new Float32Array(buffer, 32, points * 8), triangles: new Uint32Array(buffer, 32 + points * 32, triangles * 3) };
}

const MESH_VS = `#version 300 es
layout(location = 0) in vec3 aPlace; layout(location = 1) in vec3 aNormal; layout(location = 2) in vec2 aExtra;
uniform mat3 uPoints, uNormals; uniform vec3 uShift; uniform vec4 uStrip; out vec3 vNormal; out vec2 vExtra;
void main() {
  // the strip between the nostrils does not get broader with the nose: uStrip = root and foot (down), its half width, how much broader the nose is made
  float down = (aPlace.y - uStrip.x) / (uStrip.y - uStrip.x), hold = exp(-pow(abs(aPlace.x) / uStrip.z, 4.)) * smoothstep(.68, .78, down) * smoothstep(1.2, 1.05, down);
  vec3 p = uPoints * vec3(aPlace.x * mix(1., 1. / uStrip.w, hold), aPlace.yz) + uShift;
  vNormal = uNormals * aNormal; vExtra = aExtra;
  gl_Position = vec4(p.xy, -p.z * .25, 1.);
}`;
// inner walls that lie just under the skin face away
const MESH_FS = `#version 300 es
precision highp float;
in vec3 vNormal; in vec2 vExtra; out vec4 o;
void main() {
  if (vNormal.z < -.05) discard;
  vec3 n = normalize(vNormal);
  o = vec4(n.xy * vExtra.y / 2. + .5, vExtra.x * vExtra.y, vExtra.y);
}`;
/** Mean of size x size places of one tile after the other, from tile `first` on. */
const MEAN_FS = `${head(false)}uniform int uFrom, uTimes;
void main() {
  ivec2 p = HERE * uTimes;
  highp vec4 s = vec4(0);
  for (int y = 0; y < uTimes; y++) for (int x = 0; x < uTimes; x++) s += texelFetch(uA, ivec2(p.x + x + (vTile + uFrom) * uSide * uTimes, p.y + y), 0);
  o = s / float(uTimes * uTimes);
}`;
/** The colour of the face around a place: the picture on a grid of 16 x 16. */
const TONE_FS = `#version 300 es
precision highp float;
uniform sampler2D uA; uniform vec4 uAt; uniform vec2 uRight, uSize; out vec4 o;
void main() {
  vec3 s = vec3(0);
  for (int y = 0; y < ${TAPS}; y++) for (int x = 0; x < ${TAPS}; x++) {
    vec2 c = ((floor(gl_FragCoord.xy) + (vec2(x, y) + .5) / ${TAPS}.) / ${TONE}. * 2. - 1.) * uAt.z;
    s += texture(uA, (uAt.xy + uRight * c.x + vec2(-uRight.y, uRight.x) * c.y) / uSize).rgb;
  }
  o = vec4(s / ${TAPS * TAPS}., 1.);
}`;
// How much more light the second wall of the person's own nose gets than the first, beyond what the network has already given the new one: worked out once a picture, in the corners
const FINISH_VS = SHOW_VS.replace('out vec2 vAt;', `out vec2 vAt; flat out vec2 vSide;
uniform sampler2D uA, uLight, uTone; uniform float uSide, uCompare; uniform vec2 uWalls[${WALLS.length}];
const vec3 LUMA = vec3(${LUMA.map(f)});
float own(vec2 c) {
  float sum = 0.;
  for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 q = c + vec2(x, y) * ${f(SIDES.reach)} / 1.5; sum += dot(texture(uA, (uAt.xy + (uRight * q.x + vec2(-uRight.y, uRight.x) * q.y) * uAt.z) / uSize).rgb, LUMA); }
  return sum;
}
float given(vec2 c) { vec2 p = c * .5 + .5; float side = uSide / ${LIGHT}.; return dot(texture(uTone, p).rgb + texture(uLight, vec2(clamp(p.x * side, .5, side - .5) / (2. * side), p.y)).yzw, LUMA); }
`).replace('vAt = c;', `vAt = c; vSide = vec2(0);
  if (uCompare > 0.) {
    vec4 sum = vec4(.001);
    for (int i = 0; i < ${WALLS.length / 2}; i++) {
      vec2 a = uWalls[i], b = uWalls[i + ${WALLS.length / 2}], mid = (a + b) / 2.;
      sum += vec4(own(a), own(b), given(mix(a, mid, ${f(SIDES.near)})), given(mix(b, mid, ${f(SIDES.near)})));
    }
    float real = log(sum.y / sum.x); // half the difference that is missing, and half the real one: what the user's stronger shading makes larger
    vSide = uCompare * clamp(vec2(real - log(max(sum.w, .01) / max(sum.z, .01)), real), -${f(SIDES.most)}, ${f(SIDES.most)}) / 2.;
  }`);
const FINISH_FS = `#version 300 es
precision highp float;
in vec2 vAt; flat in vec2 vSide; out vec4 o; uniform vec3 uAcross;
uniform sampler2D uA, uNet, uCalm, uLight, uMaps, uTone, uMoves; uniform vec4 uAt; uniform vec2 uRight, uSize; uniform float uSide, uStrength, uFar, uShade; uniform vec2 uRims[${ROWS}]; uniform vec4 uHoles; uniform vec2 uNear;
float around(vec2 hole) { float d = length(vAt * 2. - 1. - hole) / uNear.x; return uNear.y * exp(-pow(d, ${f(BELOW.cubed)})); }
${seen}vec3 skin(vec2 c) { return texture(uA, (uAt.xy + (uRight * c.x + vec2(-uRight.y, uRight.x) * c.y) * uAt.z) / uSize).rgb; }
vec4 tile(sampler2D t, vec2 p, float side, float k, float n) { return texture(t, vec2((clamp(p.x * side, .5, side - .5) + k * side) / (n * side), p.y)); }
vec3 shade(float k) { return pow(vec3(k), vec3(${RELIEF.warm.map(f)})); }
void main() {
  vec2 e = min(vAt, 1. - vAt), here = vAt * 2. - 1.;
  float k = uStrength * smoothstep(0., .06, min(e.x, e.y));
  vec4 way = texture(uMoves, vAt) / 2.;
  vec2 then = vAt + way.xy, thenNose = vAt + way.zw; // the same place of the skin and of the 3D nose in the picture the answer is about
  vec2 from = here + texture(uCalm, then).xy;
  vec3 fetched = skin(from), room = vec3(0), colour = vec3(tile(uNet, then, uSide, 0., 3.).zw, tile(uNet, then, uSide, 1., 3.).x), end = fetched + colour;
  vec4 m = seen(texture(uMaps, vAt)), light = tile(uLight, thenNose, uSide / ${LIGHT}., 1., 2.);
  float paint = clamp(tile(uLight, then, uSide / ${LIGHT}., 1., 2.).w, 0., 1.); // the far cheek behind a big nose is nowhere in the photo: made of colour and pores, like the nose
  // between the cheek's outline and the old nose's there is the room behind the head: the picture beyond the old nose, mirrored into the gap
  float open_ = 0.;
  if (uFar != 0.) {
    float row = clamp(vAt.y * ${f(ROWS)} - .5, 0., ${f(ROWS - 1)}), out_ = here.x * uFar;
    vec2 rim = mix(uRims[int(row)], uRims[min(int(row) + 1, ${ROWS - 1})], fract(row));
    float old = rim.y + ${f(BEYOND)};
    open_ = smoothstep(0., ${f(SOFT)}, out_ - rim.x) * smoothstep(${GAP.map(f).join(', ')}, rim.y - rim.x) * step(-2., min(rim.x, rim.y));
    room = skin(vec2(max(out_, 2. * old - out_) * uFar, here.y));
    end = mix(end, room, open_);
  }
  if (m.a > 0. || paint > 0.) {
    vec3 tone = texture(uTone, vAt).rgb, mean = vec3(0);
    vec2 slope = vec2(0); // how much brighter one side is than the other: an edge of the old nose, not pores
    float body = max(m.a, .05), sum = 0., bend = 0.;
    vec2 lean = m.xy / body, usual = vec2(0), inside = vec2(0);
    for (int i = 0; i < ${RELIEF.places}; i++) { // places around, spread evenly over a disc; openings and what is no nose do not count
      float turn = float(i) * 2.39996;
      vec2 way = vec2(cos(turn), sin(turn));
      vec4 s = seen(texture(uMaps, vAt + way * ${f(RELIEF.reach)} * sqrt((float(i) + 1.) / ${f(RELIEF.places)})));
      inside += way * (s.a - 1.);
      float b = max(s.a, .05), w = smoothstep(.35, .95, s.a) * (1. - smoothstep(.02, .3, s.z / b));
      usual += s.xy / b * w; bend += dot(s.xy / b - lean, way) * w; sum += w;
    }
    // the network's light is coarse (${LIGHT * 2} pixels of its picture each), and at the outline half of it is the cheek's: read further inside, or the edge gets blurred
    thenNose += inside * ${f(RELIEF.inward)};
    light = tile(uLight, thenNose, uSide / ${LIGHT}., 1., 2.);
    vec3 nose = m.a * (tone + tile(uLight, thenNose, uSide / ${LIGHT}., 0., 2.).yzw) + tone * dot(light.xy, m.xy);
    float side = clamp(dot(vec3(lean, sqrt(max(0., 1. - dot(lean, lean)))), uAcross) / ${f(SIDES.slope)}, -1.2, 1.2), more = ${f(STRONG.side)} * max(uShade - 1., 0.) * vSide.y * side;
    nose *= exp(vSide.x * side + (more > 0. ? ${f(STRONG.light)} * (1. - exp(-more)) : ${f(STRONG.dark)} * (exp(more / ${f(STRONG.dark)}) - 1.)));
    float near = 1. - (1. - around(uHoles.xy)) * (1. - around(uHoles.zw)) * (1. - ${f(BELOW.under)} * smoothstep(${BELOW.slope.map(f).join(', ')}, lean.y));
    vec3 mean_ = vec3(0);
    ${USUAL.map((p) => `mean_ += tile(uLight, vec2(${p.map(f)}), uSide / ${LIGHT}., 0., 2.).yzw;`).join(' ')}
    mean_ = tone + mean_ / ${f(USUAL.length)};
    nose = mix(nose, m.a * mean_, near);
    if (uShade != 1.) { // the user's strength of the shading: 1 is the network's own light, 0 the mean light everywhere, above 1 the brightness goes further away from it and the colour stays
      const vec3 luma = vec3(${LUMA.map(f)});
      if (uShade < 1.) nose = mix(m.a * mean_, nose, uShade);
      else {
        float far = log(clamp(dot(nose / body, luma) / max(dot(mean_, luma), .02), .1, 4.)) * ${f(STRONG.even)} * (uShade - 1.), down = smoothstep(${STRONG.below.map(f).join(', ')}, lean.y);
        nose *= exp(far > 0. ? ${f(STRONG.light)} * (1. - exp(-far)) * (1. - down) : ${f(STRONG.dark)} * (exp(far / ${f(STRONG.dark)}) - 1.) * (1. - ${f(STRONG.held)} * down));
      }
    }
    // underneath, the photo has moustache and the shadow of the old nose, and the nose got their blue-grey: no more blue than the middle of the nose has; shadows on skin are warm
    vec3 warm = texture(uTone, vec2(.5, .45)).rgb;
    nose.b = min(nose.b, mix(nose.b, dot(nose.rg, vec2(.5)) * warm.b / max(dot(warm.rg, vec2(.5)), .05), m.a * smoothstep(.2, .6, m.y / max(m.a, .05)))); // only what looks down: in light from the side the lit wall got yellow
    if (sum > 0.) {
      float sure = smoothstep(3., 10., sum) * smoothstep(.5, 1., m.a);
      bend *= sure / sum;
      nose *= clamp(1. + uShade * ${f(RELIEF.side)} * sure * dot(light.xy - vec2(0., ${f(RELIEF.above)}), lean - usual / sum) + ${f(RELIEF.fold)} * min(bend, 0.) + ${f(RELIEF.bulge)} * max(bend, 0.), 1., mix(${f(RELIEF.most)}, 1., near));
    }
    float open = m.z / body * 2.;
    for (int i = 0; i < 6; i++) { float turn = float(i) * 1.0472; vec4 s = seen(texture(uMaps, vAt + vec2(cos(turn), sin(turn)) * ${f(RELIEF.soft)})); open += s.z / max(s.a, .05); }
    nose *= shade(1. - smoothstep(${f(RELIEF.from)}, ${f(RELIEF.to)}, open / 8.) * clamp(${f(RELIEF.dark)} + light.z / 2., ${f(RELIEF.least_dark)}, ${f(RELIEF.darkest)}));
    // mean of 5 x 5 pixels of the network's picture, in nine reads: 1.5 pixels aside lies between two of them
    float px = 2. / (uSide * 2.);
    for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) {
      vec3 one = skin(here + vec2(x, y) * 1.5 * px) * float((x == 0 ? 1 : 2) * (y == 0 ? 1 : 2));
      mean += one; slope += vec2(x, y) * dot(one, vec3(1. / 3.));
    }
    vec3 grain = clamp(skin(here) - mean / 25., -${GRAIN}, ${GRAIN}) * clamp((float(${EDGE[1]}) - length(slope) / 10.) / float(${EDGE[1] - EDGE[0]}), 0., 1.);
    grain *= 1. - smoothstep(.5, 1., near) * m.a; // no edges of the old openings, but the pores of the tip stay
    end = mix(mix(fetched, tone + clamp(grain, -${FAINT}, ${FAINT}), paint) + colour, room, open_) * (1. - m.a) + nose + m.a * grain;
  }
  o = vec4(mix(skin(here), clamp(end, 0., 1.), k), 1.);
}`;

export class DrawnNet extends Net {
  get withMaps() { return true; }
  // channels 0-4 and 11 of the answer belong to the skin, 5-10 to the 3D nose
  get overWords() { return overFS('uniform sampler2D uMoves;', 'vTile == 0 ? last(at + texture(uMoves, at).xy / 2.) : vTile == 1 ? vec4(last(at + texture(uMoves, at).xy / 2.).x, last(at + texture(uMoves, at).zw / 2.).yzw) : vec4(last(at + texture(uMoves, at).zw / 2.).xyz, last(at + texture(uMoves, at).xy / 2.).w)'); }

  /** mesh: see readMesh(); the rest as for Net. */
  constructor(gl, size, mesh, options) {
    super(gl, { ...size, ...CHANNELS }, options);
    this.mesh = mesh;
    this.points = mesh.points;
    this.knots = knots(mesh);
    this.way = this.target(GRID, GRID);
    this.ways = new Float32Array(GRID * GRID * 4);
    this.solid = program(gl, MESH_VS, MESH_FS);
    this.mean = program(gl, VS, MEAN_FS);
    this.toned = program(gl, VS.replace('uniform int uFirst, uTiles;', 'const int uFirst = 0, uTiles = 1;'), TONE_FS);
    this.finished = program(gl, FINISH_VS, FINISH_FS);
    this.light = this.target(size.side / 2 / LIGHT * 2, size.side / 2 / LIGHT);
    this.tone = this.target(TONE, TONE);
    this.body = gl.createVertexArray();
    gl.bindVertexArray(this.body);
    this.buffers = [[gl.ARRAY_BUFFER, mesh.points], [gl.ELEMENT_ARRAY_BUFFER, mesh.triangles]].map(([kind, data]) => { const b = gl.createBuffer(); gl.bindBuffer(kind, b); gl.bufferData(kind, data, gl.STATIC_DRAW); return b; });
    [[3, 0], [3, 12], [2, 24]].forEach(([n, at], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 32, at); });
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.maps = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.maps);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, SIDE, SIDE);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.flat = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.flat);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.maps, 0);
    this.many = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.many);
    this.sheets = [[gl.RGBA8, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT16, gl.DEPTH_ATTACHMENT]].map(([kind, point]) => {
      const r = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, SAMPLES, kind, SIDE, SIDE);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, point, gl.RENDERBUFFER, r);
      return r;
    });
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('3D nose target');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.rest();
  }

  /** Another form of the 3D nose from now on: points in the layout of mesh.points (form.js). */
  reshape(points) {
    const gl = this.gl;
    this.points = points; this.holes = null;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[0]);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, points);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  /** Draws the 3D nose for this picture; before run() and draw(). lies: see steady() in placing.js, sq: the square, pose: of this picture (pose() of plan.js), gets the places of the nose too. */
  place3d(lies, sq, pose = null) {
    const gl = this.gl, { p, at } = this.solid, m = laid(lies, this.mesh, sq);
    this.across = across(m.normals);
    this.around = around(this.holes ??= holes(this.points), m);
    if (pose) Object.assign(pose, lying(this.knots, this.points, m));
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.many);
    gl.viewport(0, 0, SIDE, SIDE);
    gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LESS);
    gl.clearColor(0.5, 0.5, 0, 0); gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(p);
    gl.uniformMatrix3fv(at.uPoints, true, m.points);
    gl.uniformMatrix3fv(at.uNormals, true, m.normals);
    gl.uniform3fv(at.uShift, m.shift);
    gl.uniform4f(at.uStrip, this.mesh.root[1], this.mesh.foot[1], STRIP * (this.mesh.foot[1] - this.mesh.root[1]), lies.wide ?? 1);
    gl.bindVertexArray(this.body);
    gl.drawElements(gl.TRIANGLES, this.mesh.triangles.length, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.many);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.flat);
    gl.blitFramebuffer(0, 0, SIDE, SIDE, 0, 0, SIDE, SIDE, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  back(at, now) {
    const gl = this.gl;
    this.bind(6, this.way.tex[0]);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GRID, GRID, gl.RGBA, gl.FLOAT, moves(now, this.about, this.ways));
    this.smooth();
  }

  finish() {
    super.finish();
    const gl = this.gl, { at } = this.mean;
    this.into(this.light);
    this.tiles(this.mean, this.light.h, 2);
    gl.uniform1i(at.uFrom, 1); gl.uniform1i(at.uTimes, LIGHT);
    this.bind(0, this.answer.tex[0]);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 2);
  }

  draw(picture, sq, W, H, canvas, { rect = null, mirror = false, strength = 0, pose = null, behind = null, shade = 1, walls = null } = {}) {
    const gl = this.gl, { p, at } = this.finished;
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.vao);
    this.into(this.tone);
    gl.useProgram(this.toned.p);
    this.bind(0, picture);
    this.place(this.toned.at, sq, W, H);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(p);
    [[1, this.answer], [2, this.shift], [3, this.light], [5, this.tone]].forEach(([unit, t]) => { this.bind(unit, t.tex[0]); this.smooth(); });
    this.bind(4, this.maps);
    this.back(at, pose);
    this.place(at, sq, W, H);
    gl.uniform1i(at.uInset, rect ? 1 : 0);
    gl.uniform1f(at.uMirror, mirror ? -1 : 1);
    if (rect) gl.uniform4fv(at.uRect, rect);
    gl.uniform1f(at.uSide, this.size.side / 2);
    gl.uniform1f(at.uStrength, strength);
    gl.uniform1f(at.uShade, shade);
    gl.uniform3fv(at.uAcross, this.across);
    gl.uniform4fv(at.uHoles, this.around.at); gl.uniform2f(at.uNear, this.around.far, this.around.seen);
    gl.uniform1f(at.uCompare, walls ? comparable(this.across) : 0);
    if (walls) gl.uniform2fv(at.uWalls, walls);
    gl.uniform1f(at.uFar, behind ? behind.far : 0);
    if (behind) gl.uniform2fv(at.uRims, behind.rims);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.rest();
  }

  close() {
    const gl = this.gl;
    super.close();
    for (const t of [this.light, this.tone, this.way]) { t.tex.forEach((x) => gl.deleteTexture(x)); gl.deleteFramebuffer(t.fbo); }
    gl.deleteTexture(this.maps); gl.deleteFramebuffer(this.flat); gl.deleteFramebuffer(this.many);
    this.sheets.forEach((r) => gl.deleteRenderbuffer(r)); this.buffers.forEach((b) => gl.deleteBuffer(b)); gl.deleteVertexArray(this.body);
  }
}

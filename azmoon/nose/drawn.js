// The nose that is drawn, not guessed: the 3D nose of the library lies on the face at the angle of the head (placing.js), and the network only
// gives light, colour and the skin that fills the place of the old nose. So the form is the same in every picture. finish() of tools/lab/nose_lens/model.py does the same sums.
import { laid } from './placing.js';
import { ROWS } from './behind.js';
import { INDOORS, INSIDE, outdoors } from './indoors.js';
import { GRID, knots, lying, moves } from './moves.js';
import { Net, SHOW_VS, VS, head, overFS, program, seen } from './net.js';

export const CHANNELS = { input: 28, output: 12 };
const SIDE = 512, SAMPLES = 4, LIGHT = 2, TONE = 16, TAPS = 8, GRAIN = 0.05, FAINT = 0.02, EDGE = [0.06, 0.14]; // side of the maps: twice what the network sees, so that the edge of the nose is sharp on the screen

/** The file of light_mesh.py. */
export function readMesh(buffer) {
  const [points, triangles] = new Uint32Array(buffer, 0, 2), e = new Float32Array(buffer, 8, 6);
  if (buffer.byteLength !== 32 + points * 32 + triangles * 12) throw new Error('3D nose: another size');
  return { root: [...e.slice(0, 3)], foot: [...e.slice(3)], points: new Float32Array(buffer, 32, points * 8), triangles: new Uint32Array(buffer, 32 + points * 32, triangles * 3) };
}

const STRIP = 0.1; // half of the strip between the nostrils and its rims, in lengths of the nose (0.5 cm)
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
uniform sampler2D uA, uMaps; uniform vec4 uAt; uniform vec2 uRight, uSize; out vec4 o;
${INDOORS}void main() {
  vec3 s = vec3(0);
  for (int y = 0; y < ${TAPS}; y++) for (int x = 0; x < ${TAPS}; x++) {
    vec2 c = (floor(gl_FragCoord.xy) + (vec2(x, y) + .5) / ${TAPS}.) / ${TONE}. * 2. - 1.;
    c = indoors(c) * uAt.z;
    s += texture(uA, (uAt.xy + uRight * c.x + vec2(-uRight.y, uRight.x) * c.y) / uSize).rgb;
  }
  o = vec4(s / ${TAPS * TAPS}., 1.);
}`;
const CLOSE = 0.18; // half sides: the room behind the old nose is taken from no further beside it than this, or something that stands far aside turns up next to the new tip
const FINISH_FS = `#version 300 es
precision highp float;
in vec2 vAt; out vec4 o;
uniform sampler2D uA, uNet, uCalm, uLight, uMaps, uTone, uMoves; uniform vec4 uAt; uniform vec2 uRight, uSize; uniform float uSide, uStrength, uFar, uPush; uniform vec3 uRims[${ROWS}];
${INDOORS}${seen}vec3 skin(vec2 c) { return texture(uA, (uAt.xy + (uRight * c.x + vec2(-uRight.y, uRight.x) * c.y) * uAt.z) / uSize).rgb; }
vec4 tile(sampler2D t, vec2 p, float side, float k, float n) { return texture(t, vec2((clamp(p.x * side, .5, side - .5) + k * side) / (n * side), p.y)); }
void main() {
  vec2 e = min(vAt, 1. - vAt), here = vAt * 2. - 1.;
  float k = uStrength * smoothstep(0., .06, min(e.x, e.y));
  vec4 way = texture(uMoves, vAt) / 2.;
  vec2 then = vAt + way.xy, thenNose = vAt + way.zw; // the same place of the skin and of the 3D nose in the picture the answer is about
  vec2 from = here + texture(uCalm, then).xy;
  vec3 fetched = skin(from), colour = vec3(tile(uNet, then, uSide, 0., 3.).zw, tile(uNet, then, uSide, 1., 3.).x), end = fetched + colour;
  // the far side: what lies beside the old nose is drawn up to the new one, real skin and a sharp outline instead of a guess
  float row = clamp(vAt.y * ${ROWS}. - .5, 0., ${ROWS - 1}.), aside = here.x * uFar, push = 0.; vec3 drawnUp = vec3(0);
  if (uFar != 0. && uPush > 0.) {
    vec3 rim = mix(uRims[int(row)], uRims[min(int(row) + 1, ${ROWS - 1})], fract(row)); // see room.js
    if (rim.z > 0. && aside < rim.x) {
      drawnUp = skin(vec2((rim.x + ${CLOSE} * (1. - exp((aside - rim.x) / ${CLOSE}))) * uFar, here.y));
      push = uPush * rim.z * smoothstep(-.01, .015, aside - rim.y);
      // near the profile the lip lies far behind the tip: as long as the new nose goes on further out, this is face and not the room
      float nose = 0.;
      if (push > 0.) for (int i = 1; i <= 12; i++) nose = max(nose, seen(texture(uMaps, vec2(mix(aside, rim.x, float(i) / 12.) * uFar, here.y) * .5 + .5)).a);
      push *= 1. - smoothstep(.3, .7, nose);
    }
  }
  vec4 m = seen(texture(uMaps, vAt)), light = tile(uLight, thenNose, uSide / ${LIGHT}., 1., 2.);
  float paint = clamp(tile(uLight, then, uSide / ${LIGHT}., 1., 2.).w, 0., 1.); // the far cheek behind a big nose is nowhere in the photo: made of colour and pores, like the nose
  // on the wall behind the head there is nothing to fill and nothing to colour
  vec2 off = past(here), offFrom = past(from);
  float wall = off.y * smoothstep(${INSIDE + 0.01}, ${INSIDE + 0.03}, off.x);
  end = mix(mix(end, skin(here), wall), drawnUp, push);
  if (m.a > 0. || paint > 0.) {
    vec3 tone = texture(uTone, vAt).rgb, nose = m.a * (tone + tile(uLight, thenNose, uSide / ${LIGHT}., 0., 2.).yzw) + tone * dot(light.xy, m.xy), mean = vec3(0);
    vec2 pore = from - vec2(2. * offFrom.x * offFrom.y * uFar, 0); // the pores of a nose that reaches out before the wall: those of the skin just inside, mirrored
    vec3 there = skin(pore);
    vec2 slope = vec2(0); // how much brighter one side is than the other: an edge of the old nose, not pores
    nose *= 1. - m.z / max(m.a, .05) * clamp(.7 + light.z, 0., 1.);
    // mean of 5 x 5 pixels of the network's picture, in nine reads: 1.5 pixels aside lies between two of them
    float px = 2. / (uSide * 2.);
    for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) {
      vec3 one = skin(pore + vec2(x, y) * 1.5 * px) * float((x == 0 ? 1 : 2) * (y == 0 ? 1 : 2));
      mean += one; slope += vec2(x, y) * dot(one, vec3(1. / 3.));
    }
    vec3 grain = clamp(there - mean / 25., -${GRAIN}, ${GRAIN}) * clamp((float(${EDGE[1]}) - length(slope) / 10.) / float(${EDGE[1] - EDGE[0]}), 0., 1.);
    end = mix(mix(mix(fetched, tone + clamp(grain, -${FAINT}, ${FAINT}), paint) + colour, skin(here), wall), drawnUp, push) * (1. - m.a) + nose + m.a * grain;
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
    this.finished = program(gl, SHOW_VS, FINISH_FS);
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
    this.points = points;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[0]);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, points);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  /** Draws the 3D nose for this picture; before run() and draw(). lies: see steady() in placing.js, sq: the square, pose: of this picture (pose() of plan.js), gets the places of the nose too. */
  place3d(lies, sq, pose = null) {
    const gl = this.gl, { p, at } = this.solid, m = laid(lies, this.mesh, sq);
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

  draw(picture, sq, W, H, canvas, { rect = null, mirror = false, strength = 0, pose = null, behind = null, push = 1, wall = 0 } = {}) {
    const gl = this.gl, { p, at } = this.finished;
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.vao);
    this.into(this.tone);
    gl.useProgram(this.toned.p);
    this.bind(0, picture);
    this.place(this.toned.at, sq, W, H);
    this.bind(4, this.maps);
    outdoors(gl, this.toned.at, behind, wall);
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
    gl.uniform1f(at.uFar, behind ? behind.far : 0); gl.uniform1f(at.uPush, push);
    if (behind) gl.uniform3fv(at.uRims, behind.rims);
    outdoors(gl, at, behind, wall);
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

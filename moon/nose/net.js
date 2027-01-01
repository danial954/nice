// Runs the network of plan.js in the graphics context of the lens, so that no picture is copied out of the graphics chip.
// A tensor is a half-float texture: its groups of four channels stand side by side as tiles. Three ways to do the same sums:
//   loop   weights are looked up by a changing number (first version, kept to compare)
//   fixed  one draw per tile, every weight at an address known beforehand. Arm's guide for Mali chips (101897, "Uniforms") asks for this.
//   quad   like fixed, and every pixel shader works out 2 x 2 pixels at once, so that weights are read once for four. The tensor is then
//          four textures: pixels with even/odd x and even/odd y.
import { SAME, carry, cuts, network, news, places, trust } from './plan.js';

const VEC4 = 16, WINDOW = 1024; // 16 KB of weights at a time is what every WebGL2 device allows
const FOUR = [0, 1, 2, 3], IO = 'xyzw';
export const VS = `#version 300 es
uniform int uFirst, uTiles;
flat out int vHere, vTile;
void main() {
  vHere = gl_InstanceID; vTile = uFirst + gl_InstanceID;
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4((float(vTile) + c.x) / float(uTiles) * 2. - 1., c.y * 2. - 1., 0., 1.);
}`;
export const head = (quad) => `#version 300 es
precision highp float; precision highp int; precision mediump sampler2D;
flat in int vHere, vTile;
${quad ? FOUR.map((k) => `layout(location = ${k}) out mediump vec4 o${k};\nuniform sampler2D uA${k}, uB${k};`).join('\n') : 'out mediump vec4 o;\nuniform sampler2D uA, uB;'}
uniform int uSide;
#define HERE ivec2(int(gl_FragCoord.x) - vTile * uSide, int(gl_FragCoord.y))
`;
const weights = (n) => `layout(std140) uniform Weights { mediump vec4 w[${n}]; };\n`;
const pwFS = (way, tiles, group, add, last) => {
  const per = 4 * tiles + 1, k = way === 'loop' ? 'k + ' : '', quad = way === 'quad', all = quad ? FOUR : [''];
  return `${head(quad)}${weights(group * per)}void main() {
  ivec2 p = HERE;
  ${way === 'loop' ? `int k = vHere * ${per};` : ''}
  mediump vec4 ${all.map((q) => `s${q} = w[${k}${4 * tiles}]`).join(', ')};
  for (int i = 0; i < ${tiles}; i++) {
    ivec2 q = ivec2(p.x + i * uSide, p.y);
    mediump vec4 v;
    ${all.map((q) => `v = texelFetch(uA${q}, q, 0); s${q} += ${[0, 1, 2, 3].map((c) => `w[${k}i * 4 + ${c}] * v.${IO[c]}`).join(' + ')};`).join('\n    ')}
  }
  ${all.map((q) => `o${q} = ${last ? `s${q}` : `clamp(s${q}, 0., 6.)`}${add ? ` + texelFetch(uB${q}, ivec2(gl_FragCoord.xy), 0)` : ''};`).join('\n  ')}
}`;
};
const dwFS = (way, group) => `${head(false)}uniform int uStride;
${weights(group * 10)}void main() {
  ivec2 p = HERE;
  int from = uSide * uStride${way === 'loop' ? ', k = vHere * 10' : ''};
  mediump vec4 s = w[${way === 'loop' ? 'k + ' : ''}9];
  for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) {
    ivec2 q = abs(p * uStride + ivec2(x - 1, y - 1));
    q = min(q, 2 * (from - 1) - q);
    s += w[${way === 'loop' ? 'k + ' : ''}y * 3 + x] * texelFetch(uA, ivec2(q.x + vTile * from, q.y), 0);
  }
  o = clamp(s, 0., 6.);
}`;
/** Mirroring at the rim keeps even pixels even, so which of the four textures is read is known beforehand. */
const dwQuadFS = (stride) => {
  const reads = new Set(), name = (v) => String(v + 1), sum = FOUR.map((k) => {
    const [a, b] = [k & 1, k >> 1], terms = [];
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) { const X = stride * a + x - 1, Y = stride * b + y - 1; reads.add(`${X} ${Y}`); terms.push(`w[${y * 3 + x}] * v${name(X)}${name(Y)}`); }
    return `o${k} = clamp(w[9] + ${terms.join(' + ')}, 0., 6.);`;
  });
  return `${head(true)}${weights(10)}void main() {
  ivec2 p = HERE * ${stride};
  int from = uSide * ${stride}, tile = vTile * from;
  ${[...reads].map((s) => { const [X, Y] = s.split(' ').map(Number); return `mediump vec4 v${name(X)}${name(Y)} = texelFetch(uA${(X & 1) + 2 * (Y & 1)}, ivec2(tile + clamp(p.x + ${X >> 1}, 0, from - 1), clamp(p.y + ${Y >> 1}, 0, from - 1)), 0);`; }).join('\n  ')}
  ${sum.join('\n  ')}
}`;
};
const UP_FS = `${head(false)}void main() {
  ivec2 q = HERE / 2;
  o = texelFetch(uA, ivec2(q.x + vTile * uSide / 2, q.y), 0) + texelFetch(uB, ivec2(gl_FragCoord.xy), 0);
}`;
const PICK = `mediump vec4 pick(ivec2 h, ivec2 q) {
  int k = h.x + 2 * h.y;
  if (k == 0) return texelFetch(uA0, q, 0);
  if (k == 1) return texelFetch(uA1, q, 0);
  if (k == 2) return texelFetch(uA2, q, 0);
  return texelFetch(uA3, q, 0);
}`;
const UP_QUAD_FS = `${head(true)}${PICK}
void main() {
  ivec2 p = HERE, q = p >> 1;
  mediump vec4 v = pick(p & 1, ivec2(q.x + vTile * uSide / 2, q.y));
  ${FOUR.map((k) => `o${k} = v + texelFetch(uB${k}, ivec2(gl_FragCoord.xy), 0);`).join('\n  ')}
}`;
/** From four textures back to one, for the drawing. */
const JOIN_FS = `${head(false).replace('uniform sampler2D uA, uB;', 'uniform sampler2D uA0, uA1, uA2, uA3;')}${PICK}
void main() { ivec2 p = HERE, q = p >> 1; o = pick(p & 1, ivec2(q.x + vTile * uSide / 2, q.y)); }`;
// The maps of the 3D nose (drawn.js) behind the three colours: normal to the right and down, opening, share. The normals run from -1 to 1, 0 where there is no nose.
export const seen = `vec4 seen(vec4 m) { vec2 n = m.xy * 2. - 1.; return vec4(m.a <= 0. ? vec2(0) : n * step(.006, abs(n)), m.zw); }\n`;
const MAPS_IN = `if (vTile > 2) {
    for (int i = 0; i < 4; i++) r[i] = seen(texture(uMaps, (p * 2. + vec2(i & 1, i >> 1) + .5) / (2. * side)))[vTile - 3];
    return r * 2. - 1.;
  }
  `;
// the square of the picture; each tile holds one colour of the 2 x 2 pixels
const inFS = (quad, maps) => `${head(quad).replace(/uniform sampler2D[^;]+;/g, '')}uniform sampler2D uA${maps ? ', uMaps' : ''}; uniform vec4 uAt; uniform vec2 uRight, uSize;
${maps ? seen : ''}mediump vec4 colour(vec2 p, float side) {
  mediump vec4 r;
  ${maps ? MAPS_IN : ''}for (int i = 0; i < 4; i++) {
    vec2 c = ((p * 2. + vec2(i & 1, i >> 1) + .5) / side - 1.) * uAt.z;
    r[i] = texture(uA, (uAt.xy + uRight * c.x + vec2(-uRight.y, uRight.x) * c.y) / uSize)[vTile];
  }
  return r * 2. - 1.;
}
void main() {
  vec2 p = vec2(HERE);
  ${quad ? FOUR.map((k) => `o${k} = colour(p * 2. + vec2(${k & 1}, ${k >> 1}), float(2 * uSide));`).join('\n  ') : 'o = colour(p, float(uSide));'}
}`;
// The shift is used on a coarse grid, as in training (calm() of tools/lab/nose_lens/model.py): a jagged one tore the nostrils.
const CALM = 4;
const CALM_FS = `${head(false)}void main() {
  ivec2 p = HERE * ${CALM};
  highp vec4 s = vec4(0);
  for (int y = 0; y < ${CALM}; y++) for (int x = 0; x < ${CALM}; x++) s += texelFetch(uA, p + ivec2(x, y), 0);
  o = s / ${CALM * CALM}.;
}`;
// The new answer over the last one, which is first carried to where the head is now; its two tiles must not run into each other.
// was: how to find the last answer for the place `at` of the square.
export const overFS = (more, was) => `${head(false).replace('uniform sampler2D uA, uB;', 'uniform sampler2D uA0, uA1, uA2, uA3, uB0; uniform float uShare; uniform int uTiles;')}${more}
vec4 last(vec2 at) { float side = float(uSide); vec2 c = clamp(at * side, .5, side - .5); return texture(uB0, vec2((c.x + float(vTile) * side) / (float(uTiles) * side), c.y / side)); }
${PICK}
void main() {
  ivec2 p = HERE, q = p >> 1;
  vec2 at = (vec2(p) + .5) / float(uSide);
  o = mix(${was}, pick(p & 1, ivec2(q.x + vTile * uSide / 2, q.y)), uShare);
}`;
const OVER_FS = overFS('uniform vec3 uMapX, uMapY;', 'last((vec2(dot(uMapX, vec3(at * 2. - 1., 1.)), dot(uMapY, vec3(at * 2. - 1., 1.))) + 1.) / 2.)');
// What the network does with the picture (show() of model.py): skin moved, where the last value says so skin of a second layer moved its own way, then a colour difference added. Its rim runs out, so that the square never shows.
export const SHOW_VS = `#version 300 es
uniform vec4 uRect, uAt; uniform vec2 uRight, uSize; uniform int uInset; uniform float uMirror; out vec2 vAt;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1), d = c * 2. - 1., p = (uAt.xy + (uRight * d.x + vec2(-uRight.y, uRight.x) * d.y) * uAt.z) / uSize;
  vAt = c;
  gl_Position = vec4(uInset == 1 ? mix(uRect.xy, uRect.zw, c) : vec2((p.x * 2. - 1.) * uMirror, 1. - p.y * 2.), 0., 1.);
}`;
const SHOW_FS = `#version 300 es
precision highp float;
in vec2 vAt; out vec4 o;
uniform sampler2D uA, uNet, uCalm; uniform vec4 uAt; uniform vec2 uRight, uSize; uniform vec3 uMapX, uMapY; uniform float uSide, uStrength;
vec3 skin(vec2 c) { return texture(uA, (uAt.xy + (uRight * c.x + vec2(-uRight.y, uRight.x) * c.y) * uAt.z) / uSize).rgb; }
void main() {
  vec2 e = min(vAt, 1. - vAt);
  float k = uStrength * smoothstep(0., .06, min(e.x, e.y));
  vec3 here = vec3(vAt * 2. - 1., 1.);
  vec2 then = (vec2(dot(uMapX, here), dot(uMapY, here)) + 1.) / 2.; // the same place of the face in the picture the answer is about
  vec4 c = here.xyxy + texture(uCalm, then) * k; // the skin in front, and the skin for the layer behind it
  vec4 more = texture(uNet, vec2((clamp(then.x * uSide, .5, uSide - .5) + uSide) / (2. * uSide), then.y));
  o = vec4(clamp(mix(skin(c.xy), skin(c.zw), clamp(more.a, 0., 1.) * min(k, 1.)) + more.rgb * k, 0., 1.), 1.);
}`;

const programs = new WeakMap(); // per context: networks of different sizes share them
export function program(gl, vs, fs) {
  let mine = programs.get(gl);
  if (!mine) programs.set(gl, mine = new Map());
  if (mine.has(fs)) return mine.get(fs);
  const p = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`program: ${gl.getProgramInfoLog(p)} ${gl.getAttachedShaders(p).map((s) => gl.getShaderInfoLog(s)).join(' ')}`);
  const at = {}, block = gl.getUniformBlockIndex(p, 'Weights');
  for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const { name } = gl.getActiveUniform(p, i), l = gl.getUniformLocation(p, name); if (l) at[name] = l; }
  if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, block, 0);
  gl.useProgram(p);
  for (const [name, unit] of [['uA', 0], ['uB', 1], ['uNet', 1], ['uCalm', 2], ['uLight', 3], ['uMaps', 4], ['uTone', 5], ['uMoves', 6], ...FOUR.flatMap((k) => [[`uA${k}`, k], [`uB${k}`, 4 + k]])]) if (at[name]) gl.uniform1i(at[name], unit);
  const made = { p, at };
  mine.set(fs, made);
  return made;
}

/** Even random numbers from -1 to 1, the same every time. */
export function random(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2147483648 - 1; };
}
/** Random weights of a step, tile after tile: for pw four columns for each input tile and an offset, for dw nine places and an offset. The speed does not depend on them. */
export function stepWeights(step, shapes, next) {
  const inputs = shapes[step.a].channels, per = step.op === 'pw' ? inputs + 1 : 10, scale = step.op === 'pw' ? 2 / Math.sqrt(inputs) : 0.6;
  return { per, values: new Float32Array(shapes[step.out].channels / 4 * per * 4).map(() => next() * scale) };
}
/** Trained weights (one list, written by export() of tools/lab/nose_lens/model.py), step after step in the same order. */
export function trainedWeights(all) {
  let at = 0;
  return (step, shapes) => {
    const per = step.op === 'pw' ? shapes[step.a].channels + 1 : 10, from = at;
    at += shapes[step.out].channels * per;
    if (at > all.length) throw new Error('weights of another size');
    return { per, values: all.subarray(from, at) };
  };
}

export class Net {
  /** Whether the network is given the maps of the 3D nose too (this.maps, see drawn.js). */
  get withMaps() { return false; }

  /** steady: answers are averaged over time, on a still head (trust() of plan.js) or, where run() is told the pose, on every head (carry(), news()). spread: over how many pictures one run is spread. weights: trained ones (Float32Array), else random. */
  constructor(gl, size, { way = 'quad', spread = 1, seed = 1, weights = null, steady = false } = {}) {
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('half float');
    const quad = way === 'quad', plan = network(size), { at, slots } = places(plan), next = random(seed), take = weights ? trainedWeights(weights) : (s, shapes) => stepWeights(s, shapes, next), align = gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT);
    Object.assign(this, { steady: steady && quad, begun: null, pose: null, about: null, map: SAME, share: 1, gl, size, quad, plan, where: at, cuts: cuts(plan, spread), part: 0, vao: gl.createVertexArray() });
    this.slots = slots.map(({ side, channels }) => (quad ? this.target(side * channels / 8, side / 2, 4) : this.target(side * channels / 4, side)));
    const chunks = [];
    let floats = 0;
    this.steps = plan.steps.map((s) => {
      const from = plan.shapes[s.a], to = plan.shapes[s.out], tiles = to.channels / 4, step = { ...s, side: quad ? to.side / 2 : to.side, tiles, draws: [] };
      if (s.op === 'up') { step.program = program(gl, VS, quad ? UP_QUAD_FS : UP_FS); step.draws.push({ first: 0, count: tiles }); return step; }
      const { per, values } = take(s, plan.shapes), group = way === 'loop' ? Math.min(tiles, Math.floor(WINDOW / per)) : 1;
      step.program = program(gl, VS, s.op === 'pw' ? pwFS(way, from.channels / 4, group, s.b !== null, s.last) : quad ? dwQuadFS(s.stride) : dwFS(way, group));
      step.bytes = group * per * VEC4;
      for (let first = 0; first < tiles; first += group) {
        const offset = Math.ceil(floats * 4 / align) * align;
        chunks.push([offset / 4, values.subarray(first * per * 4, (first + group) * per * 4)]);
        floats = offset / 4 + step.bytes / 4; // the last group may be smaller, its window is not
        step.draws.push({ first, count: Math.min(group, tiles - first), offset });
      }
      return step;
    });
    const all = new Float32Array(floats);
    for (const [o, w] of chunks) all.set(w, o);
    this.weights = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.weights);
    gl.bufferData(gl.UNIFORM_BUFFER, all, gl.STATIC_DRAW);
    gl.bindBuffer(gl.UNIFORM_BUFFER, null);
    this.input = program(gl, VS, inFS(quad, this.withMaps));
    this.show = program(gl, SHOW_VS, SHOW_FS);
    const last = plan.shapes.at(-1);
    this.tilesOut = last.channels / 4;
    this.answer = this.target(last.side * this.tilesOut, last.side); // a run that is under way never shows
    this.join = quad ? program(gl, VS, JOIN_FS) : null;
    if (this.steady) { this.over = program(gl, VS, this.overWords); this.spare = this.target(this.answer.w, this.answer.h); }
    this.calm = program(gl, VS, CALM_FS);
    this.shift = this.target(last.side / CALM, last.side / CALM);
  }

  target(w, h, layers = 1) {
    const gl = this.gl, fbo = gl.createFramebuffer(), tex = [], points = [];
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.activeTexture(gl.TEXTURE0);
    for (let i = 0; i < layers; i++) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
      tex.push(t); points.push(gl.COLOR_ATTACHMENT0 + i);
    }
    gl.drawBuffers(points);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('half float target');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo, points, w, h };
  }

  into(t) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.invalidateFramebuffer(gl.FRAMEBUFFER, t.points); // phones would load the old content first
    gl.viewport(0, 0, t.w, t.h);
  }

  /** The texture bound last is read between its pixels. */
  smooth() { const gl = this.gl; for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR); }

  get overWords() { return OVER_FS; }
  /** Tells the shader where the places of pose `now` were in the picture the last answer is about. */
  back(at, now) {
    const map = carry(now, this.about);
    this.gl.uniform3fv(at.uMapX, map.slice(0, 3)); this.gl.uniform3fv(at.uMapY, map.slice(3));
  }
  bind(unit, tex) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); }

  place(at, sq, W, H) {
    const gl = this.gl;
    gl.uniform4f(at.uAt, sq.middle[0], sq.middle[1], sq.half, 0);
    gl.uniform2fv(at.uRight, sq.right);
    gl.uniform2f(at.uSize, W, H);
  }

  tiles({ p, at }, side, count) {
    const gl = this.gl;
    gl.useProgram(p);
    gl.uniform1i(at.uSide, side);
    gl.uniform1i(at.uTiles, count);
    gl.uniform1i(at.uFirst, 0);
  }

  /** The next share of a run. picture: texture of the camera frame, sq: see square() in plan.js, pose: see pose() there, of the same picture. */
  run(picture, sq, W, H, pose = null) {
    const gl = this.gl, off = this.quad ? 4 : 1;
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.vao);
    if (this.part === 0) {
      this.share = !this.steady || !this.ready ? 1 : pose ? news(pose, this.about) : trust(this.begun, sq);
      this.begun = sq;
      this.pose = pose;
      this.into(this.slots[this.where[0]]);
      const count = this.plan.shapes[0].channels / 4;
      this.tiles(this.input, this.size.side / (this.quad ? 4 : 2), count);
      this.bind(0, picture);
      if (this.withMaps) this.bind(4, this.maps);
      this.place(this.input.at, sq, W, H);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    }
    for (let i = this.cuts[this.part]; i < this.cuts[this.part + 1]; i++) {
      const s = this.steps[i], { at } = s.program;
      this.into(this.slots[this.where[s.out]]);
      this.tiles(s.program, s.side, s.tiles);
      this.slots[this.where[s.a]].tex.forEach((t, k) => this.bind(k, t));
      if (s.b !== null) this.slots[this.where[s.b]].tex.forEach((t, k) => this.bind(off + k, t));
      if (at.uStride) gl.uniform1i(at.uStride, s.stride);
      for (const d of s.draws) {
        if (d.first) gl.uniform1i(at.uFirst, d.first);
        if (s.bytes) gl.bindBufferRange(gl.UNIFORM_BUFFER, 0, this.weights, d.offset, s.bytes);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, d.count);
      }
    }
    this.part = (this.part + 1) % (this.cuts.length - 1);
    if (this.part === 0) this.finish();
    this.rest();
  }

  /** Begins a run again; until it is finished there is no answer. */
  restart() { this.part = 0; this.ready = false; }

  finish() {
    const gl = this.gl, last = this.slots[this.where[this.plan.shapes.length - 1]];
    if (this.quad) {
      if (this.share < 1 && this.pose) {
        const { at } = this.over;
        this.into(this.spare);
        this.tiles(this.over, this.size.side / 2, this.tilesOut);
        this.bind(4, this.answer.tex[0]);
        this.smooth();
        this.back(at, this.pose);
        gl.uniform1f(at.uShare, this.share);
        [this.answer, this.spare] = [this.spare, this.answer];
      } else if (this.share < 1) { // over the last answer, which has to stay
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.answer.fbo);
        gl.viewport(0, 0, this.answer.w, this.answer.h);
        gl.enable(gl.BLEND);
        gl.blendColor(0, 0, 0, this.share);
        gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
      } else this.into(this.answer);
      if (!this.pose || this.share >= 1) this.tiles(this.join, this.size.side / 2, this.tilesOut);
      last.tex.forEach((t, k) => this.bind(k, t));
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.tilesOut);
      gl.disable(gl.BLEND);
    } else {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, last.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.answer.fbo);
      gl.blitFramebuffer(0, 0, last.w, last.h, 0, 0, last.w, last.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    this.about = this.pose;
    this.into(this.shift);
    this.tiles(this.calm, this.shift.w, 1);
    this.bind(0, this.answer.tex[0]);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1);
    this.ready = true;
  }

  /** Draws the square with the network's answer applied where it belongs, or into `rect` (clip space). strength 0: the picture as it is, for the same work. pose: of this picture; the answer may be about an earlier one. */
  draw(picture, sq, W, H, canvas, { rect = null, mirror = false, strength = 0, pose = null } = {}) {
    const gl = this.gl, { p, at } = this.show;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.bindVertexArray(this.vao);
    gl.useProgram(p);
    this.bind(0, picture);
    [this.shift, this.answer].forEach((t, i) => {
      this.bind(2 - i, t.tex[0]);
      this.smooth();
    });
    this.back(at, pose);
    this.place(at, sq, W, H);
    gl.uniform1i(at.uInset, rect ? 1 : 0);
    gl.uniform1f(at.uMirror, mirror ? -1 : 1);
    if (rect) gl.uniform4fv(at.uRect, rect);
    gl.uniform1f(at.uSide, this.size.side / 2);
    gl.uniform1f(at.uStrength, strength);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.rest();
  }

  /** Leaves the context as the engine of the lens expects it. */
  rest() {
    const gl = this.gl;
    gl.bindVertexArray(null);
    for (let k = 7; k > 0; k--) this.bind(k, null);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** The answer as numbers, tile after tile; waits for the graphics chip. */
  read(w = this.answer.w, h = this.answer.h) {
    const gl = this.gl, out = new Float32Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.answer.fbo);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out;
  }

  close() {
    const gl = this.gl;
    for (const s of [...this.slots, this.answer, this.shift, ...(this.spare ? [this.spare] : [])]) { s.tex.forEach((t) => gl.deleteTexture(t)); gl.deleteFramebuffer(s.fbo); }
    gl.deleteBuffer(this.weights);
    gl.deleteVertexArray(this.vao);
  }
}

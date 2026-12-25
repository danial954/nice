// Runs the network of plan.js in the graphics context of the lens, so that no picture is copied out of the graphics chip.
// A tensor is one half-float texture: its groups of four channels stand side by side as tiles.
import { network, places } from './plan.js';

const VEC4 = 16, WINDOW = 1024; // 16 KB of weights at a time is what every WebGL2 device allows
const VS = `#version 300 es
uniform int uFirst, uTiles;
flat out int vHere, vTile;
void main() {
  vHere = gl_InstanceID; vTile = uFirst + gl_InstanceID;
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4((float(vTile) + c.x) / float(uTiles) * 2. - 1., c.y * 2. - 1., 0., 1.);
}`;
const HEAD = `#version 300 es
precision highp float; precision highp int; precision mediump sampler2D;
flat in int vHere, vTile;
out mediump vec4 o;
uniform sampler2D uA, uB;
uniform int uSide;
`;
const pwFS = (tiles, group, add, last) => `${HEAD}layout(std140) uniform Weights { mediump vec4 w[${group * (4 * tiles + 1)}]; };
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); p.x -= vTile * uSide;
  int k = vHere * ${4 * tiles + 1};
  mediump vec4 s = w[k + ${4 * tiles}];
  for (int i = 0; i < ${tiles}; i++) {
    mediump vec4 v = texelFetch(uA, ivec2(p.x + i * uSide, p.y), 0);
    s += w[k] * v.x + w[k + 1] * v.y + w[k + 2] * v.z + w[k + 3] * v.w;
    k += 4;
  }
  ${last ? '' : 's = clamp(s, 0., 6.);'}
  ${add ? 's += texelFetch(uB, ivec2(gl_FragCoord.xy), 0);' : ''}
  o = s;
}`;
const dwFS = (group) => `${HEAD}uniform int uStride;
layout(std140) uniform Weights { mediump vec4 w[${group * 10}]; };
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); p.x -= vTile * uSide;
  int from = uSide * uStride, k = vHere * 10;
  mediump vec4 s = w[k + 9];
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 q = clamp(p * uStride + ivec2(x, y), ivec2(0), ivec2(from - 1));
    s += w[k++] * texelFetch(uA, ivec2(q.x + vTile * from, q.y), 0);
  }
  o = clamp(s, 0., 6.);
}`;
const UP_FS = `${HEAD}void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), q = ivec2(p.x - vTile * uSide, p.y) / 2;
  o = texelFetch(uA, ivec2(q.x + vTile * uSide / 2, q.y), 0) + texelFetch(uB, p, 0);
}`;
// the square of the picture; each tile holds one colour of the 2 x 2 pixels
const IN_FS = `${HEAD}uniform vec4 uAt; uniform vec2 uRight, uSize;
void main() {
  vec2 p = floor(gl_FragCoord.xy); p.x -= float(vTile * uSide);
  mediump vec4 r;
  for (int i = 0; i < 4; i++) {
    vec2 c = ((p * 2. + vec2(i & 1, i >> 1) + .5) / float(uSide) - 1.) * uAt.z;
    r[i] = texture(uA, (uAt.xy + uRight * c.x + vec2(-uRight.y, uRight.x) * c.y) / uSize)[vTile];
  }
  o = r * 2. - 1.;
}`;
// what a trained network would do with its answer: move the pixels, change the light, paint a little
const SHOW_VS = `#version 300 es
uniform vec4 uRect; out vec2 vAt;
void main() { vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1); vAt = c; gl_Position = vec4(mix(uRect.xy, uRect.zw, c), 0., 1.); }`;
const SHOW_FS = `#version 300 es
precision highp float;
in vec2 vAt; out vec4 o;
uniform sampler2D uA, uNet; uniform vec4 uAt; uniform vec2 uRight, uSize; uniform float uSide, uStrength;
vec4 net(float tile) { return texture(uNet, vec2((clamp(vAt.x * uSide, .5, uSide - .5) + tile * uSide) / (2. * uSide), vAt.y)); }
void main() {
  vec4 a = net(0.) * uStrength, b = net(1.) * uStrength;
  vec2 c = (vAt * 2. - 1. + a.xy) * uAt.z;
  vec3 s = texture(uA, (uAt.xy + uRight * c.x + vec2(-uRight.y, uRight.x) * c.y) / uSize).rgb;
  o = vec4(mix(s * exp2(a.z), b.rgb, clamp(b.a, 0., 1.)), 1.);
}`;

const programs = new WeakMap(); // per context: networks of different sizes share them
function program(gl, vs, fs) {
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
  for (const [name, unit] of [['uA', 0], ['uB', 1], ['uNet', 1]]) if (at[name]) gl.uniform1i(at[name], unit);
  const made = { p, at };
  mine.set(fs, made);
  return made;
}

/** Even random numbers from -1 to 1, the same every time. */
export function random(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2147483648 - 1; };
}

export class Net {
  /** weights are random: the speed does not depend on them. */
  constructor(gl, size, seed = 1) {
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('half float');
    this.gl = gl; this.size = size;
    const plan = this.plan = network(size), { at, slots } = places(plan), next = random(seed), align = gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT);
    this.vao = gl.createVertexArray();
    this.slots = slots.map(({ side, channels }) => this.target(side * channels / 4, side, gl.RGBA16F, gl.NEAREST));
    this.where = at;
    const chunks = [];
    let floats = 0;
    this.steps = plan.steps.map((s) => {
      const from = plan.shapes[s.a], to = plan.shapes[s.out], tiles = to.channels / 4, step = { ...s, side: to.side, tiles, draws: [] };
      if (s.op === 'up') { step.program = program(gl, VS, UP_FS); step.draws.push({ first: 0, count: tiles }); return step; }
      const inputs = from.channels / 4, per = s.op === 'pw' ? 4 * inputs + 1 : 10, group = Math.min(tiles, Math.floor(WINDOW / per)), scale = s.op === 'pw' ? 2 / Math.sqrt(from.channels) : 0.6;
      step.program = program(gl, VS, s.op === 'pw' ? pwFS(inputs, group, s.b !== null, s.last) : dwFS(group));
      step.weights = new Float32Array(tiles * per * 4).map(() => next() * scale);
      step.bytes = group * per * VEC4;
      for (let first = 0; first < tiles; first += group) {
        const offset = Math.ceil(floats * 4 / align) * align;
        chunks.push([offset / 4, step.weights.subarray(first * per * 4, (first + group) * per * 4)]);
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
    this.input = program(gl, VS, IN_FS);
    this.show = program(gl, SHOW_VS, SHOW_FS);
  }

  target(w, h, format, filter) {
    const gl = this.gl, tex = gl.createTexture(), fbo = gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('half float target');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo, w, h };
  }

  into(t) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.COLOR_ATTACHMENT0]); // phones would load the old content first
    gl.viewport(0, 0, t.w, t.h);
  }

  bind(unit, tex) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); }

  place(at, sq, W, H) {
    const gl = this.gl;
    gl.uniform4f(at.uAt, sq.middle[0], sq.middle[1], sq.half, 0);
    gl.uniform2fv(at.uRight, sq.right);
    gl.uniform2f(at.uSize, W, H);
  }

  /** picture: texture of the camera frame, sq: see square() in plan.js. */
  run(picture, sq, W, H) {
    const gl = this.gl, first = this.slots[this.where[0]];
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.vao);
    this.into(first);
    gl.useProgram(this.input.p);
    this.bind(0, picture);
    this.place(this.input.at, sq, W, H);
    gl.uniform1i(this.input.at.uSide, this.size.side / 2);
    gl.uniform1i(this.input.at.uTiles, 3);
    gl.uniform1i(this.input.at.uFirst, 0);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 3);
    for (const s of this.steps) {
      const { p, at } = s.program;
      this.into(this.slots[this.where[s.out]]);
      gl.useProgram(p);
      this.bind(0, this.slots[this.where[s.a]].tex);
      if (s.b !== null) this.bind(1, this.slots[this.where[s.b]].tex);
      gl.uniform1i(at.uSide, s.side);
      gl.uniform1i(at.uTiles, s.tiles);
      if (at.uStride) gl.uniform1i(at.uStride, s.stride);
      for (const d of s.draws) {
        gl.uniform1i(at.uFirst, d.first);
        if (s.bytes) gl.bindBufferRange(gl.UNIFORM_BUFFER, 0, this.weights, d.offset, s.bytes);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, d.count);
      }
    }
    this.rest();
  }

  get answer() { return this.slots[this.where[this.plan.shapes.length - 1]]; }

  /** Draws the square with the network's answer applied into `rect` (clip space) of the canvas. strength 0: the picture as it is, for the same work. */
  draw(picture, sq, W, H, canvas, rect, strength = 0) {
    const gl = this.gl, { p, at } = this.show, out = this.answer;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.bindVertexArray(this.vao);
    gl.useProgram(p);
    this.bind(0, picture);
    this.bind(1, out.tex);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    this.place(at, sq, W, H);
    gl.uniform4fv(at.uRect, rect);
    gl.uniform1f(at.uSide, this.size.side / 2);
    gl.uniform1f(at.uStrength, strength);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.rest();
  }

  /** Leaves the context as the engine of the lens expects it. */
  rest() {
    const gl = this.gl;
    gl.bindVertexArray(null);
    this.bind(1, null);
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
    for (const s of this.slots) { gl.deleteTexture(s.tex); gl.deleteFramebuffer(s.fbo); }
    gl.deleteBuffer(this.weights);
    gl.deleteVertexArray(this.vao);
  }
}

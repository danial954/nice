// The network of plan.js once more, with WebGPU: compute shaders, 16-bit numbers where the phone has them, four pixels for each reading of the weights.
// Only for the comparison of speed: its input is a fixed pattern, nothing goes to the screen.
import { network, places } from './plan.js';
import { random, stepWeights } from './net.js';

const SPAN = 4, GROUP = [2, 4]; // pixels in a row per thread; threads per group

const half = new Float32Array(1), bits = new Uint32Array(half.buffer);
/** A number as 16 bits; small ones become 0. */
export function toHalf(v) {
  half[0] = v;
  const b = bits[0], sign = b >>> 16 & 0x8000, e = (b >>> 23 & 255) - 112, m = (b & 0x7fffff) + 0x1000;
  if (e <= 0) return sign;
  return sign | Math.min(0x7bff, (e << 10) + (m >>> 13));
}
export const fromHalf = (h) => { const e = h >>> 10 & 31, m = h & 1023; return (h & 0x8000 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + m / 1024) : m * 2 ** -24); };

const shader = (F, s, tiles, stride) => {
  const px = Array.from({ length: SPAN }, (_, i) => i), at = (i) => `vec2i(p.x + ${i}, p.y)`;
  const body = {
    pw: () => `let k = tile * ${tiles + 1}u;
  ${px.map((i) => `var s${i} = w[k + ${tiles}u][0];`).join(' ')}
  for (var i = 0u; i < ${tiles}u; i++) {
    let m = w[k + i];
    ${px.map((i) => `s${i} += m * vec4<${F}>(textureLoad(a, ${at(i)}, i, 0));`).join('\n    ')}
  }
  ${px.map((i) => `textureStore(o, ${at(i)}, tile, vec4f(${s.last ? `s${i}` : `clamp(s${i}, vec4<${F}>(0), vec4<${F}>(6))`}${s.b !== null ? ` + vec4<${F}>(textureLoad(b, ${at(i)}, tile, 0))` : ''}));`).join('\n  ')}`,
    dw: () => `let k = tile * 10u;
  let top = vec2i(textureDimensions(a)) - 1;
  var s: array<vec4<${F}>, ${SPAN}>;
  for (var i = 0; i < ${SPAN}; i++) { s[i] = w[k + 9u]; }
  for (var y = 0; y < 3; y++) { for (var x = 0; x < 3; x++) {
    let m = w[k + u32(y * 3 + x)];
    for (var i = 0; i < ${SPAN}; i++) {
      var q = abs(vec2i(p.x + i, p.y) * ${stride} + vec2i(x, y) - 1);
      q = min(q, 2 * top - q);
      s[i] += m * vec4<${F}>(textureLoad(a, q, tile, 0));
    }
  } }
  for (var i = 0; i < ${SPAN}; i++) { textureStore(o, vec2i(p.x + i, p.y), tile, vec4f(clamp(s[i], vec4<${F}>(0), vec4<${F}>(6)))); }`,
    up: () => px.map((i) => `textureStore(o, ${at(i)}, tile, textureLoad(a, ${at(i)} / 2, tile, 0) + textureLoad(b, ${at(i)}, tile, 0));`).join('\n  '),
  }[s.op]();
  return `${F === 'f16' ? 'enable f16;\n' : ''}@group(0) @binding(0) var a: texture_2d_array<f32>;
@group(0) @binding(1) var o: texture_storage_2d_array<rgba16float, write>;
${s.b !== null ? '@group(0) @binding(2) var b: texture_2d_array<f32>;' : ''}
${s.op === 'up' ? '' : `@group(0) @binding(3) var<storage, read> w: array<${s.op === 'pw' ? `mat4x4<${F}>` : `vec4<${F}>`}>;`}
@compute @workgroup_size(${GROUP[0]}, ${GROUP[1]}) fn main(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy) * vec2i(${SPAN}, 1);
  let tile = id.z;
  ${body}
}`;
};

/** The device, or null where there is none. short: 16-bit numbers if it has them. */
export async function openGpu(short = true) {
  const adapter = await self.navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
  if (!adapter) return null;
  const f16 = short && adapter.features.has('shader-f16'), device = await adapter.requestDevice({ requiredFeatures: f16 ? ['shader-f16'] : [] });
  return { device, F: f16 ? 'f16' : 'f32' };
}

export class GpuNet {
  static async create({ device, F }, size, seed = 1) {
    const self = new GpuNet(), plan = network(size), { at, slots } = places(plan), next = random(seed), half = F === 'f16', made = new Map();
    const use = { read: GPUTextureUsage.TEXTURE_BINDING, write: GPUTextureUsage.STORAGE_BINDING, copy: GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST };
    const tex = slots.map(({ side, channels }) => device.createTexture({ size: [side, side, channels / 4], format: 'rgba16float', usage: use.read | use.write | use.copy }));
    const views = tex.map((t) => t.createView({ dimension: '2d-array' }));
    device.pushErrorScope('validation');
    self.steps = await Promise.all(plan.steps.map((s) => ({ s, w: s.op === 'up' ? null : stepWeights(s, plan.shapes, next) })).map(async ({ s, w }) => {
      const to = plan.shapes[s.out], code = shader(F, s, plan.shapes[s.a].channels / 4, s.stride);
      if (!made.has(code)) made.set(code, device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } }));
      const pipeline = await made.get(code), entries = [{ binding: 0, resource: views[at[s.a]] }, { binding: 1, resource: views[at[s.out]] }];
      if (s.b !== null) entries.push({ binding: 2, resource: views[at[s.b]] });
      if (w) {
        let { values, per } = w;
        if (s.op === 'pw') { // whole matrices only: three empty columns after the offset
          const wide = new Float32Array(values.length / per * (per + 3));
          for (let i = 0; i * per * 4 < values.length; i++) wide.set(values.subarray(i * per * 4, (i + 1) * per * 4), i * (per + 3) * 4);
          values = wide;
        }
        const data = half ? Uint16Array.from(values, toHalf) : values, buffer = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        device.queue.writeBuffer(buffer, 0, data);
        entries.push({ binding: 3, resource: { buffer } });
      }
      return { pipeline, group: device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }), size: [Math.ceil(to.side / SPAN / GROUP[0]), Math.ceil(to.side / GROUP[1]), to.channels / 4] };
    }));
    const bad = await device.popErrorScope();
    if (bad) throw new Error(bad.message);
    Object.assign(self, { device, tex, first: tex[at[0]], last: tex[at[plan.shapes.length - 1]], input: plan.shapes[0], output: plan.shapes.at(-1) });
    return self;
  }

  /** values: tile after tile, side x side x 4 each. */
  feed(values) {
    const { side, channels } = this.input;
    this.device.queue.writeTexture({ texture: this.first }, Uint16Array.from(values, toHalf), { bytesPerRow: side * 8, rowsPerImage: side }, [side, side, channels / 4]);
  }

  run() {
    const e = this.device.createCommandEncoder(), pass = e.beginComputePass();
    for (const s of this.steps) { pass.setPipeline(s.pipeline); pass.setBindGroup(0, s.group); pass.dispatchWorkgroups(...s.size); }
    pass.end();
    this.device.queue.submit([e.finish()]);
  }

  done() { return this.device.queue.onSubmittedWorkDone(); }

  /** The answer, tile after tile. */
  async read() {
    const { side, channels } = this.output, row = Math.ceil(side * 8 / 256) * 256, tiles = channels / 4, buffer = this.device.createBuffer({ size: row * side * tiles, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const e = this.device.createCommandEncoder();
    e.copyTextureToBuffer({ texture: this.last }, { buffer, bytesPerRow: row, rowsPerImage: side }, [side, side, tiles]);
    this.device.queue.submit([e.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const raw = new Uint16Array(buffer.getMappedRange()), out = [];
    for (let t = 0; t < tiles; t++) for (let y = 0; y < side; y++) for (let x = 0; x < side * 4; x++) out.push(fromHalf(raw[(t * side + y) * row / 2 + x]));
    return out;
  }

  close() { for (const t of this.tex) t.destroy(); }
}

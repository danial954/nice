// The speed test: the lens as it is (../lips/), with an untrained network of the right shape on top. Measures finished pictures, not sent ones.
import { Lanes } from '../lips/lanes.js';
import { GpuNet, openGpu } from './gpu.js';
import { Net, random } from './net.js';
import { SIZES, best, square, summary } from './plan.js';

const FULL = { warm: 2500, step: 9000, long: 60000, settle: 60000, wake: 500, alone: 900 }, QUICK = { warm: 400, step: 1200, long: 2500, settle: 1500, wake: 100, alone: 250 };
const WAYS = ['loop', 'fixed', 'quad', 'gpu'], COMPARED = SIZES;
const FAST = ['quad']; // compared on the page; on the owner's phone it beat the others by far with M and L, ?ways compares all again
const LIVE = [['M', 1], ['L', 2], ['L', 1], ['XL', 2], ['XL', 1]]; // size, and over how many pictures one run is spread
const WAITING = 3; // pictures the graphics chip may still owe; more would only pile up delay
const INSET = 0.34; // the small picture of the square, share of the canvas width
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

let lanes, canvas, net = null, origin = 0, face = false, last = null, owed = [], polling = false, gaps = [], lags = [], seen = null;

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      ({ canvas, origin } = data);
      lanes = await Lanes.create(canvas, data.base, data.parts, () => self.postMessage({ type: 'done', room: lanes.room, face }));
      wrap(lanes.engine);
      lanes.engine.set(data.settings);
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'frame') lanes.frame(data);
    else if (data.type === 'hidden') last = null;
    else if (data.type === 'run') self.postMessage({ type: 'result', result: await run(data.quick ? QUICK : FULL, data.ways ? WAYS : FAST) });
    else if (data.type === 'check') self.postMessage({ type: 'check', ...await check(data.size) });
  } catch (e) {
    data.frame?.close?.();
    self.postMessage({ type: 'error', message: String(e && e.message || e), fatal: data.type !== 'frame' });
  }
};

/** After every picture of the lens the network runs on that same picture. */
function wrap(engine) {
  const draw = engine.draw.bind(engine), gl = engine.gl;
  engine.draw = (frame, W, H, marks, now) => {
    face = !!marks;
    if (owed.length >= WAITING) return;
    draw(frame, W, H, marks, now);
    if (marks) seen = { sq: square(marks, W, H), W, H };
    if (marks && net) {
      net.run(engine.video, seen.sq, W, H);
      const w = 2 * INSET, h = w * canvas.width / canvas.height;
      net.draw(engine.video, seen.sq, W, H, canvas, { rect: [-1 + w, 1, -1, 1 - h] }); // mirrored and upright like the lens
    }
    owed.push({ sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), now, face });
    gl.flush();
    if (!polling) { polling = true; poll(gl); }
  };
}

/** Pictures count when the graphics chip has finished them. */
function poll(gl) {
  while (owed.length && gl.getSyncParameter(owed[0].sync, gl.SYNC_STATUS) === gl.SIGNALED) {
    const o = owed.shift(), t = performance.now();
    gl.deleteSync(o.sync);
    if (!o.face) { last = null; continue; } // no network ran: says nothing
    if (last !== null) { gaps.push(t - last); lags.push(t + performance.timeOrigin - origin - o.now); }
    last = t;
  }
  polling = owed.length > 0;
  if (polling) setTimeout(poll, 1, gl);
}

const seconds = () => gaps.reduce((x, y) => x + y, 0);
const clear = () => { gaps = []; lags = []; last = null; };
async function measure(warm, ms) {
  for (const time of [warm, ms]) { clear(); while (seconds() < time) await wait(50); }
  return summary(gaps, lags);
}

/** ms for one run with nothing else going on. once(n): n runs, back when they are finished. The warm-up also wakes the graphics chip. */
async function clock(T, once) {
  const start = performance.now();
  let n = 2, one = Infinity;
  while (performance.now() - start < T.wake || one === Infinity) { const a = performance.now(); await once(n); one = (performance.now() - a) / n; }
  n = Math.max(3, Math.min(200, Math.round(T.alone / one)));
  const a = performance.now();
  await once(n);
  return (performance.now() - a) / n;
}

function change(size, options) { net?.close(); net = size ? new Net(lanes.engine.gl, size, options) : null; }

/** Every way with every size, while camera and tracker rest. */
async function compare(T, names, tell) {
  const table = [], gl = lanes.engine.gl;
  lanes.paused = true;
  await wait(400);
  try {
    const ways = names.map((way) => ({ way, ms: [] }));
    for (const row of ways) {
      const { way } = row;
      if (!row.again) tell();
      table.push(row);
      try {
        const gpu = way === 'gpu' ? await openGpu(!row.again) : null;
        if (way === 'gpu' && !gpu) { row.missing = true; continue; }
        if (gpu) row.numbers = gpu.F;
        for (const size of COMPARED) {
          if (gpu) {
            const g = await GpuNet.create(gpu, size);
            g.feed(new Float32Array(g.input.side ** 2 * g.input.channels).map(random(3)));
            row.ms.push(await clock(T, (n) => { for (let i = 0; i < n; i++) g.run(); return g.done(); }));
            g.close();
          } else {
            const n1 = new Net(gl, size, { way });
            row.ms.push(await clock(T, (n) => { for (let i = 0; i < n; i++) n1.run(lanes.engine.video, seen.sq, seen.W, seen.H); n1.read(1, 1); }));
            n1.close();
          }
        }
        gpu?.device.destroy();
      } catch (e) {
        row.error = String(e && e.message || e).slice(0, 120);
        if (row.numbers === 'f16') ways.push({ way, ms: [], again: true }); // once more with 32 bits
      }
    }
  } finally { lanes.paused = false; clear(); }
  return table;
}

async function run(T, names) {
  let at = 0;
  const steps = names.length + LIVE.length + 2, tell = () => self.postMessage({ type: 'step', at: ++at, of: steps }), end = performance.now() + T.settle;
  while (!seen || (!lanes.settled && performance.now() < end)) await wait(100); // the lens looks for the fastest tracker first
  lanes.settled = true; // from here on it stays with it
  while (lanes.busy) await wait(100);
  const table = await compare(T, names, tell), quick = table.filter((r) => r.way !== 'gpu' && r.ms.length === COMPARED.length).sort((a, b) => a.ms[1] - b.ms[1])[0];
  tell();
  const live = [{ name: '', spread: 0, ...await measure(T.warm, T.step) }];
  for (const [name, spread] of LIVE) {
    tell();
    change(SIZES.find((s) => s.name === name), { way: quick.way, spread });
    live.push({ name, spread, ...await measure(T.warm, T.step) });
  }
  // heat: the best one goes on for a while
  tell();
  const { name, spread } = best(live);
  change(SIZES.find((s) => s.name === name), { way: quick.way, spread });
  const start = await measure(T.warm, T.step);
  while (seconds() < T.long) await wait(200);
  const late = await measure(0, T.step);
  change(null);
  return { table, way: quick.way, plan: lanes.stats().plan, live, long: { name, spread, start, late } };
}

/** For the tests: input and answer of a small network, for every way. */
async function check(size) {
  const { sq, W, H } = seen, gl = lanes.engine.gl, out = {};
  lanes.paused = true;
  await wait(300);
  const read = (n) => { n.run(lanes.engine.video, sq, W, H); return n.read(); };
  // the input itself: a network cut off after its input
  const n = new Net(gl, size, { way: 'loop' }), first = n.slots[n.where[0]];
  n.cuts = [0, 0];
  n.run(lanes.engine.video, sq, W, H);
  const input = new Float32Array(first.w * first.h * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, first.fbo);
  gl.readPixels(0, 0, first.w, first.h, gl.RGBA, gl.FLOAT, input);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  n.close();
  for (const way of WAYS) {
    if (way === 'gpu') continue;
    const one = new Net(gl, size, { way, seed: 7 });
    out[way] = [...read(one)];
    one.close();
    const two = new Net(gl, size, { way, seed: 7, spread: 2 });
    read(two);
    out[`${way} in two`] = [...read(two)];
    two.close();
  }
  const error = gl.getError(), gpu = await openGpu();
  if (gpu) {
    const g = await GpuNet.create(gpu, size, 7), { side, channels } = g.input, tiles = channels / 4, apart = new Float32Array(input.length);
    for (let t = 0; t < tiles; t++) for (let y = 0; y < side; y++) apart.set(input.subarray((y * tiles + t) * side * 4, (y * tiles + t + 1) * side * 4), (t * side + y) * side * 4);
    g.feed(apart); g.run();
    const flat = await g.read(), last = g.output, k = last.channels / 4, joined = [];
    for (let y = 0; y < last.side; y++) for (let t = 0; t < k; t++) joined.push(...flat.slice((t * last.side + y) * last.side * 4, (t * last.side + y + 1) * last.side * 4));
    out[`gpu ${gpu.F}`] = joined;
  }
  lanes.paused = false;
  return { size, out, input: [...input], error };
}

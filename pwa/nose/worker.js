// The speed test: the lens as it is (../lips/), with an untrained network of the right shape on top. Measures finished pictures, not sent ones.
import { Lanes } from '../lips/lanes.js';
import { Net } from './net.js';
import { SIZES, network, pick, square, summary, work } from './plan.js';

const FULL = { warm: 3000, step: 12000, long: 120000, settle: 60000 }, QUICK = { warm: 500, step: 1500, long: 3000, settle: 1500 };
const WAITING = 3; // pictures the graphics chip may still owe; more would only pile up delay
const ALONE = { least: 4, ms: 500 };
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
    else if (data.type === 'run') self.postMessage({ type: 'result', result: await run(data.quick ? QUICK : FULL) });
    else if (data.type === 'check') self.postMessage({ type: 'check', ...check(data.size) });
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
      net.draw(engine.video, seen.sq, W, H, canvas, [-1 + w, 1, -1, 1 - h]); // mirrored and upright like the lens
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

/** ms for one run of the network with nothing else going on. */
async function alone() {
  lanes.paused = true;
  await wait(400);
  const time = (n) => { const a = performance.now(); for (let i = 0; i < n; i++) net.run(lanes.engine.video, seen.sq, seen.W, seen.H); net.read(1, 1); return (performance.now() - a) / n; };
  try { time(1); const one = time(ALONE.least); return time(Math.max(ALONE.least, Math.min(60, Math.round(ALONE.ms / one)))); } finally { lanes.paused = false; clear(); }
}

function change(size) { net?.close(); net = size ? new Net(lanes.engine.gl, size) : null; }

async function run(T) {
  const steps = SIZES.length + 3, tell = (i) => self.postMessage({ type: 'step', at: i + 1, of: steps });
  const plan = () => { const s = lanes.stats(); return s.plan; };
  tell(0);
  const end = performance.now() + T.settle;
  while (!seen || (!lanes.settled && performance.now() < end)) await wait(100); // the lens looks for the fastest tracker first
  lanes.settled = true; // from here on it stays with it
  while (lanes.busy) await wait(100);
  const bare = { plan: plan(), ...await measure(T.warm, T.step) }, results = [];
  for (const [i, size] of SIZES.entries()) {
    tell(i + 1);
    change(size);
    const ms = await alone();
    results.push({ name: size.name, work: work(network(size)), alone: ms, plan: plan(), ...await measure(T.warm, T.step) });
  }
  // the network and a tracker on the graphics chip get in each other's way: try the other kind of tracker as well
  tell(SIZES.length + 1);
  const best = pick(results, bare.fps), usual = plan(), count = lanes.room;
  change(SIZES[best]);
  let other = null;
  try {
    const [kind, n] = usual.startsWith('GPU') ? ['CPU', 2] : ['GPU', 1];
    await lanes.use(kind, n);
    other = { name: SIZES[best].name, plan: plan(), ...await measure(T.warm, T.step) };
    if (other.fps <= results[best].fps) await lanes.use(usual.slice(0, 3), count);
  } catch (e) { console.warn('other tracker', e); }
  // heat
  tell(SIZES.length + 2);
  const start = await measure(T.warm, T.step), used = plan();
  while (seconds() < T.long) await wait(200);
  const late = await measure(0, T.step);
  return { bare, results, other, long: { name: SIZES[best].name, plan: used, start, late } };
}

/** For the tests: the answer of a small network, its weights and its input. */
function check(size) {
  const { sq, W, H } = seen, gl = lanes.engine.gl, n = new Net(gl, size, 7);
  n.run(lanes.engine.video, sq, W, H);
  const out = n.read(), first = n.slots[n.where[0]];
  n.into(first); // the input's texture has been used again since: make it once more
  n.steps = [];
  n.run(lanes.engine.video, sq, W, H);
  const input = new Float32Array(first.w * first.h * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, first.fbo);
  gl.readPixels(0, 0, first.w, first.h, gl.RGBA, gl.FLOAT, input);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const error = gl.getError();
  n.close();
  return { out: [...out], input: [...input], error };
}

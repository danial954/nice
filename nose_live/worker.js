// The nose lens: the camera picture as it is, the tracker of ../lips/, and the trained network of ../nose/net.js on the square around the nose.
import { Lanes } from '../lips/lanes.js';
import { Net } from '../nose/net.js';
import { SIZES, rest, square, summary } from '../nose/plan.js';
import { SPREAD, WEIGHTS, share } from './look.js';

const WAITING = 3; // pictures the graphics chip may still owe; more would only pile up delay
const KEEP = 60; // pictures the shown speed is taken from

let lanes, canvas, net = null, wanted = 0, origin = 0, at = null, strength = 1, compare = false, face = false, last = null, owed = [], polling = false, gaps = [], lags = [];

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      ({ canvas, origin } = data);
      lanes = await Lanes.create(canvas, data.base, data.parts, () => self.postMessage({ type: 'done', room: lanes.room, face, yaw: lanes.engine.head?.yaw, ...summary(gaps, lags) }));
      wrap(lanes.engine);
      lanes.engine.set({ volume: 0, camera: false, mirror: true });
      await use(data.size);
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'frame') lanes.frame(data);
    else if (data.type === 'hidden') last = null;
    else if (data.type === 'set') ({ strength = strength, compare = compare } = data);
    else if (data.type === 'size') { await use(data.size); self.postMessage({ type: 'size', size: data.size }); }
  } catch (e) {
    data.frame?.close?.();
    self.postMessage({ type: 'error', message: String(e && e.message || e), fatal: data.type !== 'frame' });
  }
};

const loaded = new Map();
/** Changes to a trained network; the running one goes on until the new one is ready. */
async function use(size) {
  const turn = ++wanted;
  if (!loaded.has(size)) {
    const r = await fetch(new URL(WEIGHTS[size], import.meta.url));
    if (!r.ok) throw new Error(`${WEIGHTS[size]} ${r.status}`);
    loaded.set(size, new Float32Array(await r.arrayBuffer()));
  }
  if (turn !== wanted) return; // another one was asked for meanwhile
  const next = new Net(lanes.engine.gl, SIZES.find((s) => s.name === size), { spread: SPREAD, steady: true, weights: loaded.get(size) });
  // one run on nothing: the phone gets its programs ready now, not at the first picture of the face
  for (let i = 0; i < SPREAD; i++) next.run(lanes.engine.video, { middle: [0, 0], half: 1, right: [1, 0] }, 1, 1);
  next.read(1, 1);
  next.restart();
  net?.close();
  net = next;
  gaps = []; lags = []; last = null;
}

/** The landmarks as the lens draws with them, without the tremble of the tracker (shares of the picture again); the raw ones made the nose shake (owner, Dec 29). */
export function calm({ marks: m }, raw, W, H) {
  const out = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i += 3) { out[i] = m[i] / W; out[i + 1] = m[i + 1] / H; }
  return out;
}

/** After every picture the network runs on that same picture; its answer is drawn as soon as there is one. */
function wrap(engine) {
  const draw = engine.draw.bind(engine), gl = engine.gl;
  engine.draw = (frame, W, H, marks, now) => {
    face = !!marks;
    if (owed.length >= WAITING) return;
    draw(frame, W, H, marks, now);
    if (marks && net) {
      const sq = at = rest(at, square(calm(engine, marks, W, H), W, H)), k = compare ? 0 : strength * share(engine.head?.yaw ?? 0);
      net.run(engine.video, sq, W, H);
      if (net.ready && k > 0) net.draw(engine.video, sq, W, H, canvas, { mirror: engine.settings.mirror, strength: k });
    } else { at = null; net?.restart(); } // half an answer about a picture of long ago is of no use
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
    if (!o.face) { last = null; continue; }
    if (last !== null) { gaps.push(t - last); lags.push(t + performance.timeOrigin - origin - o.now); }
    for (const l of [gaps, lags]) if (l.length > KEEP) l.shift();
    last = t;
  }
  polling = owed.length > 0;
  if (polling) setTimeout(poll, 1, gl);
}

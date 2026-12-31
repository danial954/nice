// The nose lens: the camera picture as it is, the tracker of ../lips/, and the trained network of ../nose/net.js on the square around the nose.
import { Lanes } from '../lips/lanes.js';
import { DrawnNet, readMesh } from '../nose/drawn.js';
import { Form } from '../nose/form.js';
import { Net } from '../nose/net.js';
import { measured, points, steady } from '../nose/placing.js';
import { SIZES, follow, pose, spots, square, summary } from '../nose/plan.js';
import { calm, outlines } from '../nose/asli/behind.js';
import { DrawnNet as MainNet } from '../nose/asli/drawn.js';
import * as main from '../nose/asli/placing.js';
import { walls } from '../nose/asli/walls.js';
import { ASIDE, EDGES, FACE, FORMS, FRAME, MESHES, MODELS, PLAIN, SPREAD, TRIALS, eased } from './look.js';

const WAITING = 3; // pictures the graphics chip may still owe; more would only pile up delay
const KEEP = 60; // pictures the shown speed is taken from

let edges = null, behind = null, lit = null, held = null, width = null, kits = null, whole = false; // only for the way of the main version (whole)
let lanes, canvas, net = null, wanted = 0, origin = 0, at = null, seen = null, solid = null, mesh = null, mean = null, shown = null, form = null, forms = new Map(), models = null, model = PLAIN, wish = {}, changed = false, compare = false, face = false, last = null, owed = [], polling = false, gaps = [], lags = [];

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
    else if (data.type === 'set') { compare = data.compare ?? compare; }
    else if (data.type === 'size') { await use(data.size); self.postMessage({ type: 'size', size: data.size }); }
  } catch (e) {
    data.frame?.close?.();
    self.postMessage({ type: 'error', message: String(e && e.message || e), fatal: !['frame', 'set'].includes(data.type) });
  }
};

const loaded = new Map();
async function file(name) {
  const r = await fetch(new URL(name, import.meta.url));
  if (!r.ok) throw new Error(`${name} ${r.status}`);
  return r;
}
/** Changes to another version; the running one goes on until the new one is ready. */
async function use(size) {
  const turn = ++wanted, [weights, name, way] = TRIALS[size];
  if (!loaded.has(weights)) loaded.set(weights, new Float32Array(await (await file(weights)).arrayBuffer()));
  if (!kits) {
    const json = (name) => file(name).then((r) => r.json()), [f, frame, { sliders }, list, net_, ...meshes] = await Promise.all([json(FACE), json(FRAME), json(FORMS), json(MODELS), json(EDGES), ...MESHES.map((m) => file(m).then((r) => r.arrayBuffer()).then(readMesh))]), m = list.models.man_classic, moves = new Int16Array(await (await file(m.file)).arrayBuffer());
    [mean, models, edges] = [f, list, net_];
    kits = meshes.map((mesh) => { const plain = new Form(mesh, frame, sliders); return { mesh, forms: { [PLAIN]: plain, man_classic: plain.model(moves, list.step, m.slope) } }; });
  }
  if (turn !== wanted) return; // another one was asked for meanwhile
  const gl = lanes.engine.gl, XL = SIZES.find((s) => s.name === 'XL'), how = { spread: SPREAD, steady: true, weights: loaded.get(weights) }, kit = kits[way ? 1 : 0], next = new (way ? MainNet : DrawnNet)(gl, XL, kit.mesh, how);
  // one run on nothing: the phone gets its programs ready now, not at the first picture of the face
  if (next.place3d) next.place3d({ turn: [1, 0, 0, 0], ends: [[0, -0.5], [0, 0.5]] }, { middle: [0, 0], half: 1, right: [1, 0] });
  for (let i = 0; i < SPREAD; i++) next.run(lanes.engine.video, { middle: [0, 0], half: 1, right: [1, 0] }, 1, 1);
  next.read(1, 1);
  next.restart();
  net?.close();
  [net, mesh, form, whole] = [next, kit.mesh, kit.forms[name], way];
  solid = held = width = behind = lit = null;
  changed = true;
  gaps = []; lags = []; last = null;
}

/** After every picture the network runs on that same picture; its answer is drawn as soon as there is one. */
function wrap(engine) {
  const draw = engine.draw.bind(engine), gl = engine.gl;
  engine.draw = (frame, W, H, marks, now) => {
    face = !!marks;
    if (owed.length >= WAITING) return;
    draw(frame, W, H, marks, now);
    if (marks && net) {
      const places = spots(marks, W, H), sq = at = follow(at, square(marks, W, H), places, seen), lies = pose(places, sq, engine.head.z);
      shown = eased(shown, engine.head.yaw);
      const k = compare ? 0 : shown;
      if (net.place3d) { if (changed) { net.reshape(form.points(wish)); changed = false; } if (whole) {
          const spot = main.points(marks, W, H), now = (held ??= new main.Size(mesh)).of(main.measured(spot, mean)), yaw = engine.head.yaw;
          solid = main.steady(solid, now, places, seen, sq.half); width ??= new main.Width(mesh, models.width); solid.wide = width.of(spot, now); lit = walls(spot, sq);
          behind = Math.abs(yaw) > ASIDE ? calm(behind, outlines(spot, edges, sq, spot[1][0] - (spot[50][0] + spot[280][0]) / 2), sq) : null;
        } else solid = steady(solid, measured(points(marks, W, H), mean), places, seen, sq.half);
        net.place3d(solid, sq, lies); } else solid = null;
      seen = places;
      net.run(engine.video, sq, W, H, lies);
      if (net.ready && k > 0) net.draw(engine.video, sq, W, H, canvas, { mirror: engine.settings.mirror, strength: k, pose: lies, ...(whole ? { behind, shade: 1, walls: lit } : {}) });
    } else { at = seen = shown = solid = held = width = behind = lit = null; net?.restart(); } // half an answer about a picture of long ago is of no use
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

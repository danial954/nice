// The nose lens: the camera picture as it is, the tracker of ../lips/, and the trained network of ../nose/net.js on the square around the nose.
import { Lanes } from '../lips/lanes.js';
import { calm, outlines } from '../nose/behind.js';
import { DrawnNet, readMesh } from '../nose/drawn.js';
import { Form } from '../nose/form.js';
import { FAR, Memory, line } from '../nose/memory.js';
import { Net } from '../nose/net.js';
import { Width, measured, points, steady } from '../nose/placing.js';
import { SIZES, follow, pose, spots, square, summary } from '../nose/plan.js';
import { walls } from '../nose/walls.js';
import { ASIDE, EDGES, FACE, FORMS, FRAME, MESH, MODELS, PLAIN, SPREAD, WEIGHTS, eased } from './look.js';

const WAITING = 3; // pictures the graphics chip may still owe; more would only pile up delay
const KEEP = 60; // pictures the shown speed is taken from

let edges = null, memory = null, behind = null, lit = null; // the net of the tracker's landmarks; the outlines of the picture before; where the light on the own nose is read
let lanes, canvas, net = null, wanted = 0, origin = 0, at = null, seen = null, solid = null, mesh = null, mean = null, shown = null, width = null, form = null, forms = new Map(), models = null, model = PLAIN, wish = {}, changed = false, compare = false, room = false, shade = 1, face = false, last = null, owed = [], polling = false, gaps = [], lags = [];

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      ({ canvas, origin } = data);
      lanes = await Lanes.create(canvas, data.base, data.parts, () => self.postMessage({ type: 'done', room: lanes.room, face, yaw: lanes.engine.head?.yaw, lacking: memory?.shown.lacking, ...summary(gaps, lags) }));
      wrap(lanes.engine);
      lanes.engine.set({ volume: 0, camera: false, mirror: true });
      await use(data.size);
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'frame') lanes.frame(data);
    else if (data.type === 'hidden') last = null;
    else if (data.type === 'set') { compare = data.compare ?? compare; shade = data.shade ?? shade; if (data.wish) { wish = data.wish; changed = true; } if (data.nose) await choose(data.nose); }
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
/** Another ready-made nose; the one before stays until its file is there. */
async function choose(name) {
  model = name;
  if (!models) return; // use() asks again
  const m = models.models[name];
  if (!m) throw new Error(`no nose ${name}`);
  if (!forms.has(name)) {
    const moves = new Int16Array(await (await file(m.file)).arrayBuffer());
    forms.set(name, forms.get(PLAIN).model(moves, models.step, m.slope));
  }
  if (model === name) { form = forms.get(name); changed = true; }
}
/** Changes to a trained network; the running one goes on until the new one is ready. */
async function use(size) {
  const turn = ++wanted;
  if (!loaded.has(size)) loaded.set(size, new Float32Array(await (await file(WEIGHTS[size])).arrayBuffer()));
  if (MESH[size] && !mesh) {
    const json = (name) => file(name).then((r) => r.json()), [m, f, frame, { sliders }, list, net_] = await Promise.all([file(MESH[size]).then((r) => r.arrayBuffer()).then(readMesh), json(FACE), json(FRAME), json(FORMS), json(MODELS), json(EDGES)]);
    edges = net_;
    [mesh, mean, form, models] = [m, f, new Form(m, frame, sliders), list];
    forms.set(PLAIN, form);
    if (model !== PLAIN) await choose(model);
  }
  if (turn !== wanted) return; // another one was asked for meanwhile
  const gl = lanes.engine.gl, XL = SIZES.find((s) => s.name === 'XL'), how = { spread: SPREAD, steady: true, weights: loaded.get(size) }, next = MESH[size] ? new DrawnNet(gl, XL, mesh, how) : new Net(gl, XL, how);
  if (next.place3d) memory ??= new Memory(gl, edges, mean);
  // one run on nothing: the phone gets its programs ready now, not at the first picture of the face
  if (next.place3d) next.place3d({ turn: [1, 0, 0, 0], ends: [[0, -0.5], [0, 0.5]] }, { middle: [0, 0], half: 1, right: [1, 0] });
  for (let i = 0; i < SPREAD; i++) next.run(lanes.engine.video, { middle: [0, 0], half: 1, right: [1, 0] }, 1, 1);
  next.read(1, 1);
  next.restart();
  net?.close();
  net = next;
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
      if (net.place3d) { if (changed) { net.reshape(form.points(wish)); changed = false; } const spot = points(marks, W, H), now = measured(spot, mean); solid = steady(solid, now, places, seen, sq.half); width ??= new Width(mesh, models.width); solid.wide = width.of(spot, now); net.place3d(solid, sq, lies); lit = walls(spot, sq);
        const yaw = engine.head.yaw;
        behind = Math.abs(yaw) > FAR ? { ...calm(behind, outlines(spot, edges, sq, spot[1][0] - (spot[50][0] + spot[280][0]) / 2), sq), line: line(spot, sq) } : null;
        room = Math.abs(yaw) > ASIDE;
        memory.look(engine.video, spot, sq, W, H, yaw, behind, performance.now());
      } else solid = null;
      seen = places;
      net.run(engine.video, sq, W, H, lies);
      if (net.ready && k > 0) net.draw(engine.video, sq, W, H, canvas, { mirror: engine.settings.mirror, strength: k, pose: lies, behind, room, memory, shade, walls: lit });
    } else { at = seen = shown = solid = width = behind = lit = null; memory?.lost(performance.now()); net?.restart(); } // half an answer about a picture of long ago is of no use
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

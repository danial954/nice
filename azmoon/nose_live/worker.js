// The nose lens: the camera picture as it is, the tracker of ../lips/, and the trained network of ../nose/net.js on the square around the nose.
import { Lanes } from '../lips/lanes.js';
import { DrawnNet, readMesh } from '../nose/drawn.js';
import { Form } from '../nose/form.js';
import { Net } from '../nose/net.js';
import { Size, measured, points, steady } from '../nose/placing.js';
import { outlines } from '../nose/behind.js';
import { Person } from '../nose/person.js';
import * as edge from '../nose/room.js';
import * as edgeBefore from '../nose/room_before.js'; // only as long as the test page compares with the version before
import { SIZES, follow, pose, spots, square, summary } from '../nose/plan.js';
import { EDGES, FACE, FORMS, FRAME, MESH, MODELS, PERSON, PLAIN, SPREAD, TRIALS, eased } from './look.js';

const WAITING = 3; // pictures the graphics chip may still owe; more would only pile up delay
const FARTHER = 50; // the wall mirrored from any distance, as in the version before
const KEEP = 60; // pictures the shown speed is taken from

let held = null, holds = {}; // the size of the nose; what this version does
let person = null, edges = null, wrong = null; // see room.js
let reading = 0; // ms the last look at the outline took
let kits = new Map(), kit = null,  lanes, canvas, net = null, wanted = 0, origin = 0, at = null, seen = null, solid = null, mesh = null, mean = null, shown = null, form = null, models = null, model = PLAIN, wish = {}, changed = false, compare = false, face = false, last = null, owed = [], polling = false, gaps = [], lags = [];

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      ({ canvas, origin } = data);
      lanes = await Lanes.create(canvas, data.base, data.parts, () => self.postMessage({ type: 'done', room: lanes.room, face, yaw: lanes.engine.head?.yaw, reading, took: person?.took, ...summary(gaps, lags) }));
      wrap(lanes.engine);
      lanes.engine.set({ volume: 0, camera: false, mirror: true });
      await use(data.size);
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'frame') lanes.frame(data);
    else if (data.type === 'hidden') last = null;
    else if (data.type === 'set') { compare = data.compare ?? compare; if (data.wish) { wish = data.wish; changed = true; } if (data.nose) await choose(data.nose); }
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
  if (!kit) return; // use() asks again
  const m = models.models[name], mine = kit;
  if (!m) throw new Error(`no nose ${name}`);
  if (!moved.has(name)) moved.set(name, new Int16Array(await (await file(m.file)).arrayBuffer()));
  if (model !== name || mine !== kit) return; // another one was asked for meanwhile
  kit.forms[name] ??= kit.forms[PLAIN].model(moved.get(name), models.step, m.slope);
  form = kit.forms[name]; changed = true;
}
const moved = new Map(); // the files of the ready-made noses
/** Changes to another version; the running one goes on until the new one is ready. */
async function use(size) {
  const turn = ++wanted, [weights, way] = TRIALS[size];
  if (!loaded.has(weights)) loaded.set(weights, new Float32Array(await (await file(weights)).arrayBuffer()));
  const file3d = way.mesh ?? MESH;
  if (!kits.has(file3d)) {
    const json = (name) => file(name).then((r) => r.json()), [f, frame, { sliders }, list, shape] = await Promise.all([json(FACE), json(FRAME), json(FORMS), json(MODELS), file(file3d).then((r) => r.arrayBuffer()).then(readMesh)]);
    [mean, models] = [f, list];
    kits.set(file3d, { mesh: shape, forms: { [PLAIN]: new Form(shape, frame, sliders) } });
  }
  if (way.room && !person) {
    edges = await (await file(EDGES)).json();
    person = await Person.create(new URL('../lips/vendor/vision_wasm_module_internal.wasm', import.meta.url).href, await (await file(PERSON)).arrayBuffer());
  }
  if (turn !== wanted) return; // another one was asked for meanwhile
  const gl = lanes.engine.gl, XL = SIZES.find((s) => s.name === 'XL'), how = { spread: SPREAD, steady: true, weights: loaded.get(weights) }, own = kits.get(file3d), next = new DrawnNet(gl, XL, own.mesh, how);
  // one run on nothing: the phone gets its programs ready now, not at the first picture of the face
  if (next.place3d) next.place3d({ turn: [1, 0, 0, 0], ends: [[0, -0.5], [0, 0.5]] }, { middle: [0, 0], half: 1, right: [1, 0] });
  for (let i = 0; i < SPREAD; i++) next.run(lanes.engine.video, { middle: [0, 0], half: 1, right: [1, 0] }, 1, 1);
  next.read(1, 1);
  next.restart();
  net?.close();
  [net, kit, mesh, form, holds] = [next, own, own.mesh, own.forms[model] ?? own.forms[PLAIN], way];
  solid = held = wrong = null;
  changed = true;
  gaps = []; lags = []; last = null;
  if (model !== PLAIN) await choose(model);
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
      if (net.place3d) { if (changed) { net.reshape(form.points(wish)); changed = false; } const now = measured(points(marks, W, H), mean, holds.root); solid = steady(solid, holds.held ? (held ??= new Size(mesh)).of(now) : now, places, seen, sq.half); net.place3d(solid, sq, lies); } else solid = null;
      seen = places;
      const { eased: calmer, errors, room, shown: open } = holds.before ? edgeBefore : edge, far = holds.room ? open(engine.head.yaw) * k : 0; let behind = null;
      if (far > 0) {
        const spot = points(marks, W, H), lines = outlines(spot, edges, sq, spot[1][0] - (spot[50][0] + spot[280][0]) / 2);
        const t = performance.now(); person.ask(frame, sq, lines.far, (reach) => { wrong = calmer(wrong, errors(reach, lines)); }); if (performance.now() - t > 0.2) reading = performance.now() - t;
        behind = room(lines, wrong, engine.head.yaw);
      } else wrong = null;
      net.run(engine.video, sq, W, H, lies);
      if (net.ready && k > 0) net.draw(engine.video, sq, W, H, canvas, { mirror: engine.settings.mirror, strength: k, pose: lies, behind, push: far, ...(holds.before ? { close: FARTHER } : {}) });
    } else { at = seen = shown = solid = held = wrong = null; net?.restart(); } // half an answer about a picture of long ago is of no use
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

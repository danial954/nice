// Page of the nose lens: camera and controls. The work happens in worker.js.
import { FIRST, FORMS, MODELS, SHADING, WEIGHTS } from './look.js';
import T from './strings.js';

const $ = (id) => document.getElementById(id), query = new URLSearchParams(location.search), lips = new URL('../lips/', import.meta.url).href;
for (const el of document.querySelectorAll('[data-t]')) el.textContent = T[el.dataset.t];
document.title = T.title;
const fa = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]).replace('.', '٫');
const video = $('camera');
let worker, under = 0, room = 1, fresh = false, running = false, told = 0, missing = 0, asked = null, since = 0;
const ASK_MS = 12000; // the lens works without the turn of the head too: do not go on asking

/** The lens has usually stored these files already. */
async function file(path) {
  const url = new URL(path, lips).href, r = await caches.match(url).catch(() => null) || await fetch(url);
  if (!r.ok) throw new Error(`${path} ${r.status}`);
  return r.blob();
}

let direct = 'VideoFrame' in window; // see grab() in ../lips/app.js
async function grab() {
  if (direct) {
    const f = new VideoFrame(video, { timestamp: Math.round(performance.now() * 1000) });
    if (f.displayWidth === video.videoWidth && f.displayHeight === video.videoHeight && !f.rotation && !f.flip) return f;
    f.close();
    direct = false;
  }
  return createImageBitmap(video);
}
async function work() {
  if (!video.videoWidth) return;
  under++; fresh = false;
  try {
    const frame = await grab();
    worker.postMessage({ type: 'frame', frame, width: video.videoWidth, height: video.videoHeight, now: performance.now(), camera: 30 }, [frame]);
  } catch { under = Math.max(0, under - 1); }
}
function loop() {
  if (!running) return;
  video.requestVideoFrameCallback(loop);
  fresh = true;
  if (under < room) work();
}

function fail(text) { running = false; $('live').hidden = true; $('hint').hidden = true; $('intro').hidden = false; $('problem').textContent = text; $('problem').hidden = false; }

// The form of the new nose: ready-made ones, and one slider at a time, so that the face stays in sight
const [{ sliders, presets }, { models }] = await Promise.all([FORMS, MODELS].map(async (f) => (await fetch(f)).json())), slider = $('wish');
let nose = presets.natural.model, wish = {}, light = 0, chosen = Object.keys(sliders)[0];
const all = { ...sliders, shading: SHADING }, value = (k) => (k === 'shading' ? light : wish[k]) || 0;
function button(box, text, tap) { const b = document.createElement('button'); b.textContent = text; b.addEventListener('click', tap); box.append(b); return b; }
const same = (a, b) => Object.keys(sliders).every((k) => (a[k] || 0) === (b[k] || 0));
/** The side view of a nose as a small drawing: root above, tip to the right. */
function outline(side) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), line = document.createElementNS(svg.namespaceURI, 'polyline');
  svg.setAttribute('viewBox', '-0.15 -0.1 0.8 1.25'); svg.setAttribute('aria-hidden', 'true');
  line.setAttribute('points', side.map(([along, out]) => `${out},${along}`).join(' '));
  svg.append(line);
  return svg;
}
const ready = Object.entries(presets).map(([k, p]) => {
  const b = button($('presets'), T.presets[k], () => { nose = p.model; wish = { ...p.wish }; send(); });
  b.prepend(outline(models[p.model].side));
  return [p, b];
});
const names = Object.keys(all).map((k) => [k, button($('sliders'), T.sliders[k], () => { chosen = k; show(); })]);
function show() {
  const s = all[chosen], v = value(chosen);
  Object.assign(slider, { min: s.min, max: s.max, step: s.step }); slider.value = v;
  $('name').textContent = T.sliders[chosen];
  $('value').textContent = v ? `${T.units[s.unit](fa(Math.abs(v)))} ${T.ways[chosen][v > 0 ? 1 : 0]}` : T.rest;
  slider.setAttribute('aria-valuetext', $('value').textContent);
  for (const [p, b] of ready) b.setAttribute('aria-pressed', nose === p.model && same(p.wish || {}, wish));
  for (const [k, b] of names) { b.setAttribute('aria-pressed', k === chosen); b.classList.toggle('moved', !!value(k)); }
  $('tune').classList.toggle('moved', Object.keys(all).some(value));
}
const state = () => ({ type: 'set', nose, wish, shade: 1 + light / 100 });
function send() { show(); worker?.postMessage(state()); }
slider.addEventListener('input', () => { if (chosen === 'shading') light = Number(slider.value); else wish = { ...wish, [chosen]: Number(slider.value) }; send(); });
/** Either the ready-made noses or the sliders, never both: the panel has to leave the face in sight. */
function tuning(on) {
  $('tuning').hidden = !on; $('presets').hidden = on;
  $('tune').textContent = T.tune[on ? 1 : 0]; $('tune').setAttribute('aria-expanded', on);
}
$('tune').addEventListener('click', () => tuning($('tuning').hidden));
tuning(false);
show();
const compare = (on) => worker?.postMessage({ type: 'set', compare: on });
$('before').addEventListener('pointerdown', (e) => { $('before').setPointerCapture(e.pointerId); compare(true); });
for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) $('before').addEventListener(end, () => compare(false));
$('before').addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') compare(true); });
$('before').addEventListener('keyup', () => compare(false));
$('before').addEventListener('contextmenu', (e) => e.preventDefault());
if (Object.keys(WEIGHTS).length > 1) for (const size of Object.keys(WEIGHTS)) {
  const b = document.createElement('button');
  b.textContent = T.nets[size]; b.dataset.size = size;
  b.addEventListener('click', () => { for (const x of $('nets').children) x.disabled = true; worker.postMessage({ type: 'size', size }); });
  $('nets').append(b);
}
const pressed = (size) => { for (const b of $('nets').children) { b.disabled = false; b.setAttribute('aria-pressed', b.dataset.size === size); } };

function done(data) {
  room = data.room; under = Math.max(0, under - 1);
  if (fresh && running && under < room) work();
  window.lensStats = data;
  missing = data.face ? 0 : missing + 1;
  if (data.lacking !== asked) { asked = data.lacking; since = performance.now(); }
  const text = missing >= 10 ? T.noFace : missing === 0 && asked && performance.now() - since < ASK_MS ? T.lacking[asked] : '';
  if (text) $('hint').textContent = text;
  $('hint').hidden = !text;
  if (performance.now() - told > 700) { told = performance.now(); $('stats').textContent = T.stats(fa(Math.round(data.fps)), fa(Math.round(data.lag))); }
}

$('start').addEventListener('click', async () => {
  const b = $('start'), view = $('view');
  b.disabled = true; b.textContent = T.loading; $('problem').hidden = true;
  try {
    if (!('transferControlToOffscreen' in view) || !('requestVideoFrameCallback' in video) || !new OffscreenCanvas(1, 1).getContext('webgl2')) { fail(T.unable); return; }
    video.srcObject = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } } });
    await video.play();
    navigator.wakeLock?.request('screen').catch(() => {});
    const [wasm, model] = await Promise.all([file('vendor/vision_wasm_module_internal.wasm'), file('../assets/face_landmarker.task')]);
    let plan;
    try { plan = query.get('plan') || localStorage.getItem('nice-lips-plan-1') || undefined; } catch { /* private mode */ }
    worker = new Worker(new URL('worker.js', import.meta.url), { type: 'module' });
    const off = view.transferControlToOffscreen(), size = query.get('size') in WEIGHTS ? query.get('size') : FIRST;
    await new Promise((ok, bad) => {
      worker.onerror = (e) => bad(new Error(e.message || 'worker'));
      worker.onmessage = ({ data }) => (data.type === 'ready' ? ok() : data.type === 'error' && bad(new Error(data.message)));
      worker.postMessage(state());
      worker.postMessage({ type: 'init', canvas: off, base: lips, parts: { wasm: new Blob([wasm], { type: 'application/wasm' }), model, plan }, size, origin: performance.timeOrigin }, [off]);
    });
    pressed(size);
    worker.onerror = (e) => fail(`${T.failed} ${e.message}`);
    worker.onmessage = ({ data }) => {
      if (data.type === 'done') done(data);
      if (data.type === 'size') pressed(data.size);
      if (data.type === 'error') { console.error(data.message); under = 0; if (data.fatal) fail(`${T.failed} ${data.message}`); }
    };
    $('intro').hidden = true; $('live').hidden = false;
    running = true;
    loop();
  } catch (e) {
    console.error(e);
    fail(e?.name === 'NotAllowedError' ? T.camera : `${T.failed} ${e?.message || e}`);
    b.textContent = T.start;
    if (!worker) b.disabled = false;
  }
});
document.addEventListener('visibilitychange', () => { worker?.postMessage({ type: 'hidden' }); });
window.lensSet = (s) => worker.postMessage({ type: 'set', ...s }); // for tools/lab/lip_lens/run_page.mjs

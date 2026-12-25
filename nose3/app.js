// Page of the speed test: camera, progress, table. The work happens in worker.js.
import T from './strings.js';

const $ = (id) => document.getElementById(id), query = new URLSearchParams(location.search), lips = new URL('../lips/', import.meta.url).href;
for (const el of document.querySelectorAll('[data-t]')) el.textContent = T[el.dataset.t];
document.title = T.title;
const fa = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const video = $('camera');
const settings = { volume: 0.6, volumeLow: 0.6, camera: true, mirror: true }; // as the lens starts
let worker, under = 0, room = 1, fresh = false, running = false, result = null;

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

function show(r) {
  running = false;
  video.srcObject.getTracks().forEach((t) => t.stop());
  $('live').hidden = true; $('view').hidden = true; $('result').hidden = false;
  const fill = (id, head, rows) => $(id).replaceChildren(...[head, ...rows].map((cells, i) => { const tr = document.createElement('tr'); for (const c of cells) { const e = document.createElement(i ? 'td' : 'th'); e.textContent = c; tr.append(e); } return tr; }));
  fill('table', T.ways, r.table.map((w) => [T.way[w.way] + (w.numbers ? ` ${w.numbers}` : ''), ...[0, 1, 2, 3].map((i) => w.ms[i]?.toFixed(1) ?? (w.missing ? T.missing : w.error ? T.broken : ''))]));
  const line = (name, s) => [name, s.fps.toFixed(1), s.lag.toFixed(0), s.gap.toFixed(0)], long = T.model(r.long.name, fa(r.long.spread));
  fill('live-table', T.head, [...r.live.map((s) => line(s.name ? T.model(s.name, fa(s.spread)) : T.bare, s)), line(`${T.first}: ${long}`, r.long.start), line(`${T.late}: ${long}`, r.long.late)]);
  const errors = r.table.filter((w) => w.error).map((w) => `${w.way}: ${w.error}`).join(' | ');
  $('phone').textContent = `${r.way} ${r.plan} ${errors} ${video.videoWidth}x${video.videoHeight}  ${navigator.userAgent}`;
  $('copy').onclick = async () => { await navigator.clipboard.writeText(JSON.stringify({ ...r, phone: $('phone').textContent })); $('copy').textContent = T.copied; };
}

function fail(text) { running = false; $('live').hidden = true; $('intro').hidden = false; $('problem').textContent = text; $('problem').hidden = false; }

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
    const off = view.transferControlToOffscreen();
    await new Promise((ok, bad) => {
      worker.onerror = (e) => bad(new Error(e.message || 'worker'));
      worker.onmessage = ({ data }) => (data.type === 'ready' ? ok() : data.type === 'error' && bad(new Error(data.message)));
      worker.postMessage({ type: 'init', canvas: off, base: lips, parts: { wasm: new Blob([wasm], { type: 'application/wasm' }), model, plan }, settings, origin: performance.timeOrigin }, [off]);
    });
    worker.onerror = (e) => fail(`${T.failed} ${e.message}`);
    worker.onmessage = ({ data }) => {
      if (data.type === 'done') {
        room = data.room; under = Math.max(0, under - 1);
        if (fresh && running && under < room) work();
        window.lensStats = { face: data.face };
        $('note').textContent = data.face ? T.inset : T.noFace;
      }
      if (data.type === 'step') $('step').textContent = T.step(fa(data.at), fa(data.of));
      if (data.type === 'result') { result = data.result; window.speedResult = result; show(result); }
      if (data.type === 'check') window.speedCheck = data;
      if (data.type === 'error') { console.error(data.message); under = 0; if (data.fatal) fail(`${T.failed} ${data.message}`); }
    };
    $('intro').hidden = true; $('live').hidden = false;
    running = true;
    loop();
    if (!query.has('check')) worker.postMessage({ type: 'run', quick: query.has('quick'), ways: query.has('ways') });
  } catch (e) {
    console.error(e);
    fail(e?.name === 'NotAllowedError' ? T.camera : `${T.failed} ${e?.message || e}`);
    b.textContent = T.start;
    if (!worker) b.disabled = false;
  }
});
document.addEventListener('visibilitychange', () => { worker?.postMessage({ type: 'hidden' }); });
window.lensSet = () => {}; // for tools/lab/lip_lens/run_page.mjs
window.speedAsk = (size) => worker.postMessage({ type: 'check', size });

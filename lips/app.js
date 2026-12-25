// The page: camera, controls, pictures and videos. The picture work happens in worker.js / runner.js.
import T from './strings.js';
import { STICKS, CONTOUR, GLOSS } from './looks.js';

const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const base = new URL('./', import.meta.url).href;
const fa = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);

for (const el of document.querySelectorAll('[data-t]')) el.textContent = T[el.dataset.t];
for (const el of document.querySelectorAll('[data-label]')) el.setAttribute('aria-label', T[el.dataset.label]);

const settings = { volume: 0.6, volumeLow: 0.6, shape: 'natural', chin: 0, chinShape: 'natural', cheek: 0, cheekShape: 'natural', jaw: 0, jawShape: 'natural', slim: 0, buccal: 0, temple: 0, brow: 0, browShape: 'natural', lid: 0, lidShape: 'natural', hollow: 0, fold: 0, compare: false, mirror: true, camera: true, stamp: false, debug: +query.get('debug') || 0 };
const video = $('camera'), view = $('view');
let lens, stream, under = 0, room = 1, fresh = false, // frames being worked on, and how many may be at once
  arrivals = [],  running = false, wake = null, hintSince = 0, hintText = '', advice = '', adviceEnds = 0;

// ---------------------------------------------------------------- the lens, in a worker or on the page

/** Worker with an OffscreenCanvas when the browser can; same code on the page otherwise. */
async function startLens(parts) {
  const shots = new Map();
  let next = 0;
  const canWork = 'transferControlToOffscreen' in view && new OffscreenCanvas(1, 1).getContext('webgl2') && query.get('worker') !== '0';
  if (canWork) {
    const worker = new Worker(new URL('worker.js', base), { type: 'module' });
    const off = view.transferControlToOffscreen();
    await new Promise((ok, bad) => {
      worker.onerror = (e) => bad(new Error(e.message || 'worker'));
      worker.onmessage = ({ data }) => (data.type === 'ready' ? ok() : data.type === 'error' && bad(new Error(data.message)));
      worker.postMessage({ type: 'init', canvas: off, base, parts }, [off]);
    });
    worker.onmessage = ({ data }) => {
      if (data.type === 'done') { room = data.room; nextFrame(); report(data.stats); }
      if (data.type === 'shot') { shots.get(data.id)?.(data); shots.delete(data.id); }
      if (data.type === 'error') { under = 0; console.error(data.message); }
    };
    return {
      kind: 'worker', set: (s) => worker.postMessage({ type: 'set', settings: s }), stamp: (bitmap) => worker.postMessage({ type: 'stamp', bitmap }, [bitmap]),
      frame: (frame, width, height, now) => worker.postMessage({ type: 'frame', frame, width, height, now, camera: cameraFps() }, [frame]),
      shot: () => new Promise((ok) => { shots.set(++next, ok); worker.postMessage({ type: 'shot', id: next }); }),
    };
  }
  const { Runner } = await import('./runner.js');
  const runner = await Runner.create(view, base, parts), e = runner.engine;
  const blob = () => new Promise((ok) => view.toBlob(ok, 'image/jpeg', 0.93));
  let wanted = null;
  return {
    kind: 'page', set: (s) => e.set(s), stamp: (b) => e.setStamp(b),
    async frame(frame, width, height, now) {
      try {
        const marks = runner.process(frame, width, height, now);
        if (wanted) {
          const done = wanted;
          wanted = null;
          e.set({ stamp: true, compare: false }); e.draw(frame, width, height, marks, now + 0.01);
          const after = await blob();
          e.set({ stamp: false }); e.draw(frame, width, height, marks, now + 0.013);
          const clean = await blob();
          e.set({ compare: true }); e.draw(frame, width, height, marks, now + 0.02);
          const before = await blob();
          e.set(settings);
          done({ before, after, clean, mouth: marks && e.mouth() });
        }
        report(runner.stats());
      } catch (x) { console.error(x); }
      frame.close?.();
      nextFrame();
    },
    shot: () => new Promise((ok) => { wanted = ok; }),
  };
}

async function stampBitmap() {
  await Promise.all(['300 40px Vazirmatn', '500 26px Vazirmatn'].map((f) => document.fonts.load(f, 'Nice شبیه‌سازی')));
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = 360; c.height = 72;
  g.shadowColor = '#000a'; g.shadowBlur = 8; g.fillStyle = '#fff'; g.textBaseline = 'middle';
  g.font = '300 46px Vazirmatn'; g.textAlign = 'left'; g.fillText('Nice', 12, 38);
  g.font = '500 28px Vazirmatn'; g.direction = 'rtl'; g.textAlign = 'right'; g.fillText(T.stamp, 262, 40);
  return createImageBitmap(c);
}

// ---------------------------------------------------------------- download

/** The tracker (13 MB, about 4 MB on the wire) and the face model, with progress. */
async function download(tell) {
  const files = ['vendor/vision_wasm_module_internal.wasm', '../assets/face_landmarker.task'], sizes = [13793942, 3758596], got = [0, 0];
  const [wasm, model] = await Promise.all(files.map(async (f, i) => {
    const r = await fetch(new URL(f, base)), parts = [];
    if (!r.ok) throw new Error(`${f} ${r.status}`);
    for (const reader = r.body.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got[i] += value.length;
      tell(Math.min(99, Math.round(100 * (got[0] + got[1]) / (sizes[0] + sizes[1]))));
    }
    return new Blob(parts, { type: i ? 'application/octet-stream' : 'application/wasm' });
  }));
  return { wasm, model };
}

/** What was fastest on this phone last time: the kind of processor and the number of trackers, "CPU2". */
const remembered = () => { try { return localStorage.getItem('nice-lips-plan-1'); } catch { return null; } };
const remember = (d) => { try { localStorage.setItem('nice-lips-plan-1', d); } catch { /* private mode */ } };

// ---------------------------------------------------------------- camera

async function openCamera() {
  const [w, h] = (query.get('camera') || '1280x720').split('x').map(Number);
  stream = await navigator.mediaDevices.getUserMedia({ audio: false,
    video: { facingMode: 'user', width: { ideal: w }, height: { ideal: h }, frameRate: { ideal: 30, max: 30 } } });
  video.srcObject = stream;
  stream.getVideoTracks()[0].addEventListener('ended', () => { running = false; });
  await video.play();
}

/** A VideoFrame costs no copy, but some phones hand it over unrotated; then a bitmap of the upright picture is used. */
let direct = 'VideoFrame' in window;
async function grab() {
  if (direct) {
    const f = new VideoFrame(video, { timestamp: Math.round(performance.now() * 1000) });
    if (f.displayWidth === video.videoWidth && f.displayHeight === video.videoHeight && !f.rotation && !f.flip) return f;
    f.close();
    direct = false;
  }
  return createImageBitmap(video);
}

const onFrame = (fn) => ('requestVideoFrameCallback' in video ? video.requestVideoFrameCallback(fn) : requestAnimationFrame(fn));
const cameraFps = () => (arrivals.length > 10 ? Math.min(30, 1000 * (arrivals.length - 1) / (arrivals.at(-1) - arrivals[0])) : 30);
function loop(at) {
  if (!running) return;
  onFrame(loop);
  if (at) { arrivals.push(at); if (arrivals.length > 45) arrivals.shift(); }
  fresh = true;
  if (under < room) work();
}
/** A picture that arrived during the work is taken at once instead of waiting for the camera's next one. */
function nextFrame() { under = Math.max(0, under - 1); if (fresh && running && under < room) work(); }
async function work() {
  if (!video.videoWidth) return;
  under++;
  fresh = false;
  try { lens.frame(await grab(), video.videoWidth, video.videoHeight, performance.now()); } catch (e) { under = Math.max(0, under - 1); }
}

async function resume() {
  if (!lens || running || !$('result').hidden) return;
  if (!stream?.active) await openCamera();
  await video.play();
  arrivals.length = 0;
  running = true;
  loop();
  wake = await navigator.wakeLock?.request('screen').catch(() => null);
}
function pause() { running = false; video.pause(); wake?.release(); wake = null; }

// ---------------------------------------------------------------- hints and measurements

function report(s) {
  const now = performance.now(), luma = s.skin[0] * 0.299 + s.skin[1] * 0.587 + s.skin[2] * 0.114;
  const text = !s.face ? T.noFace : Math.abs(s.yaw) > 52 && Math.max(settings.chin, settings.cheek, settings.jaw, settings.slim, settings.buccal, settings.temple, settings.brow) < 0.04 ? T.turned : luma < 0.17 ? T.dark : now < adviceEnds ? advice : '';
  if (text !== hintText) { hintText = text; hintSince = now; }
  if (now - hintSince > 500) { $('hint').hidden = !text; if (text) $('hint').textContent = text; }
  window.lensStats = s;
  if (!video.hidden) { video.hidden = true; document.body.classList.add('on'); }
  if (s.settled && !query.has('plan') && remembered() !== s.plan) remember(s.plan);
  if (query.has('stats')) {
    $('stats').hidden = false;
    $('stats').textContent = `${s.fps.toFixed(0)} fps of ${cameraFps().toFixed(0)}  ${s.size}  ${lens.kind}\ntrack ${s.track.toFixed(1)} ms ${s.delegate} x${s.lanes}${s.late ? ` late ${s.late}` : ''}${s.settled ? '' : ' ...'}  draw ${s.draw.toFixed(1)} ms${s.gap ? `  gap ${s.gap.toFixed(0)}  lag ${s.lag.toFixed(0)}` : ''}\nyaw ${s.yaw.toFixed(0)}  light ${s.light.join(' ')}\nlip ${s.lip.join(' / ')} chin ${s.chin} mm  ${Object.entries(s.tried).map(([k, v]) => `${k} ${v < 1e4 ? v.toFixed(0) : 'x'}`).join('  ')}`;
  }
}

// ---------------------------------------------------------------- controls

const push = (s) => { Object.assign(settings, s); lens?.set(s); };
// One slider for both lips; the small button gives each lip its own.
let apart = false;
function level(input, output, v) {
  input.value = v;
  input.style.setProperty('--at', `${v}%`);
  output.textContent = v < 4 ? T.none : v < 38 ? T.low : v < 72 ? T.medium : T.high;
  output.classList.toggle('long', v < 4);
  input.setAttribute('aria-valuetext', output.textContent);
}
function volume(up, low) {
  level($('volume'), $('level'), up);
  level($('volumeLow'), $('levelLow'), low);
  push({ volume: up / 100, volumeLow: low / 100 });
}
function split(on) {
  apart = on;
  $('split').setAttribute('aria-pressed', on);
  $('lower').hidden = !on;
  $('lips').classList.toggle('apart', on);
  $('name').textContent = on ? T.upperLip : T.volume;
  if (on) return;
  const both = Math.round((+$('volume').value + +$('volumeLow').value) / 2);
  volume(both, both);
}
$('volume').addEventListener('input', (e) => volume(+e.target.value, apart ? +$('volumeLow').value : +e.target.value));
$('volumeLow').addEventListener('input', (e) => volume(+$('volume').value, +e.target.value));
$('split').addEventListener('click', () => split(!apart));
volume(60, 60);

/** A row of choices, one of them on; arrow keys go from one to the next. */
function choices(selector, chosen, state = 'aria-checked') {
  const all = [...document.querySelectorAll(selector)];
  const pick = (b) => { for (const o of all) { o.setAttribute(state, o === b); o.tabIndex = o === b ? 0 : -1; } chosen(b); };
  all.forEach((b, i) => {
    b.addEventListener('click', () => pick(b));
    b.addEventListener('keydown', (e) => { // right to left: the next one is on the left
      const d = { ArrowLeft: 1, ArrowDown: 1, ArrowRight: -1, ArrowUp: -1 }[e.key];
      if (d) { e.preventDefault(); const n = all[(i + d + all.length) % all.length]; n.focus(); pick(n); }
    });
  });
  pick(all[0]);
}
choices('[data-shape]', (b) => push({ shape: b.dataset.shape }));

const ADVICE_MS = 5000;
const advise = (text) => { advice = text; adviceEnds = performance.now() + ADVICE_MS; };
const parts = { // the page starts with the person's own brows, lids, cheeks, chin and jaw; opening their controls shows what they are for
  brow: (v) => { level($('volumeBrow'), $('levelBrow'), v); push({ brow: v / 100 }); },
  lid: (v) => { level($('volumeLid'), $('levelLid'), v); push({ lid: v / 100 }); },
  cheek: (v) => { level($('volumeCheek'), $('levelCheek'), v); push({ cheek: v / 100 }); },
  chin: (v) => { level($('volumeChin'), $('levelChin'), v); push({ chin: v / 100 }); },
  jaw: (v) => { level($('volumeJaw'), $('levelJaw'), v); push({ jaw: v / 100 }); },
  slim: (v) => { level($('volumeSlim'), $('levelSlim'), v); push({ slim: v / 100 }); }, // in the panel of the jaw, starts at nothing
  buccal: (v) => { level($('volumeBuccal'), $('levelBuccal'), v); push({ buccal: v / 100 }); }, // in the panel of the cheeks, starts at nothing
  temple: (v) => { level($('volumeTemple'), $('levelTemple'), v); push({ temple: v / 100 }); }, // in the panel of the brows, starts at nothing
  fold: (v) => { level($('volumeFold'), $('levelFold'), v); push({ fold: v / 100 }); }, // in the panel of the chin, starts at nothing
  hollow: (v) => { level($('volumeHollow'), $('levelHollow'), v); push({ hollow: v / 100 }); }, // in the panel of the lids, starts at nothing
}, opened = new Set();
$('volumeBrow').addEventListener('input', (e) => parts.brow(+e.target.value));
$('volumeTemple').addEventListener('input', (e) => parts.temple(+e.target.value));
$('volumeTemple').addEventListener('change', (e) => { if (+e.target.value > 0 && !opened.has(parts.temple)) { opened.add(parts.temple); advise(T.turnToSee); } });
$('volumeLid').addEventListener('input', (e) => parts.lid(+e.target.value));
$('volumeHollow').addEventListener('input', (e) => parts.hollow(+e.target.value));
/** Says why slider `id` has nothing to take away. After a tap the lens has not looked at the skin yet, so not at once. */
const LOOK_MS = 1000;
const explain = (id, why) => $(id).addEventListener('change', () => setTimeout(() => { const text = T[why(window.lensStats || {})]; if (+$(id).value > 0 && text) advise(text); }, LOOK_MS));
explain('volumeHollow', (stats) => stats.noHollow);
$('volumeFold').addEventListener('input', (e) => parts.fold(+e.target.value));
explain('volumeFold', (stats) => (stats.noFold ? 'noFold' : ''));
$('volumeCheek').addEventListener('input', (e) => parts.cheek(+e.target.value));
$('volumeBuccal').addEventListener('input', (e) => parts.buccal(+e.target.value));
$('volumeChin').addEventListener('input', (e) => parts.chin(+e.target.value));
$('volumeJaw').addEventListener('input', (e) => parts.jaw(+e.target.value));
$('volumeSlim').addEventListener('input', (e) => parts.slim(+e.target.value));
choices('[data-brow]', (b) => push({ browShape: b.dataset.brow }));
choices('[data-lid]', (b) => push({ lidShape: b.dataset.lid }));
choices('[data-cheek]', (b) => push({ cheekShape: b.dataset.cheek }));
choices('[data-chin]', (b) => push({ chinShape: b.dataset.chin }));
choices('[data-jaw]', (b) => push({ jawShape: b.dataset.jaw }));
choices('[data-area]', (b) => {
  for (const o of document.querySelectorAll('.area')) o.hidden = o.id !== b.dataset.area;
  const part = parts[b.dataset.area];
  if (!part || opened.has(part)) return;
  opened.add(part);
  if (part !== parts.brow && part !== parts.lid) advise(T.turnToSee); // all others show best from the side
  part(60);
}, 'aria-selected');
for (const part of Object.values(parts)) part(0);

/** Without the controls the picture has the whole screen; a touch on the picture does the same as the handle. */
function fold() {
  const away = document.body.classList.toggle('clean');
  $('fold').setAttribute('aria-expanded', !away);
}
$('fold').addEventListener('click', fold);
$('stage').addEventListener('click', () => { if (running) fold(); });

let stick = null, gloss = false;
const paint = () => push({ stick: stick && { ...stick, contour: CONTOUR, gloss: gloss ? GLOSS : 0 } });
for (const b of document.querySelectorAll('[data-stick]')) {
  const c = STICKS[b.dataset.stick]?.color;
  if (c) b.style.setProperty('--dab', `rgb(${c.map((v) => Math.round(v * 255)).join(' ')})`);
}
choices('[data-stick]', (b) => { stick = STICKS[b.dataset.stick]; $('gloss').disabled = !stick; paint(); });
$('gloss').addEventListener('click', () => { gloss = !gloss; $('gloss').setAttribute('aria-pressed', gloss); paint(); });

$('away').addEventListener('click', () => {
  const on = !settings.camera;
  $('away').setAttribute('aria-pressed', on);
  push({ camera: on });
  advise(on ? T.awayOn : T.awayOff);
});

const compare = (on) => { $('compare').classList.toggle('held', on); push({ compare: on }); };
$('compare').addEventListener('pointerdown', (e) => { e.target.setPointerCapture?.(e.pointerId); compare(true); });
for (const n of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) $('compare').addEventListener(n, () => compare(false));
$('compare').addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') compare(true); });
$('compare').addEventListener('keyup', () => compare(false));
document.addEventListener('contextmenu', (e) => { if (e.target.closest('#panel')) e.preventDefault(); });

// ---------------------------------------------------------------- pictures and videos

let made = null, pair = null, urls = [];
const url = (b) => { const u = URL.createObjectURL(b); urls.push(u); return u; };

async function beforeAfter({ before, clean, mouth }) {
  const [a, b] = await Promise.all([before, clean].map((x) => createImageBitmap(x)));
  // Close-up from nose to chin (to the neck when the chin or the jaw is changed, from the eyes down with the cheeks): the change is easy to see and the
  // person is hard to recognise. Brows, temples, lids and the skin under the eyes need the forehead too.
  const jaw = Math.max(settings.jaw, settings.slim) >= 0.04, whole = jaw || settings.chin >= 0.04, cheeks = Math.max(settings.cheek, settings.buccal, settings.fold) >= 0.04, brows = mouth && Math.max(settings.brow, settings.temple, settings.lid, settings.hollow) >= 0.04;
  let w = Math.min(a.width, mouth ? mouth.width * (cheeks || jaw || brows ? 3.7 : whole ? 3.1 : 2.3) : a.width), h = Math.min(a.height, w * (cheeks && whole ? 0.95 : 0.72));
  let middle = !mouth ? a.height / 2 : cheeks ? (whole ? (mouth.cheek + mouth.chin) / 2 : mouth.cheek + h * 0.12) : whole ? (mouth.y + mouth.chin) / 2 : mouth.y;
  if (brows) {
    const top = mouth.brow - 0.6 * mouth.width, low = whole ? mouth.chin + 0.5 * mouth.width : mouth.y + 0.5 * mouth.width;
    h = Math.min(a.height, low - top); w = Math.min(a.width, Math.max(w, h * 0.9)); middle = (top + low) / 2;
  }
  const x = Math.min(Math.max((mouth ? mouth.x : a.width / 2) - w / 2, 0), a.width - w), y = Math.min(Math.max(middle - h * 0.5, 0), a.height - h);
  const W = 1080, H = Math.round(W * h / w), gap = 10, c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = W; c.height = H * 2 + gap;
  g.fillStyle = '#0e0f12'; g.fillRect(0, 0, W, c.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(a, x, y, w, h, 0, 0, W, H); g.drawImage(b, x, y, w, h, 0, H + gap, W, H);
  g.fillStyle = '#fff'; g.shadowColor = '#000c'; g.shadowBlur = 14; g.direction = 'rtl'; g.textAlign = 'right'; g.font = '700 48px Vazirmatn';
  g.fillText(T.before, W - 36, 74); g.fillText(T.after, W - 36, H + gap + 74);
  g.drawImage(await stampBitmap(), 20, c.height - 88);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
}

function show(blob, isVideo) {
  made = { blob, isVideo };
  $('still').hidden = isVideo; $('clip').hidden = !isVideo; $('pair').hidden = isVideo;
  (isVideo ? $('clip') : $('still')).src = url(blob);
  $('share').hidden = !navigator.canShare?.({ files: [file()] });
  $('result').hidden = false; $('panel').hidden = true;
  pause();
}
function file() {
  const type = made.blob.type.split(';')[0], ext = made.isVideo ? (type.includes('mp4') ? 'mp4' : 'webm') : 'jpg';
  return new File([made.blob], `nice-lips-${Date.now()}.${ext}`, { type });
}

$('photo').addEventListener('click', async () => {
  if (!running || $('photo').disabled) return;
  $('photo').disabled = true;
  pair = await lens.shot();
  $('together').checked = false;
  show(pair.after, false);
  $('photo').disabled = false;
});
$('together').addEventListener('change', async (e) => {
  const on = e.target.checked;
  if (on && !pair.both) pair.both = await beforeAfter(pair);
  made.blob = on ? pair.both : pair.after;
  $('still').src = url(made.blob);
});
$('share').addEventListener('click', () => navigator.share({ files: [file()] }).catch(() => {}));
$('save').addEventListener('click', () => {
  const f = file(), a = document.createElement('a');
  a.href = url(f); a.download = f.name; a.click();
});
$('back').addEventListener('click', async () => {
  $('result').hidden = true; $('panel').hidden = false;
  $('clip').removeAttribute('src'); $('still').removeAttribute('src');
  urls.forEach(URL.revokeObjectURL); urls = []; made = pair = null;
  await resume();
});

let recorder = null, ticking = 0;
const LONGEST = 15;
if (!('MediaRecorder' in window) || !view.captureStream) $('video').style.visibility = 'hidden';
$('video').addEventListener('click', () => {
  if (recorder) { recorder.stop(); return; }
  if (!running) return;
  const type = ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  const parts = [], out = view.captureStream(30), started = performance.now();
  recorder = new MediaRecorder(out, { mimeType: type, videoBitsPerSecond: 6e6 });
  push({ stamp: true });
  recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  recorder.onstop = () => {
    clearInterval(ticking);
    out.getTracks().forEach((t) => t.stop());
    push({ stamp: false });
    $('video').classList.remove('live'); $('video').setAttribute('aria-label', T.video); $('clock').textContent = '';
    recorder = null;
    if (parts.length) show(new Blob(parts, { type }), true);
  };
  recorder.start(500);
  $('video').classList.add('live'); $('video').setAttribute('aria-label', T.stop);
  const tick = () => { const s = Math.floor((performance.now() - started) / 1000); $('clock').textContent = fa(s); if (s >= LONGEST) recorder?.stop(); };
  tick();
  ticking = setInterval(tick, 250);
});

// ---------------------------------------------------------------- start

const problem = (e) => (e?.name === 'NotAllowedError' ? T.denied : ['NotFoundError', 'OverconstrainedError'].includes(e?.name) ? T.noCamera : /webgl2/.test(e?.message) ? T.unsupported : T.failed);
$('start').addEventListener('click', async () => {
  const b = $('start');
  b.disabled = true; b.textContent = T.loading; $('problem').hidden = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('webgl2');
    const t0 = performance.now(), took = {}, mark = (k) => { took[k] = Math.round(performance.now() - t0); };
    window.lensTook = took;
    await openCamera(); // ask first: the download starts only for people who want the lens
    if (!lens) {
      mark('camera');
      const parts = await download((p) => { b.textContent = `${T.loading} ${fa(p)}٪`; });
      mark('download');
      b.textContent = T.warming;
      parts.plan = query.get('plan')?.toUpperCase() || remembered() || undefined; // ?plan=CPU2, for tests
      parts.delegate = parts.plan?.slice(0, 3);
      parts.single = query.has('single');
      lens = await startLens(parts);
      mark('lens');
      lens.set(settings); stampBitmap().then((s) => lens.stamp(s));
    }
    $('intro').hidden = true; $('panel').hidden = false;
    video.hidden = false; // the bare camera until the first finished picture
    $('hint').textContent = T.warming; $('hint').hidden = false;
    await resume();
  } catch (e) {
    console.error(e);
    stream?.getTracks().forEach((t) => t.stop());
    $('problem').textContent = problem(e); $('problem').hidden = false;
    b.textContent = T.retry;
    if (e?.name !== 'NotAllowedError' && !lens) b.onclick = () => location.reload(); // a transferred canvas cannot be reused
  }
  b.disabled = false;
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { recorder?.stop(); pause(); } else resume(); });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
window.lensSet = push; // for tests

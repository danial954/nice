// Nice PWA (test build): photo -> library nose preview -> optional AI photo.
import { fitFront, fitProfile, warp } from './lib.js';
import { startLive, stopLive, capture } from './live.js';

const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const API = 'https://api.gapgpt.ir/v1/images/edits';
const MODEL = 'gapgpt/qwen-image-2.1';
const $ = (id) => document.getElementById(id);
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const ctx2d = (c) => c.getContext('2d', { willReadFrequently: true });

const state = { view: 'front', gender: 'man', form: 'natural', photo: null, analysis: null, edit: null, ai: {}, showPreview: false, holding: false, busy: false };
let vision, landmarker, segmenter;
const noses = {};

const status = (text, warn = false) => { $('status').textContent = text; $('status').className = warn ? 'warn' : ''; };
const key = () => `${state.view}:${state.gender}_${state.form}`;

async function models() {
  if (landmarker) return;
  status('در حال بارگذاری مدل‌های تشخیص چهره (بار اول کمی طول می‌کشد)…');
  vision = await import(`${CDN}/vision_bundle.mjs`);
  const files = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
  landmarker = await vision.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: 'assets/face_landmarker.task' }, runningMode: 'IMAGE', numFaces: 1 });
  segmenter = await vision.ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: 'assets/selfie_segmenter.tflite' }, runningMode: 'IMAGE', outputConfidenceMasks: true });
}

const loadImage = (url) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = url; });

async function nose(id) {
  if (!noses[id]) {
    const meta = await (await fetch(`assets/noselib/${id}.json`)).json();
    noses[id] = { ...meta, nostrilMap: await loadImage(`assets/noselib/${id}_nostrils.png`), frontMap: await loadImage(`assets/noselib/${id}_front.png`), sideMap: await loadImage(`assets/noselib/${id}_side.png`) };
  }
  return noses[id];
}

function personMask(photo) {
  const result = segmenter.segment(photo);
  const m = result.confidenceMasks[0];
  const out = { w: m.width, h: m.height, data: Float32Array.from(m.getAsFloat32Array()) };
  result.close();
  return out;
}

/** The face outline (front-most person pixel per row) for a face looking towards `facing`. */
function outline(mask, W, H, facing) {
  // the middle of the head: the person's mean column in the rows just below the crown
  let first = -1, sum = 0, count = 0;
  for (let my = 0; my < mask.h; my++) {
    for (let mx = 0; mx < mask.w; mx++) if (mask.data[my * mask.w + mx] > 0.5) { if (first < 0) first = my; sum += mx; count++; }
    if (first >= 0 && my > first + 0.2 * (mask.h - first)) break;
  }
  const centre = count ? Math.round(sum / count) : mask.w >> 1;
  const rows = [];
  let top = -1;
  for (let y = 0; y < H; y++) {
    const my = Math.min(mask.h - 1, (y * mask.h / H) | 0);
    const on = (mx) => mx >= 0 && mx < mask.w && mask.data[my * mask.w + mx] > 0.5;
    let found = null;
    if (on(centre)) {
      let mx = centre; // walk forward to where the person ends (objects behind a gap stay out)
      while (on(mx + facing)) mx += facing;
      const v = mask.data[my * mask.w + mx];
      const next = mx + facing >= 0 && mx + facing < mask.w ? mask.data[my * mask.w + mx + facing] : 0;
      const sub = Math.min(Math.max((v - 0.5) / Math.max(v - next, 1e-3), 0), 1);
      found = (mx + 0.5 + facing * sub) * W / mask.w;
    }
    if (found !== null && top < 0) top = y;
    if (top >= 0) rows.push({ x: found ?? (rows.length ? rows[rows.length - 1].x : centre * W / mask.w), y });
  }
  // smooth
  return rows.map((p, i) => {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - 3); j <= Math.min(rows.length - 1, i + 3); j++) { s += rows[j].x; n++; }
    return { x: s / n, y: p.y };
  });
}

/**
 * Nasion and subnasale rows, anchored on the eye and mouth so that a sloping forehead or a tilted
 * head does not move them: depth is measured against the eye-mouth axis, and each point is searched
 * only at its anatomical height between the two.
 */
function anchoredPoints(chain, lm, facing) {
  const mean = (ids) => ({ x: ids.reduce((s, i) => s + lm[i].x, 0) / ids.length, y: ids.reduce((s, i) => s + lm[i].y, 0) / ids.length });
  const eye = mean([33, 133, 362, 263]), mouth = mean([13, 14, 61, 291]), d = mouth.y - eye.y;
  if (d < 20) return null;
  const slope = (mouth.x - eye.x) / d;
  const a = (i) => (chain[i].x - eye.x - slope * (chain[i].y - eye.y)) * facing;
  const row = (k) => Math.max(0, Math.min(chain.length - 1, Math.round(eye.y + k * d - chain[0].y)));
  let tip = row(0.2);
  for (let i = tip; i <= row(0.8); i++) if (a(i) > a(tip)) tip = i;
  // the point deepest behind the straight line from `from` to `to`, preferring the usual height
  const deepest = (from, to, lo, hi, usual) => {
    let best = -1, score = -Infinity;
    for (let i = row(lo); i <= row(hi); i++) {
      if (i <= from || i >= to) continue;
      const line = a(from) + (a(to) - a(from)) * (i - from) / (to - from);
      const v = line - a(i) - 0.12 * Math.abs(i - row(usual));
      if (v > score) { score = v; best = i; }
    }
    return best;
  };
  const iN = deepest(row(-0.45), tip, -0.25, 0.2, 0);
  const rough = deepest(tip, row(0.95), 0.45, 0.85, 0.65);
  if (iN < 0 || rough < 0) return null;
  const iS = columellaJunction(a, tip, rough, Math.round(0.3 * d), Math.round(0.08 * d));
  return iS - iN >= 12 ? { iN, iS } : null;
}

/**
 * Subnasale = where the columella meets the upper lip: the deepest point of the concave corner
 * behind the straight line from the nose tip to the front-most point of the upper lip.
 */
function columellaJunction(a, tip, guess, reach, maxShift) {
  let lip = guess;
  for (let i = guess; i <= guess + reach; i++) if (a(i) > a(lip)) lip = i;
  if (lip - tip < 8) return guess;
  let best = guess, score = -Infinity;
  for (let i = tip + 4; i < lip; i++) {
    const line = a(tip) + (a(lip) - a(tip)) * (i - tip) / (lip - tip);
    if (line - a(i) > score) { score = line - a(i); best = i; }
  }
  return Math.abs(best - guess) <= maxShift ? best : guess;
}

/** Guesses nasion and subnasale rows on the outline (the user can drag them). */
function guessPoints(chain, mask, W, H, facing) {
  const top = chain[0].y;
  let min = W, max = 0;
  for (let y = top; y < top + 0.18 * (H - top); y += 4) {
    const my = Math.min(mask.h - 1, (y * mask.h / H) | 0);
    for (let mx = 0; mx < mask.w; mx++) if (mask.data[my * mask.w + mx] > 0.5) { const x = mx * W / mask.w; min = Math.min(min, x); max = Math.max(max, x); }
  }
  const side = 1.9 * Math.max(max - min, W * 0.2);
  const a = (i) => chain[i].x * facing;
  const pick = (from, to, better) => {
    let best = Math.max(0, Math.min(chain.length - 1, from | 0));
    for (let i = best; i <= Math.min(chain.length - 1, to | 0); i++) if (better(a(i), a(best))) best = i;
    return best;
  };
  const tip = pick(0.21 * side, 0.6 * side, (v, b) => v > b); // below 0.6 the chin and chest begin
  // from the tip, up and down to the first hollow: where the outline stops receding
  const hollow = (dir, least, most) => {
    let best = tip;
    for (let i = tip; i >= 0 && i < chain.length && Math.abs(i - tip) < most * side; i += dir) {
      if (a(i) < a(best)) best = i;
      else if (a(i) > a(best) + 0.004 * side && Math.abs(best - tip) > least * side) break;
    }
    return best;
  };
  const iN = hollow(-1, 0.05, 0.25), rough = hollow(1, 0.02, 0.12);
  return { iN, iS: columellaJunction(a, tip, rough, Math.round(0.4 * (tip - iN)), Math.round(0.12 * (tip - iN))) };
}

async function analyse() {
  const photo = state.photo, W = photo.width, H = photo.height;
  state.analysis = null;
  state.edit = null;
  state.ai = {};
  draw();
  await models();
  status('در حال تحلیل عکس…');
  const found = landmarker.detect(photo).faceLandmarks[0];
  const lm = found && found.map((p) => ({ x: p.x * W, y: p.y * H }));
  if (state.view === 'front') {
    if (!lm) return status('چهره‌ای پیدا نشد. یک عکس روبه‌رو انتخاب کنید.', true);
    state.analysis = { lm };
  } else {
    const mask = personMask(photo);
    // Which way the face looks: from the nose tip if a face was found, else the busier outline.
    let facing;
    if (lm) facing = lm[4].x > lm.slice(0, 468).reduce((s, p) => s + p.x, 0) / 468 ? 1 : -1;
    else {
      const rough = (f) => { const c = outline(mask, W, H, f).slice(0, (H * 0.6) | 0); let s = 0; for (let i = 12; i < c.length; i += 6) s += Math.abs(c[i].x - 2 * c[i - 6].x + c[i - 12].x); return s / c.length; };
      facing = rough(1) > rough(-1) ? 1 : -1;
    }
    const chain = outline(mask, W, H, facing);
    state.analysis = { mask, facing, chain, turned: !!lm, ...((lm && anchoredPoints(chain, lm, facing)) || guessPoints(chain, mask, W, H, facing)) };
  }
  await render();
}

/** The preview for the chosen nose, with the mask and normal map the image model needs. */
async function render() {
  const a = state.analysis;
  if (!a) return;
  const n = await nose(`${state.gender}_${state.form}`);
  const photo = state.photo, W = photo.width, H = photo.height;
  const fit = state.view === 'front' ? fitFront(a.lm, n, W, H) : fitProfile(a.chain, a.iN, a.iS, a.facing, n, W, H);
  if (!fit) { state.edit = null; draw(); return status('نقطه‌ها درست نیستند؛ دو دایره را روی گودی بالای بینی و زیر بینی بکشید.', true); }
  const b = fit.box;
  const preview = canvas(W, H);
  const p = ctx2d(preview);
  p.drawImage(photo, 0, 0);
  p.putImageData(warp(p.getImageData(b.x, b.y, b.w, b.h), b, fit.field), b.x, b.y);

  const layer = canvas(b.w, b.h);
  const l = ctx2d(layer);
  const [ma, mb, mc, md, me, mf] = fit.map;
  l.setTransform(ma, mb, mc, md, me - b.x, mf - b.y);
  l.drawImage(fit.side ? n.sideMap : n.frontMap, 0, 0);
  l.setTransform(1, 0, 0, 1, 0, 0);
  const map = l.getImageData(0, 0, b.w, b.h);

  const shape = canvas(b.w, b.h);
  const s = ctx2d(shape);
  const grow = Math.max(1, Math.round(0.015 * fit.L));
  for (let k = 0; k < 9; k++) s.drawImage(layer, k === 8 ? 0 : Math.cos(k * Math.PI / 4) * grow, k === 8 ? 0 : Math.sin(k * Math.PI / 4) * grow);
  if (fit.cover) {
    const hull = convexHull(fit.cover);
    s.beginPath();
    hull.forEach((q, i) => (i ? s.lineTo(q.x - b.x, q.y - b.y) : s.moveTo(q.x - b.x, q.y - b.y)));
    s.closePath();
    s.fill();
    s.lineWidth = grow * 2;
    s.stroke();
  }
  if (fit.silhouette) { // never beyond the person's outline
    s.globalCompositeOperation = 'destination-in';
    s.beginPath();
    const c = fit.silhouette, back = fit.facing > 0 ? -10 : b.w + 10;
    s.moveTo(back, c[0].y - b.y);
    c.forEach((q) => s.lineTo(q.x - b.x + fit.facing * 2, q.y - b.y));
    s.lineTo(back, c[c.length - 1].y - b.y);
    s.closePath();
    s.fill();
    s.globalCompositeOperation = 'source-over';
  }
  const alpha = s.getImageData(0, 0, b.w, b.h).data;
  const mask = new Float32Array(b.w * b.h);
  const normals = new ImageData(b.w, b.h);
  const cos = Math.cos(fit.roll), sin = Math.sin(fit.roll);
  let x0 = b.w, y0 = b.h, x1 = 0, y1 = 0;
  for (let i = 0; i < mask.length; i++) {
    mask[i] = alpha[i * 4 + 3] > 127 ? 1 : 0;
    if (mask[i] && fit.floor) { // profile: the model never touches the upper lip, below the subnasale
      const f = fit.floor;
      if (((i % b.w + b.x - f.x) * f.ux + ((i / b.w | 0) + b.y - f.y) * f.uy) > f.limit) mask[i] = 0;
    }
    const j = i * 4;
    normals.data.set([128, 128, 128, 255], j);
    if (mask[i] && map.data[j + 3] > 127) {
      let x = map.data[j] / 127.5 - 1;
      const y = map.data[j + 1] / 127.5 - 1;
      if (fit.mirrored) x = -x;
      normals.data.set([(cos * x - sin * y + 1) * 127.5, (sin * x + cos * y + 1) * 127.5, map.data[j + 2], 255], j);
    }
    if (mask[i]) { const x = i % b.w, y = (i / b.w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  const side = Math.min(Math.round(Math.max(x1 - x0, y1 - y0) * 2.2), W, H);
  const crop = {
    side,
    x: Math.round(Math.min(Math.max(b.x + (x0 + x1) / 2 - side / 2, 0), W - side)),
    y: Math.round(Math.min(Math.max(b.y + (y0 + y1) / 2 - side / 2, 0), H - side)),
  };
  state.edit = {
    preview, box: b, mask, normals, crop, turned: state.view === 'profile' && a.turned,
    // front: where the model's nostrils are, and the person's own nostril colour
    nostrils: state.view === 'front' ? { image: n.nostrilMap, map: fit.map, colour: nostrilColour(photo, a.lm), blur: 0.01 * fit.L } : null,
    L: fit.L,
    light: state.view === 'front' ? lightFrom(photo, a.lm) : [-0.2, -0.65, 0.73],
  };
  if (state.view === 'front') {
    const { side: size, x, y } = state.edit.crop;
    const part = canvas(size, size);
    ctx2d(part).drawImage(preview, x, y, size, size, 0, 0, size, size);
    p.drawImage(guide(state.edit, part, cropMask(state.edit)), x, y);
  }
  draw();
  status(state.edit.turned ? 'سر کاملاً نیم‌رخ نیست؛ برای نتیجه‌ی بهتر از پهلوی کامل عکس بگیرید.' : 'پیش‌نمایش سریع آماده است.', state.edit.turned);
}

function convexHull(points) {
  const p = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list) => { const h = []; for (const q of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  return half(p).concat(half(p.slice().reverse()));
}

/** Where the light comes from, judged by which cheek is brighter. */
function lightFrom(photo, lm) {
  const r = Math.max(2, Math.round(0.08 * Math.hypot(lm[168].x - lm[2].x, lm[168].y - lm[2].y)));
  const lum = (q) => ctx2d(photo).getImageData(q.x - r, q.y - r, 2 * r, 2 * r).data.reduce((s, v, i) => (i % 4 === 3 ? s : s + v), 0);
  const left = lum(lm[50]), right = lum(lm[280]);
  return [Math.min(Math.max(2.5 * (right - left) / (right + left || 1), -0.65), 0.65), -0.55, 0.65];
}

/** The colour of the darkest spots around the base of the person's nose: their nostrils. */
function nostrilColour(photo, lm) {
  const s = lm[2], L = Math.hypot(lm[168].x - s.x, lm[168].y - s.y);
  const d = ctx2d(photo).getImageData(s.x - 0.28 * L, s.y - 0.3 * L, 0.56 * L, 0.33 * L).data;
  const px = [];
  for (let i = 0; i < d.length; i += 4) px.push([d[i] + d[i + 1] + d[i + 2], d[i], d[i + 1], d[i + 2]]);
  px.sort((p, q) => p[0] - q[0]);
  const c = px[(px.length * 0.03) | 0];
  return [c[1], c[2], c[3]];
}

/**
 * What the image model gets: the preview crop with the 3D form painted in as light and shadow in
 * the person's own skin colour, and (front) the model's nostrils darkened.
 */
function guide(edit, photo, mask) {
  const { side, x, y } = edit.crop, b = edit.box;
  const front = !!edit.nostrils;
  if (edit.turned || (front && edit.painted)) return photo; // turned: the 90-degree shading would not fit; front: the preview is already painted
  const c = ctx2d(photo), img = c.getImageData(0, 0, side, side), d = img.data, N = side * side;
  const light = edit.light, len = Math.hypot(...light);
  const shade = new Float32Array(N), inside = [], bare = [];
  for (let i = 0; i < N; i++) {
    const u = (i % side) + x - b.x, v = ((i / side) | 0) + y - b.y;
    let dot = 0.7, empty = true;
    if (u >= 0 && v >= 0 && u < b.w && v < b.h) {
      const p = (v * b.w + u) * 4, n = edit.normals.data;
      empty = n[p] === 128 && n[p + 1] === 128 && n[p + 2] === 128;
      dot = ((n[p] / 127.5 - 1) * light[0] + (n[p + 1] / 127.5 - 1) * light[1] + (n[p + 2] / 127.5 - 1) * light[2]) / len;
    }
    shade[i] = 0.45 + 0.55 * Math.max(dot, 0);
    if (empty) bare.push(i);
    else if (mask[i] > 0.5) inside.push(shade[i]);
  }
  inside.sort((p, q) => p - q);
  const median = inside[inside.length >> 1] || 1;
  for (const i of bare) shade[i] = median; // erased old nose around the new one: plain skin
  const soft = blur(shade, side, front ? Math.max(1, Math.round(0.016 * edit.L)) : 1);
  if (front) { // more depth, and the shadow the new nose casts just under itself
    const cover = new Float32Array(N).fill(1);
    for (const i of bare) cover[i] = 0;
    const drop = Math.round(0.07 * edit.L) * side;
    const cast = blur(cover.map((v, i) => (i >= drop ? cover[i - drop] : 0)), side, Math.max(1, Math.round(0.025 * edit.L)));
    for (let i = 0; i < N; i++) soft[i] = median * (soft[i] / median) ** 1.35 * (1 - 0.3 * cast[i] * (1 - cover[i]));
  }
  const r = (k) => Math.max(1, Math.round(k * edit.L));
  // the mask pulled in a little, then feathered
  const alpha = blur(blur(mask, side, 2).map((v) => (v > 0.99 ? 1 : 0)), side, r(front ? 0.035 : 0.02));
  // front: the skin colour comes only from around the nose, so nothing of the old nose shows through
  const around = front ? mask.map((v) => 1 - v) : null;
  const weight = around && blur(around, side, r(0.13));
  const out = [0, 1, 2].map((ch) => {
    const lin = new Float32Array(N);
    for (let i = 0; i < N; i++) lin[i] = (d[i * 4 + ch] / 255) ** 2.2;
    const fine = blur(lin, side, r(0.012));
    let base = blur(lin, side, r(0.085));
    if (front) {
      const skin = blur(lin.map((v, i) => v * around[i]), side, r(0.13));
      base = base.map((v, i) => (weight[i] > 0.02 ? skin[i] / weight[i] : v));
    }
    for (let i = 0; i < N; i++) {
      const grain = Math.min(Math.max(lin[i] / Math.max(fine[i], 1e-4), 0.9), 1.1);
      const painted = base[i] * (soft[i] / median) * grain, a = alpha[i] * (front ? 0.96 : 0.85);
      lin[i] = a * painted + (1 - a) * lin[i];
    }
    return lin;
  });
  for (let i = 0; i < N; i++) for (let ch = 0; ch < 3; ch++) d[i * 4 + ch] = Math.min(out[ch][i], 1) ** (1 / 2.2) * 255;
  if (edit.nostrils) {
    const { image, map, colour } = edit.nostrils;
    const layer = canvas(side, side), l = ctx2d(layer);
    l.setTransform(map[0], map[1], map[2], map[3], map[4] - x, map[5] - y);
    l.drawImage(image, 0, 0);
    const ld = l.getImageData(0, 0, side, side).data, hole = new Float32Array(N);
    for (let i = 0; i < N; i++) hole[i] = ld[i * 4 + 3] / 255;
    const h = blur(hole, side, Math.max(1, Math.round(edit.nostrils.blur)));
    for (let i = 0; i < N; i++) h[i] = Math.min(1, h[i] * 1.5); // the openings stay dark after the blur
    for (let i = 0; i < N; i++) for (let ch = 0; ch < 3; ch++) d[i * 4 + ch] = d[i * 4 + ch] * (1 - 0.9 * h[i]) + 0.75 * colour[ch] * 0.9 * h[i];
  }
  if (front) edit.painted = true;
  const result = canvas(side, side);
  ctx2d(result).putImageData(img, 0, 0);
  return result;
}

function cropMask(edit) {
  const { side, x, y } = edit.crop, b = edit.box;
  const m = new Float32Array(side * side);
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
    const u = i + x - b.x, v = j + y - b.y;
    if (u >= 0 && v >= 0 && u < b.w && v < b.h) m[j * side + i] = edit.mask[v * b.w + u];
  }
  return m;
}

const blob = (c) => new Promise((ok) => c.toBlob(ok, 'image/png'));

async function generate() {
  const edit = state.edit, k = key();
  if (!edit || state.busy) return;
  const apiKey = localStorage.getItem('niceKey');
  if (!apiKey) { $('settings').open = true; return status('اول کلید API را پایین صفحه وارد کنید.', true); }
  if (!localStorage.getItem('niceConsent')) {
    if (!confirm('برشی از میانه‌ی صورت شما به سرویس گپ‌جی‌پی‌تی فرستاده می‌شود و ممکن است توسط مدلی خارج از ایران پردازش شود. موافقید؟')) return;
    localStorage.setItem('niceConsent', '1');
  }
  state.busy = true;
  draw();
  status('در حال ساخت عکس… تا دو دقیقه طول می‌کشد.');
  try {
    const { side, x, y } = edit.crop, mask = cropMask(edit);
    const scaled = (source) => { const c = canvas(1024, 1024); ctx2d(c).drawImage(source, 0, 0, 1024, 1024); return c; };
    const photo = canvas(side, side);
    ctx2d(photo).drawImage(edit.preview, x, y, side, side, 0, 0, side, side);
    const holed = canvas(side, side);
    const h = ctx2d(holed);
    h.drawImage(photo, 0, 0);
    const hd = h.getImageData(0, 0, side, side);
    mask.forEach((v, i) => { if (v > 0.5) hd.data[i * 4 + 3] = 0; });
    h.putImageData(hd, 0, 0);
    const prompt = await (await fetch('assets/noselib/prompt_retouch.txt')).text();
    const form = new FormData();
    for (const [name, value] of Object.entries({ model: MODEL, prompt: prompt.trim(), size: '1024x1024', n: '1', response_format: 'b64_json' })) form.append(name, value);
    form.append('image', await blob(scaled(guide(edit, photo, mask))), 'image.png');
    form.append('mask', await blob(scaled(holed)), 'mask.png');
    const response = await fetch(API, { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: form });
    const text = await response.text();
    if (!response.ok) throw new Error(/quota/i.test(text) || response.status === 429 ? 'اعتبار کلید تمام شده است.' : response.status === 401 || response.status === 403 ? 'کلید API پذیرفته نشد.' : `خطای سرور ${response.status}`);
    const item = JSON.parse(text).data[0];
    const answer = await loadImage(item.b64_json ? `data:image/png;base64,${item.b64_json}` : URL.createObjectURL(await (await fetch(item.url)).blob()));
    // composite inside the feathered mask only
    const soft = blur(mask, side, Math.max(1, Math.round(0.012 * side)));
    const layer = canvas(side, side);
    const l = ctx2d(layer);
    l.drawImage(answer, 0, 0, side, side);
    const ld = l.getImageData(0, 0, side, side);
    matchColour(ld.data, ctx2d(photo).getImageData(0, 0, side, side).data, mask, side, Math.max(2, Math.round(0.18 * edit.L)));
    soft.forEach((v, i) => { ld.data[i * 4 + 3] = Math.round(v * 255); });
    l.putImageData(ld, 0, 0);
    const result = canvas(edit.preview.width, edit.preview.height);
    const r = ctx2d(result);
    r.drawImage(edit.preview, 0, 0);
    r.drawImage(layer, x, y);
    state.ai[k] = result;
    state.showPreview = false;
    status('عکس آماده شد. برای دیدن عکس اصلی، انگشت را روی عکس نگه دارید.');
  } catch (e) {
    console.error(e);
    status(e instanceof TypeError ? `ارتباط با سرور برقرار نشد. (${e.message})` : e.message, true);
  } finally {
    state.busy = false;
    draw();
  }
}

/**
 * Gives the model's nose the colour and brightness of the person's own photo: per channel, the
 * broad average (over about 0.2 nose lengths, nostrils left out) of the answer is brought to that
 * of the preview. Form shading and texture are finer than that and stay.
 */
function matchColour(answer, preview, mask, side, radius) {
  const N = side * side, weight = new Float32Array(N);
  const region = blur(mask, side, Math.max(1, radius >> 2));
  const lum = (d, i) => d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2];
  let sum = 0, count = 0;
  for (let i = 0; i < N; i++) if (mask[i] > 0.5) { sum += lum(preview, i); count++; }
  const dark = 0.6 * sum / Math.max(count, 1);
  for (let i = 0; i < N; i++) weight[i] = lum(preview, i) > dark && lum(answer, i) > dark ? region[i] : 0;
  for (let ch = 0; ch < 3; ch++) {
    const a = new Float32Array(N), p = new Float32Array(N);
    for (let i = 0; i < N; i++) { a[i] = answer[i * 4 + ch] * weight[i]; p[i] = preview[i * 4 + ch] * weight[i]; }
    const sa = blur(a, side, radius), sp = blur(p, side, radius);
    for (let i = 0; i < N; i++) {
      if (sa[i] < 1e-3) continue;
      answer[i * 4 + ch] = answer[i * 4 + ch] * Math.min(Math.max(sp[i] / sa[i], 0.75), 1.33);
    }
  }
}

/** Three box blurs ≈ Gaussian (iOS Safari has no canvas blur filter). */
function blur(src, n, r) {
  let a = Float32Array.from(src);
  const b = new Float32Array(n * n);
  const pass = (from, to, step, line) => {
    for (let j = 0; j < n; j++) {
      let sum = 0;
      const at = (i) => from[j * line + Math.min(Math.max(i, 0), n - 1) * step];
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < n; i++) { to[j * line + i * step] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); }
    }
  };
  for (let k = 0; k < 3; k++) { pass(a, b, 1, n); pass(b, a, n, 1); }
  return a;
}

/** The part of the photo on screen: around the nose. */
function focus() {
  const p = state.photo, e = state.edit;
  if (!e) return { x: 0, y: 0, w: p.width, h: p.height };
  const w = Math.min(p.width, e.box.w * 1.15), h = Math.min(p.height, w * 1.15);
  return { x: Math.min(Math.max(e.box.x + e.box.w / 2 - w / 2, 0), p.width - w), y: Math.min(Math.max(e.box.y + e.box.h / 2 - h / 2, 0), p.height - h), w, h };
}

const noseId = () => `${state.gender}_${state.form}`;

function draw() {
  const view = $('view');
  $('empty').hidden = !!state.photo || state.live;
  view.hidden = !state.photo || state.live;
  $('liveBox').hidden = !state.live;
  $('startLive').hidden = true; // the live camera test is parked: the photo flow (preview + AI) is the product for now
  $('generate').hidden = state.live;
  const result = state.ai[key()];
  $('generate').disabled = !state.edit || state.busy;
  $('generate').textContent = state.busy ? 'در حال ساخت…' : result ? 'ساخت دوباره' : 'ساخت عکس واقعی با هوش مصنوعی';
  $('compare').hidden = !result;
  $('save').hidden = !state.edit || state.live;
  if (!state.photo || state.live) return;
  const f = focus();
  view.width = f.w;
  view.height = f.h;
  const c = view.getContext('2d');
  const shown = state.holding || !state.edit ? state.photo : result && !state.showPreview ? result : state.edit.preview;
  c.drawImage(shown, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
  const a = state.analysis;
  if (a?.chain && !state.holding && !result) { // drag handles: nasion and subnasale
    c.strokeStyle = '#f2b8a2';
    c.lineWidth = f.w / 180;
    for (const i of [a.iN, a.iS]) {
      c.beginPath();
      c.arc(a.chain[i].x - f.x, a.chain[i].y - f.y, f.w / 40, 0, 7);
      c.stroke();
    }
  }
}

let dragging = null;
const at = (event) => {
  const r = $('view').getBoundingClientRect(), f = focus();
  return { x: f.x + (event.clientX - r.left) * f.w / r.width, y: f.y + (event.clientY - r.top) * f.h / r.height, reach: f.w / 9 };
};
$('view').addEventListener('pointerdown', (event) => {
  const a = state.analysis, p = at(event);
  if (a?.chain && !state.ai[key()]) {
    const near = ['iN', 'iS'].map((k) => [k, Math.hypot(a.chain[a[k]].x - p.x, a.chain[a[k]].y - p.y)]).sort((m, n) => m[1] - n[1])[0];
    if (near[1] < p.reach) { dragging = near[0]; $('view').setPointerCapture(event.pointerId); return; }
  }
  state.holding = true;
  draw();
});
$('view').addEventListener('pointermove', (event) => {
  if (!dragging) return;
  const a = state.analysis;
  const i = Math.round(Math.min(Math.max(at(event).y - a.chain[0].y, 0), a.chain.length - 1));
  if (dragging === 'iN' ? i < a.iS - 12 : i > a.iN + 12) a[dragging] = i;
  draw();
});
for (const type of ['pointerup', 'pointercancel']) $('view').addEventListener(type, () => {
  if (dragging) { dragging = null; render(); }
  state.holding = false;
  draw();
});

function closeLive() {
  stopLive();
  state.live = false;
}

export async function live(still) {
  if (state.busy) return;
  state.live = true;
  draw();
  status('در حال روشن کردن دوربین…');
  try {
    await startLive($('live'), noseId, ({ face, turned, fps }) => status(
      !face ? 'صورت خود را جلوی دوربین بگیرید.' : turned ? 'برای نیم‌رخ، برگه‌ی «نیم‌رخ» را بزنید و عکس بدهید.' : `زنده · ${fps} فریم در ثانیه`, !face || turned), still);
  } catch (e) {
    console.error(e);
    closeLive();
    draw();
    status('دوربین زنده روشن نشد: ' + e.message, true);
  }
}

$('startLive').addEventListener('click', () => live());
$('shutter').addEventListener('click', () => {
  const shot = capture(noseId);
  if (!shot) return status('صورت را روبه‌رو یا کمی چرخیده نگه دارید.', true);
  closeLive();
  Object.assign(state, { photo: shot.photo, edit: shot.edit, analysis: null, ai: {}, showPreview: false });
  draw();
  generate();
});

export async function load(url) {
  closeLive();
  const image = await loadImage(url);
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  const photo = canvas(Math.round(image.width * scale), Math.round(image.height * scale));
  ctx2d(photo).drawImage(image, 0, 0, photo.width, photo.height);
  state.photo = photo;
  await analyse().catch((e) => { console.error(e); status('تحلیل عکس ناموفق بود: ' + e.message, true); });
}

for (const input of [$('camera'), $('gallery')]) input.addEventListener('change', () => { if (input.files[0]) load(URL.createObjectURL(input.files[0])); input.value = ''; });
for (const group of document.querySelectorAll('[data-group]')) group.addEventListener('click', (event) => {
  const value = event.target.dataset.value;
  if (!value || state.busy) return;
  const name = group.dataset.group;
  for (const b of group.children) b.classList.toggle('on', b.dataset.value === value);
  if (name === 'compare') { state.showPreview = value === 'preview'; return draw(); }
  state[name] = value;
  if (name === 'view') { closeLive(); draw(); if (state.photo && !state.edit?.live) analyse(); else if (value === 'profile') { state.photo = state.edit = null; draw(); } }
  else if (state.edit?.live) live(); // another nose on a captured frame: back to the camera
  else render();
});
$('generate').addEventListener('click', generate);
$('save').addEventListener('click', async () => {
  const picture = (!state.showPreview && state.ai[key()]) || state.edit.preview;
  const file = new File([await blob(picture)], 'nice.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) navigator.share({ files: [file] }).catch(() => {});
  else Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name }).click();
});
$('saveKey').addEventListener('click', () => {
  const value = $('apiKey').value.replace(/\s/g, '');
  if (value) localStorage.setItem('niceKey', value); else localStorage.removeItem('niceKey');
  $('apiKey').value = '';
  status(value ? 'کلید ذخیره شد.' : 'کلید حذف شد.');
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
draw();

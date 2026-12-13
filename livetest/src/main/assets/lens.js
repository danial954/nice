// Live lens: the camera image stays as it is and the chosen library nose (cut mesh, lens/<id>.bin from
// tools/lab/nose_library/export_lens_mesh.py) is drawn over it, placed by the owner-approved canons
// (onface/place2.py): width = intercanthal distance, length = own nasion -> own subnasale, projection by
// Goode within 10 %, pitched about the nasion onto the own subnasale. The nose fades into the face where it
// meets the face surface with the old nose removed (soft intersection), and it is lit with a light fitted
// to the person's own skin every few frames (colour = a + b . normal per channel). Nothing leaves the phone.
const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const NOSES = { man_natural: 'مرد طبیعی', man_fancy: 'مرد فانتزی', woman_natural: 'زن طبیعی', woman_fancy: 'زن فانتزی' };
// skin landmarks used for the light fit: forehead, cheeks, chin, nose sides
const SKIN = [10, 67, 109, 338, 297, 151, 108, 337, 50, 101, 118, 117, 123, 147, 280, 330, 347, 346, 352, 376,
  205, 425, 36, 266, 152, 175, 199, 200, 428, 208, 129, 358, 49, 279, 4, 1, 5, 195];
const ALAR = [64, 294, 98, 327, 48, 278, 129, 358];
const GRID = 48;

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });

const BACK_VS = `#version 300 es
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv.x * 2.0 - 1.0, 1.0 - vUv.y * 2.0, 0.999, 1.0);
}`;
const BACK_FS = `#version 300 es
precision highp float;
uniform sampler2D uVideo;
in vec2 vUv;
out vec4 color;
void main() { color = vec4(texture(uVideo, vUv).rgb, 1.0); }`;

const NOSE_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in float aAlpha;
uniform vec3 uLibNasion, uScale, uNasion, uOrigin;
uniform mat3 uPitch, uHead;
uniform vec2 uSize;
uniform vec4 uGrid;
uniform sampler2D uBase;
uniform float uSoft, uTop;
out vec3 vNormal;
out float vAlpha;
void main() {
  vec3 q = uPitch * ((aPos - uLibNasion) * uScale) + uNasion;   // head frame, pixels
  vec2 g = (q.xy - uGrid.xy) * uGrid.zw;
  bool inside = all(greaterThanEqual(g, vec2(0.0))) && all(lessThanEqual(g, vec2(1.0)));
  float lift = q.z - texture(uBase, g).r;                         // height above the face without its nose
  vAlpha = aAlpha * (inside ? smoothstep(0.0, uSoft, lift) : 1.0);
  vAlpha *= smoothstep(uNasion.y, uNasion.y - uTop, q.y);           // the root eases into the own skin
  vNormal = uHead * (uPitch * (aNormal / uScale));
  vec3 c = uOrigin + uHead * q;
  gl_Position = vec4(2.0 * c.x / uSize.x - 1.0, 1.0 + 2.0 * c.y / uSize.y, -(c.z - uOrigin.z) / uSize.x, 1.0);
}`;
const NOSE_FS = `#version 300 es
precision highp float;
uniform sampler2D uVideo;
uniform vec2 uSize;
uniform vec3 uA, uBr, uBg, uBb, uLight;
uniform float uDetail, uGloss, uGain;
in vec3 vNormal;
in float vAlpha;
out vec4 color;
void main() {
  vec3 n = normalize(vNormal);
  vec3 c = uA + vec3(dot(uBr, n), dot(uBg, n), dot(uBb, n));
  float spec = uGloss * pow(max(dot(n, normalize(uLight + vec3(0.0, 0.0, 1.0))), 0.0), 40.0);
  // fine skin texture from the camera at the same place (high frequencies only)
  vec2 uv = vec2(gl_FragCoord.x / uSize.x, 1.0 - gl_FragCoord.y / uSize.y);
  vec3 W = vec3(0.3, 0.59, 0.11);
  float detail = dot(texture(uVideo, uv).rgb, W) / max(dot(textureLod(uVideo, uv, 3.0).rgb, W), 0.02);
  c *= mix(1.0, clamp(detail, 0.75, 1.25), uDetail);
  color = vec4(max(c, 0.0) * uGain + spec, vAlpha);
}`;

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  const cache = {};
  return { p, u: (name) => (cache[name] ??= gl.getUniformLocation(p, name)) };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const value = (id) => Number($(id).value) / 100;

// ---- landmarks: One Euro filter per coordinate (steady when still, quick when moving)
const euro = { x: null, dx: null, t: 0 };
function filter(raw, t) {
  if (!euro.x || t - euro.t > 0.5) { euro.x = raw.slice(); euro.dx = new Float32Array(raw.length); euro.t = t; return euro.x; }
  const dt = Math.max(t - euro.t, 1 / 120);
  euro.t = t;
  const a = (fc) => 1 / (1 + 1 / (2 * Math.PI * fc * dt));
  const ad = a(1.0);
  for (let i = 0; i < raw.length; i++) {
    const d = (raw[i] - euro.x[i]) / dt;
    euro.dx[i] += ad * (d - euro.dx[i]);
    euro.x[i] += a(1.2 + 0.02 * Math.abs(euro.dx[i])) * (raw[i] - euro.x[i]);
  }
  return euro.x;
}

// ---- library noses
const noses = {};
async function loadNose(id) {
  if (noses[id]) return noses[id];
  const meta = await (await fetch(`lens/${id}.json`)).json();
  const buf = await (await fetch(`lens/${id}.bin`)).arrayBuffer();
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(buf, 0, meta.vertices * 7), gl.STATIC_DRAW);
  for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 28, i * 12); }
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(buf, meta.vertices * 28, meta.indices), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return (noses[id] = { meta, vao });
}

// ---- head frame and canon placement (port of onface/place2.py)
function headFrame(p) {
  const y = norm(sub(p[168], p[2]));
  const r = sub(p[263], p[33]);
  const x = norm(sub(r, y.map((v) => v * dot(r, y))));
  return [x, y, cross(x, y)];
}

function placement(lp, meta) {
  const nas = [8, 168, 6].map((i) => lp[i]).reduce((a, b) => (b[2] < a[2] ? b : a)); // deepest point between the eyes
  const sn = lp[2];
  const eyes = Math.hypot(...sub(lp[133], lp[362]));
  const [, yN, zN] = meta.nasion, [, yT, zT] = meta.tip, [, ySn, zSn] = meta.subnasale;
  const sy = (nas[1] - sn[1]) / (yN - ySn);
  const sx = eyes / (2 * meta.ha);
  const a = zT - meta.z_ac, b = sy * (yN - yT), c = zT - zN;
  const sz = clamp(0.6 * b / Math.sqrt(Math.max(a * a - 0.36 * c * c, 1e-9)), 0.9 * sy, 1.1 * sy);
  // pitch about the nasion: the library subnasale onto the own subnasale (at most 20 degrees)
  const lib = Math.atan2((zSn - zN) * sz, (ySn - yN) * sy), own = Math.atan2(sn[2] - nas[2], sn[1] - nas[1]);
  const t = clamp(own - lib, -0.35, 0.35), co = Math.cos(t), si = Math.sin(t);
  return { scale: [sx, sy, sz], nasion: [0, nas[1], nas[2]], pitch: [1, 0, 0, 0, co, si, 0, -si, co], L: nas[1] - sn[1], eyes };
}

// ---- the face without its old nose, as a height map in the head frame (for the soft intersection)
let faces = null;
const base = new Float32Array(GRID * GRID), known = new Uint8Array(GRID * GRID);
function baseMap(lp, place) {
  const L = place.L, x0 = -0.9 * L, x1 = 0.9 * L, y0 = place.nasion[1] - 1.35 * L, y1 = place.nasion[1] + 0.3 * L;
  const sx = GRID / (x1 - x0), sy = GRID / (y1 - y0);
  base.fill(-1e9);
  for (const [i, j, k] of faces) {
    const A = lp[i], B = lp[j], C = lp[k];
    const ax = (A[0] - x0) * sx, ay = (A[1] - y0) * sy, bx = (B[0] - x0) * sx, by = (B[1] - y0) * sy, cx = (C[0] - x0) * sx, cy = (C[1] - y0) * sy;
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-9) continue;
    const u0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), u1 = Math.min(GRID - 1, Math.ceil(Math.max(ax, bx, cx)));
    const v0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), v1 = Math.min(GRID - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) {
      const px = u + 0.5, py = v + 0.5;
      const w0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d, w1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d, w2 = 1 - w0 - w1;
      if (w0 < -0.01 || w1 < -0.01 || w2 < -0.01) continue;
      const z = w0 * A[2] + w1 * B[2] + w2 * C[2];
      if (z > base[v * GRID + u]) base[v * GRID + u] = z;
    }
  }
  // footprint of the old nose: narrow at the root, own alar width (+15 %) from 70 % of the length down
  const ha = 1.15 * Math.max(...ALAR.map((i) => Math.abs(lp[i][0])));
  const top = 0.3 * place.eyes, yN = place.nasion[1];
  for (let v = 0; v < GRID; v++) {
    const y = y0 + (v + 0.5) / sy, t = (yN - y) / L;
    const w = t < -0.05 || t > 1.05 ? -1 : top + (ha - top) * clamp(t / 0.7, 0, 1);
    for (let u = 0; u < GRID; u++) {
      const x = x0 + (u + 0.5) / sx, k = v * GRID + u;
      known[k] = base[k] > -1e8 && Math.abs(x) > w ? 1 : 0;
    }
  }
  // fill: row-wise linear between the known cells, then Gauss-Seidel towards the harmonic membrane
  for (let v = 0; v < GRID; v++) {
    const row = v * GRID;
    let last = -1;
    for (let u = 0; u <= GRID; u++) {
      if (u < GRID && !known[row + u]) continue;
      const za = last >= 0 ? base[row + last] : u < GRID ? base[row + u] : 0, zb = u < GRID ? base[row + u] : za;
      for (let m = last + 1; m < u; m++) base[row + m] = za + (zb - za) * (m - last) / (u - last);
      last = u;
    }
  }
  for (let it = 0; it < 40; it++) for (let v = 1; v < GRID - 1; v++) for (let u = 1; u < GRID - 1; u++) {
    const k = v * GRID + u;
    if (!known[k]) base[k] = 0.25 * (base[k - 1] + base[k + 1] + base[k - GRID] + base[k + GRID]);
  }
  return [x0, y0, sx / GRID, sy / GRID];
}

// ---- light fitted to the skin: colour = a + b . n per channel (least squares, b damped)
const small = document.createElement('canvas'), smallCtx = small.getContext('2d', { willReadFrequently: true });
let light = null;
function vertexNormals(p) {
  const N = p.map(() => [0, 0, 0]);
  for (const [i, j, k] of faces) {
    const f = cross(sub(p[j], p[i]), sub(p[k], p[i]));
    for (const m of [i, j, k]) for (let d = 0; d < 3; d++) N[m][d] += f[d];
  }
  const s = N[1][2] < 0 ? -1 : 1; // outward: the nose tip faces the camera
  return N.map((n) => norm(n.map((c) => c * s)));
}
function solve4(M, b) {
  const A = M.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 4; c++) {
    let piv = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < 4; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 5; k++) A[r][k] -= f * A[c][k]; }
  }
  return A.map((r, i) => r[4] / r[i]);
}
function fitLight(source, p, W, H) {
  const w = 160, h = Math.round(160 * H / W);
  if (small.width !== w || small.height !== h) { small.width = w; small.height = h; }
  smallCtx.drawImage(source, 0, 0, w, h);
  const img = smallCtx.getImageData(0, 0, w, h).data, N = vertexNormals(p);
  const M = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], rhs = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  for (const i of SKIN) {
    const x = clamp(Math.round(p[i][0] / W * w), 0, w - 1), y = clamp(Math.round(-p[i][1] / H * h), 0, h - 1);
    const f = [1, ...N[i]];
    for (let r = 0; r < 4; r++) { for (let c = 0; c < 4; c++) M[r][c] += f[r] * f[c]; for (let ch = 0; ch < 3; ch++) rhs[ch][r] += f[r] * img[(y * w + x) * 4 + ch] / 255; }
  }
  for (let r = 1; r < 4; r++) M[r][r] += 0.15 * SKIN.length; // keep the light direction modest
  const fit = rhs.map((b) => solve4(M, b));
  const lum = norm([1, 2, 3].map((k) => 0.3 * fit[0][k] + 0.59 * fit[1][k] + 0.11 * fit[2][k]));
  const next = { a: fit.map((f) => f[0]), b: fit.map((f) => f.slice(1)), dir: lum };
  if (!light) light = next;
  else for (const key of ['a', 'b']) light[key] = light[key].map((v, i) => (Array.isArray(v) ? v.map((c, j) => c + 0.3 * (next[key][i][j] - c)) : v + 0.3 * (next[key][i] - v)));
  light.dir = norm(light.b.reduce((s, b, ch) => s.map((c, k) => c + [0.3, 0.59, 0.11][ch] * b[k]), [0, 0, 0]));
}

// ---- UI
let current = 'man_natural', original = false, compare = false;
for (const [id, name] of Object.entries(NOSES)) {
  const b = Object.assign(document.createElement('button'), { textContent: name, className: id === current ? 'on' : '' });
  b.onclick = () => { current = id; for (const o of $('noses').children) o.classList.toggle('on', o === b); };
  $('noses').append(b);
}
for (const input of document.querySelectorAll('label input')) {
  input.value = localStorage.getItem('lens_' + input.id) ?? input.value;
  const show = () => { input.nextElementSibling.textContent = input.value; localStorage.setItem('lens_' + input.id, input.value); };
  input.oninput = show;
  show();
}
$('original').onclick = () => { original = !original; compare = false; $('original').classList.toggle('on', original); $('compare').classList.remove('on'); $('split').hidden = $('splitLine').hidden = true; };
$('compare').onclick = () => {
  compare = !compare; original = false;
  $('compare').classList.toggle('on', compare); $('original').classList.remove('on');
  $('split').hidden = $('splitLine').hidden = !compare;
};
$('split').oninput = () => { $('splitLine').style.left = $('split').value + '%'; };

async function start() {
  if (!gl) throw new Error('WebGL2 در دسترس نیست.');
  const back = program(BACK_VS, BACK_FS), front = program(NOSE_VS, NOSE_FS);
  const video = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, video);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const baseTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, baseTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  await Promise.all(Object.keys(NOSES).map(loadNose));

  const vision = await import(`${CDN}/vision_bundle.mjs`);
  const files = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
  const tess = vision.FaceLandmarker.FACE_LANDMARKS_TESSELATION;
  faces = [];
  for (let i = 0; i + 2 < tess.length; i += 3) {
    const f = [...new Set(tess.slice(i, i + 3).flatMap((e) => [e.start, e.end]))];
    if (f.length === 3) faces.push(f);
  }
  const landmarker = await vision.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: 'face_landmarker.task', delegate: 'GPU' }, runningMode: 'VIDEO', numFaces: 1 });

  const still = new URLSearchParams(location.search).get('still'); // a photo instead of the camera, for testing
  let source;
  if (still) {
    source = new Image();
    source.src = still;
    await source.decode();
  } else {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    source = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream });
    await source.play();
  }

  let last = -1, points = null, frame = 0, fps = 0, fpsTime = performance.now(), fpsCount = 0;
  const tick = () => {
    requestAnimationFrame(tick);
    const W = source.videoWidth || source.naturalWidth, H = source.videoHeight || source.naturalHeight;
    const time = still ? frame : source.currentTime;
    if (!W || (time === last && !still)) return;
    last = time;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const lm = still && points ? null : landmarker.detectForVideo(source, performance.now()).faceLandmarks[0];
    if (lm) {
      const raw = new Float32Array(468 * 3);
      for (let i = 0; i < 468; i++) { raw[i * 3] = lm[i].x * W; raw[i * 3 + 1] = -lm[i].y * H; raw[i * 3 + 2] = -lm[i].z * W; }
      const f = filter(raw, performance.now() / 1000);
      points = Array.from({ length: 468 }, (_, i) => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]]);
    } else if (!still) points = null;
    fpsCount++;
    if (performance.now() - fpsTime > 1000) { fps = fpsCount; fpsCount = 0; fpsTime = performance.now(); }
    $('status').textContent = points ? `${fps} فریم در ثانیه` : 'صورت خود را جلوی دوربین بگیرید.';

    gl.viewport(0, 0, W, H);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, video);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(back.p);
    gl.uniform1i(back.u('uVideo'), 0);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!points || original) { frame++; return; }

    const R = headFrame(points), origin = points[168];
    const lp = points.map((v) => { const d = sub(v, origin); return [dot(R[0], d), dot(R[1], d), dot(R[2], d)]; });
    if (frame % 8 === 0 || !light) fitLight(source, points, W, H);
    const nose = noses[current], place = placement(lp, nose.meta);
    const grid = baseMap(lp, place);
    frame++;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, baseTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, GRID, GRID, 0, gl.RED, gl.FLOAT, base);

    gl.useProgram(front.p);
    const u = front.u;
    gl.uniform1i(u('uVideo'), 0);
    gl.uniform1i(u('uBase'), 1);
    gl.uniform3fv(u('uLibNasion'), nose.meta.nasion);
    gl.uniform3fv(u('uScale'), place.scale);
    gl.uniform3fv(u('uNasion'), place.nasion);
    gl.uniform3fv(u('uOrigin'), origin);
    gl.uniformMatrix3fv(u('uPitch'), false, place.pitch);
    gl.uniformMatrix3fv(u('uHead'), false, R.flat());
    gl.uniform2f(u('uSize'), W, H);
    gl.uniform4fv(u('uGrid'), grid);
    gl.uniform1f(u('uSoft'), value('soft') * place.L);
    gl.uniform1f(u('uTop'), 0.25 * place.L);
    gl.uniform3fv(u('uA'), light.a);
    gl.uniform3fv(u('uBr'), light.b[0]);
    gl.uniform3fv(u('uBg'), light.b[1]);
    gl.uniform3fv(u('uBb'), light.b[2]);
    gl.uniform3fv(u('uLight'), light.dir);
    gl.uniform1f(u('uDetail'), value('detail'));
    gl.uniform1f(u('uGloss'), value('gloss'));
    gl.uniform1f(u('uGain'), value('gain'));
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (compare) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, Math.round(W * (1 - $('split').value / 100)), H); // the canvas is mirrored on screen
    }
    gl.bindVertexArray(nose.vao);
    gl.drawElements(gl.TRIANGLES, nose.meta.indices, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
    gl.disable(gl.SCISSOR_TEST);
  };
  tick();
}

start().catch((e) => { console.error(e); $('status').textContent = 'خطا: ' + e.message; });

// Live face mesh with the new nose: only the person's face is shown (as a mesh on a dark background, the camera
// image itself is never drawn). The face mesh (MediaPipe, 468 points) has its old nose pressed down to a smooth
// membrane; the chosen library nose (lens/<id>.bin from tools/lab/nose_library/export_lens_mesh.py) sits on it,
// placed by the owner-approved canons (onface/place2.py). Everything is textured with the person's own camera
// pixels: each point takes the colour of the original face at the same place (head frame x, y), and the shading
// of the old shape is swapped for the shading of the new one with a light fitted to the skin (a + b . n per
// channel). The canon measurements are averaged over time so the nose does not jump. Nothing leaves the phone.
const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const NOSES = { man_natural: 'مرد طبیعی', man_fancy: 'مرد فانتزی', woman_natural: 'زن طبیعی', woman_fancy: 'زن فانتزی' };
// skin landmarks used for the light fit: forehead, cheeks, chin, nose sides
const SKIN = [10, 67, 109, 338, 297, 151, 108, 337, 50, 101, 118, 117, 123, 147, 280, 330, 347, 346, 352, 376,
  205, 425, 36, 266, 152, 175, 199, 200, 428, 208, 129, 358, 49, 279, 4, 1, 5, 195];
const ALAR = [64, 294, 98, 327, 48, 278, 129, 358];
const GRID = 48;
const EYES = [[33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
  [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466]];

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });

const FACE_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
layout(location = 2) in vec3 aRatio;
uniform vec3 uOrigin;
uniform mat3 uView;
uniform vec2 uSize;
out vec2 vUv;
out vec3 vRatio;
void main() {
  vUv = aUv;
  vRatio = aRatio;
  vec3 c = uOrigin + uView * (aPos - uOrigin);
  gl_Position = vec4(2.0 * c.x / uSize.x - 1.0, 1.0 + 2.0 * c.y / uSize.y, -(c.z - uOrigin.z) / uSize.x, 1.0);
}`;
const FACE_FS = `#version 300 es
precision highp float;
uniform sampler2D uVideo;
in vec2 vUv;
in vec3 vRatio;
out vec4 color;
void main() { color = vec4(texture(uVideo, vUv).rgb * vRatio, 1.0); }`;

const NOSE_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in float aAlpha;
uniform vec3 uLibNasion, uScale, uNasion, uOrigin;
uniform mat3 uPitch, uHead, uView;
uniform vec2 uSize, uCell;
uniform vec4 uGrid;
uniform sampler2D uBase, uOrig;
uniform float uSoft, uTop;
uniform vec3 uA, uBr, uBg, uBb;
out vec2 vUv;
out vec3 vRatio;
out float vAlpha;
vec3 shade(vec3 n) { return uA + vec3(dot(uBr, n), dot(uBg, n), dot(uBb, n)); }
void main() {
  vec3 q = uPitch * ((aPos - uLibNasion) * uScale) + uNasion;   // head frame, pixels
  vec2 g = clamp((q.xy - uGrid.xy) * uGrid.zw, 0.0, 1.0);
  float lift = q.z - texture(uBase, g).r;                         // height above the face without its nose
  vAlpha = aAlpha * smoothstep(0.0, uSoft, lift) * smoothstep(uTop, uTop - 0.1, aPos.y); // the cut top eases in
  // colour of the original face at the same place, and its normal there
  vec2 d = vec2(1.0 / ${GRID}.0, 0.0);
  float zo = texture(uOrig, g).r;
  float dx = (texture(uOrig, g + d.xy).r - texture(uOrig, g - d.xy).r) / (2.0 * uCell.x);
  float dy = (texture(uOrig, g + d.yx).r - texture(uOrig, g - d.yx).r) / (2.0 * uCell.y);
  vec3 before = normalize(uHead * vec3(-dx, -dy, 1.0));
  vec3 after = normalize(uHead * (uPitch * (aNormal / uScale)));
  vRatio = clamp(shade(after) / max(shade(before), vec3(0.05)), 0.3, 2.5);
  vec3 o = uOrigin + uHead * vec3(q.xy, zo);
  vUv = vec2(o.x / uSize.x, -o.y / uSize.y);
  vec3 c = uOrigin + uView * (uHead * q);
  gl_Position = vec4(2.0 * c.x / uSize.x - 1.0, 1.0 + 2.0 * c.y / uSize.y, -(c.z - uOrigin.z) / uSize.x, 1.0);
}`;
const NOSE_FS = `#version 300 es
precision highp float;
uniform sampler2D uVideo;
in vec2 vUv;
in vec3 vRatio;
in float vAlpha;
out vec4 color;
void main() { color = vec4(texture(uVideo, vUv).rgb * vRatio, vAlpha); }`;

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
  const v = new Float32Array(buf, 0, meta.vertices * 7);
  let top = -1e9;
  for (let i = 0; i < meta.vertices; i++) if (v[i * 7 + 6] > 0.5) top = Math.max(top, v[i * 7 + 1]);
  noses[id] = { meta, vao, top };
}

// ---- head frame; the person's own measurements, averaged over time (they do not change)
function headFrame(p) {
  const y = norm(sub(p[168], p[2]));
  const r = sub(p[263], p[33]);
  const x = norm(sub(r, y.map((v) => v * dot(r, y))));
  return [x, y, cross(x, y)];
}
const MEASURED = [8, 168, 6, 2, 133, 362];
let measure = null, measureCount = 0;
function remember(lp) {
  const k = Math.max(1 / ++measureCount, 1 / 90);
  if (!measure) measure = MEASURED.map((i) => lp[i].slice());
  else MEASURED.forEach((i, j) => { for (let d = 0; d < 3; d++) measure[j][d] += k * (lp[i][d] - measure[j][d]); });
}

// canon placement (port of onface/place2.py) from the averaged measurements
function placement(meta) {
  const [m8, m168, m6, sn, e1, e2] = measure;
  const nas = [m8, m168, m6].reduce((a, b) => (b[2] < a[2] ? b : a)); // deepest point between the eyes
  const eyes = Math.hypot(...sub(e1, e2));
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

// ---- height maps of the face in the head frame: as it is (orig) and with the old nose pressed to a membrane (base)
let faces = null;
const orig = new Float32Array(GRID * GRID), base = new Float32Array(GRID * GRID), known = new Uint8Array(GRID * GRID);
function rowFill(map, ok) {
  for (let v = 0; v < GRID; v++) {
    const row = v * GRID;
    let last = -1;
    for (let u = 0; u <= GRID; u++) {
      if (u < GRID && !ok[row + u]) continue;
      const za = last >= 0 ? map[row + last] : u < GRID ? map[row + u] : 0, zb = u < GRID ? map[row + u] : za;
      for (let m = last + 1; m < u; m++) map[row + m] = za + (zb - za) * (m - last) / (u - last);
      last = u;
    }
  }
}
function heightMaps(lp, place) {
  const L = place.L, x0 = -0.9 * L, x1 = 0.9 * L, y0 = place.nasion[1] - 1.35 * L, y1 = place.nasion[1] + 0.3 * L;
  const sx = GRID / (x1 - x0), sy = GRID / (y1 - y0);
  orig.fill(-1e9);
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
      if (z > orig[v * GRID + u]) orig[v * GRID + u] = z;
    }
  }
  // footprint of the old nose: narrow at the root, own alar width (+15 %) from 70 % of the length down
  const ha = 1.15 * Math.max(...ALAR.map((i) => Math.abs(lp[i][0])));
  const top = 0.3 * place.eyes, yN = place.nasion[1];
  const covered = new Uint8Array(GRID * GRID);
  for (let v = 0; v < GRID; v++) {
    const y = y0 + (v + 0.5) / sy, t = (yN - y) / L;
    const w = t < -0.05 || t > 1.05 ? -1 : top + (ha - top) * clamp(t / 0.7, 0, 1);
    for (let u = 0; u < GRID; u++) {
      const x = x0 + (u + 0.5) / sx, k = v * GRID + u;
      covered[k] = orig[k] > -1e8 ? 1 : 0;
      known[k] = covered[k] && Math.abs(x) > w ? 1 : 0;
    }
  }
  rowFill(orig, covered);
  base.set(orig);
  rowFill(base, known);
  for (let it = 0; it < 40; it++) for (let v = 1; v < GRID - 1; v++) for (let u = 1; u < GRID - 1; u++) {
    const k = v * GRID + u;
    if (!known[k]) base[k] = 0.25 * (base[k - 1] + base[k + 1] + base[k - GRID] + base[k + GRID]);
  }
  // the membrane never rises above the original face, and the root (where the new nose fades in) keeps the own skin
  for (let v = 0; v < GRID; v++) {
    const t = clamp((yN - (y0 + (v + 0.5) / sy)) / (0.4 * L), 0, 1), w = t * t * (3 - 2 * t);
    for (let u = 0, k = v * GRID; u < GRID; u++, k++) base[k] = orig[k] + w * (Math.min(base[k], orig[k]) - orig[k]);
  }
  const sample = (x, y) => {
    const gx = clamp((x - x0) * sx - 0.5, 0, GRID - 1.001), gy = clamp((y - y0) * sy - 0.5, 0, GRID - 1.001);
    const u = Math.floor(gx), v = Math.floor(gy), fx = gx - u, fy = gy - v, k = v * GRID + u;
    const top2 = base[k] + fx * (base[k + 1] - base[k]), bottom = base[k + GRID] + fx * (base[k + GRID + 1] - base[k + GRID]);
    return { z: top2 + fy * (bottom - top2), inside: !known[Math.round(gy) * GRID + Math.round(gx)] };
  };
  return { grid: [x0, y0, sx / GRID, sy / GRID], cell: [1 / sx, 1 / sy], sample, inFootprint: (x, y) => x > x0 && x < x1 && y > y0 && y < y1 };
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
function fitLight(source, p, N, W, H) {
  const w = 160, h = Math.round(160 * H / W);
  if (small.width !== w || small.height !== h) { small.width = w; small.height = h; }
  smallCtx.drawImage(source, 0, 0, w, h);
  const img = smallCtx.getImageData(0, 0, w, h).data;
  const M = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], rhs = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  for (const i of SKIN) {
    const x = clamp(Math.round(p[i][0] / W * w), 0, w - 1), y = clamp(Math.round(-p[i][1] / H * h), 0, h - 1);
    const f = [1, ...N[i]];
    for (let r = 0; r < 4; r++) { for (let c = 0; c < 4; c++) M[r][c] += f[r] * f[c]; for (let ch = 0; ch < 3; ch++) rhs[ch][r] += f[r] * img[(y * w + x) * 4 + ch] / 255; }
  }
  for (let r = 1; r < 4; r++) M[r][r] += 0.15 * SKIN.length; // keep the light direction modest
  const fit = rhs.map((b) => solve4(M, b));
  const next = { a: fit.map((f) => f[0]), b: fit.map((f) => f.slice(1)) };
  if (!light) { light = next; return; }
  light.a = light.a.map((v, i) => v + 0.3 * (next.a[i] - v));
  light.b = light.b.map((v, i) => v.map((c, j) => c + 0.3 * (next.b[i][j] - c)));
}
const shade = (n) => [0, 1, 2].map((ch) => Math.max(light.a[ch] + dot(light.b[ch], n), 0.05));

// ---- UI
let current = 'man_natural', original = false, compare = false, frozen = false, yaw = 0, tilt = 0;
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
function setFrozen(on) {
  frozen = on;
  yaw = tilt = 0;
  $('freeze').classList.toggle('on', on);
  $('freeze').textContent = on ? 'ادامه‌ی دوربین' : 'ثابت کن';
}
$('freeze').onclick = () => setFrozen(!frozen);
let drag = null;
canvas.onpointerdown = (e) => {
  if (!frozen) setFrozen(true);
  drag = [e.clientX, e.clientY];
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove = (e) => {
  if (!drag) return;
  yaw -= (e.clientX - drag[0]) * 0.01; // the canvas is mirrored
  tilt = clamp(tilt + (e.clientY - drag[1]) * 0.01, -1, 1);
  drag = [e.clientX, e.clientY];
};
canvas.onpointerup = canvas.onpointercancel = () => { drag = null; };
// rotation of the view about the nasion, in camera space (y up)
function viewMatrix() {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(tilt), sx = Math.sin(tilt);
  // R = Rx(tilt) * Ry(yaw), column-major
  return new Float32Array([cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy]);
}

function faceDrawable(indices) {
  const vao = gl.createVertexArray(), buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 32, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 32, 20);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  const data = new Float32Array(468 * 8);
  return {
    data,
    upload() { gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW); },
    draw() { gl.bindVertexArray(vao); gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0); gl.bindVertexArray(null); },
  };
}

function floatTexture(unit) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

async function start() {
  if (!gl) throw new Error('WebGL2 در دسترس نیست.');
  const faceShader = program(FACE_VS, FACE_FS), noseShader = program(NOSE_VS, NOSE_FS);
  const video = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, video);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const baseTex = floatTexture(1), origTex = floatTexture(2);
  await Promise.all(Object.keys(NOSES).map(loadNose));

  const vision = await import(`${CDN}/vision_bundle.mjs`);
  const files = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
  const tess = vision.FaceLandmarker.FACE_LANDMARKS_TESSELATION;
  faces = [];
  for (let i = 0; i + 2 < tess.length; i += 3) {
    const f = [...new Set(tess.slice(i, i + 3).flatMap((e) => [e.start, e.end]))];
    if (f.length === 3) faces.push(f);
  }
  // the mesh has holes at the eyes: close them with fans so the person's own eyes show
  const fans = EYES.flatMap((ring) => ring.slice(1, -1).flatMap((v, i) => [ring[0], v, ring[i + 2]]));
  const indices = new Uint16Array([...faces.flat(), ...fans]);
  const before = faceDrawable(indices), after = faceDrawable(indices);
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

  let last = -1, points = null, frame = 0, fps = 0, fpsTime = performance.now(), fpsCount = 0, scene = null, lost = 0;
  const tick = () => {
    requestAnimationFrame(tick);
    const W = source.videoWidth || source.naturalWidth, H = source.videoHeight || source.naturalHeight;
    if (!W) return;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const time = still ? frame : source.currentTime;
    const fresh = !frozen && (time !== last || still) && !(still && scene);
    if (fresh) {
      last = time;
      const lm = landmarker.detectForVideo(source, performance.now()).faceLandmarks[0];
      if (lm) {
        lost = 0;
        const raw = new Float32Array(468 * 3);
        for (let i = 0; i < 468; i++) { raw[i * 3] = lm[i].x * W; raw[i * 3 + 1] = -lm[i].y * H; raw[i * 3 + 2] = -lm[i].z * W; }
        const f = filter(raw, performance.now() / 1000);
        points = Array.from({ length: 468 }, (_, i) => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]]);
      } else if (++lost > 30) { points = null; measure = null; measureCount = 0; scene = null; }
      if (points) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, video);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        scene = build(source, points, W, H, frame++);
      }
    }
    fpsCount++;
    if (performance.now() - fpsTime > 1000) { fps = fpsCount; fpsCount = 0; fpsTime = performance.now(); }
    $('status').textContent = frozen ? 'با انگشت بچرخانید.' : scene ? `${fps} فریم در ثانیه` : 'صورت خود را جلوی دوربین بگیرید.';

    gl.viewport(0, 0, W, H);
    gl.clearColor(0.055, 0.063, 0.078, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!scene) return;
    const view = frozen ? viewMatrix() : new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const split = Math.round(W * (1 - $('split').value / 100)); // the canvas is mirrored on screen
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.useProgram(faceShader.p);
    gl.uniform1i(faceShader.u('uVideo'), 0);
    gl.uniform3fv(faceShader.u('uOrigin'), scene.origin);
    gl.uniformMatrix3fv(faceShader.u('uView'), false, view);
    gl.uniform2f(faceShader.u('uSize'), W, H);
    if (original) { before.draw(); return; }
    if (compare) { gl.enable(gl.SCISSOR_TEST); gl.scissor(split, 0, W - split, H); before.draw(); gl.scissor(0, 0, split, H); }
    after.draw();

    const nose = noses[current], place = placement(nose.meta), u = noseShader.u;
    gl.useProgram(noseShader.p);
    gl.uniform1i(u('uVideo'), 0);
    gl.uniform1i(u('uBase'), 1);
    gl.uniform1i(u('uOrig'), 2);
    gl.uniform3fv(u('uLibNasion'), nose.meta.nasion);
    gl.uniform3fv(u('uScale'), place.scale);
    gl.uniform3fv(u('uNasion'), place.nasion);
    gl.uniform3fv(u('uOrigin'), scene.origin);
    gl.uniformMatrix3fv(u('uPitch'), false, place.pitch);
    gl.uniformMatrix3fv(u('uHead'), false, scene.R.flat());
    gl.uniformMatrix3fv(u('uView'), false, view);
    gl.uniform2f(u('uSize'), W, H);
    gl.uniform2fv(u('uCell'), scene.maps.cell);
    gl.uniform4fv(u('uGrid'), scene.maps.grid);
    gl.uniform1f(u('uSoft'), value('soft') * place.L);
    gl.uniform1f(u('uTop'), nose.top);
    gl.uniform3fv(u('uA'), light.a);
    gl.uniform3fv(u('uBr'), light.b[0]);
    gl.uniform3fv(u('uBg'), light.b[1]);
    gl.uniform3fv(u('uBb'), light.b[2]);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(nose.vao);
    gl.drawElements(gl.TRIANGLES, nose.meta.indices, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
    gl.disable(gl.SCISSOR_TEST);
  };

  // per camera frame: head frame, averaged measurements, height maps, light, both face meshes
  function build(src, p, W, H, n) {
    const R = headFrame(p), origin = p[168];
    const lp = p.map((v) => { const d = sub(v, origin); return [dot(R[0], d), dot(R[1], d), dot(R[2], d)]; });
    remember(lp);
    const N0 = vertexNormals(p);
    if (n % 8 === 0 || !light) fitLight(src, p, N0, W, H);
    const place = placement(noses[current].meta);
    const maps = heightMaps(lp, place);
    for (const [tex, map, unit] of [[baseTex, base, 1], [origTex, orig, 2]]) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, GRID, GRID, 0, gl.RED, gl.FLOAT, map);
    }
    // the face with its old nose pressed down to the membrane
    const moved = lp.map((v, i) => {
      if (!maps.inFootprint(v[0], v[1])) return p[i];
      const s = maps.sample(v[0], v[1]);
      const z = s.inside ? Math.min(v[2], s.z) : v[2];
      return [0, 1, 2].map((d) => origin[d] + R[0][d] * v[0] + R[1][d] * v[1] + R[2][d] * z);
    });
    const N1 = vertexNormals(moved);
    for (let i = 0; i < 468; i++) {
      const uv = [p[i][0] / W, -p[i][1] / H];
      before.data.set([...p[i], ...uv, 1, 1, 1], i * 8);
      const a = shade(N1[i]), b = shade(N0[i]);
      after.data.set([...moved[i], ...uv, ...a.map((c, k) => clamp(c / b[k], 0.3, 2.5))], i * 8);
    }
    before.upload();
    after.upload();
    return { origin, R, maps };
  }
  tick();
}

start().catch((e) => { console.error(e); $('status').textContent = 'خطا: ' + e.message; });

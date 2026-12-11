// Form test: the face mesh taken from the camera as one plain 3D shape, with its nose cut out and a library
// nose stitched into the hole (data from tools/lab/nose_library/stitch_face.py).
const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const NOSES = { man_natural: 'مرد طبیعی', man_fancy: 'مرد فانتزی', woman_natural: 'زن طبیعی', woman_fancy: 'زن فانتزی' };
const $ = (id) => document.getElementById(id);
const canvas = $('view');
const gl = canvas.getContext('webgl2', { antialias: true });

const VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
uniform mat3 uRot;
uniform vec2 uScale;
out vec3 vNormal;
void main() {
  vec3 p = uRot * (aPos - vec3(0.0, -0.45, -0.7));
  vNormal = uRot * aNormal;
  gl_Position = vec4(p.xy * uScale, -p.z * 0.15, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vNormal;
out vec4 color;
void main() {
  vec3 n = normalize(vNormal);
  vec3 light = normalize(vec3(0.45, 0.55, 0.7));
  float shade = 0.28 + 0.72 * max(dot(n, light), 0.0);
  float shine = 0.14 * pow(max(dot(n, normalize(light + vec3(0.0, 0.0, 1.0))), 0.0), 30.0);
  color = vec4(vec3(0.78, 0.72, 0.68) * shade + shine, 1.0);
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
  return p;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const frame = (up, right) => { const y = norm(up); const x = norm(sub(right, y.map((v) => v * dot(right, y)))); return [x, y, cross(x, y)]; };
const toFrame = (f, v) => [dot(f[0], v), dot(f[1], v), dot(f[2], v)];

// A drawable whose vertices (position, normal) are rewritten when the geometry changes.
function drawable(indices) {
  const vao = gl.createVertexArray(), buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, i * 12); }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return {
    set(data) { gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW); },
    draw() { gl.bindVertexArray(vao); gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0); },
  };
}

let current = 'man_natural';
let stitch = null; // the stitched face: triangles, rim landmarks, patch weights and one nose shape per style

async function loadStitch() {
  const meta = await (await fetch('stitch.json')).json();
  const data = new Float32Array(await (await fetch('stitch.bin')).arrayBuffer());
  const n = meta.patch, noses = {};
  let at = n * meta.rim.length;
  for (const id of meta.noses) {
    noses[id] = { lift: data.subarray(at, at + n * 3), amount: data.subarray(at + n * 3, at + n * 4) };
    at += n * 4;
  }
  const mesh = (triangles, count) => {
    const indices = new Uint16Array(triangles.flat());
    return { indices, points: new Float32Array(count * 3), out: new Float32Array(count * 6), shape: drawable(indices) };
  };
  // most weights are zero: keep only the others, as (landmark, weight) pairs per vertex
  const rows = Array.from({ length: n }, (_, k) => meta.rim.flatMap((landmark, j) => {
    const w = data[k * meta.rim.length + j];
    return Math.abs(w) > 1e-4 ? [landmark, w] : [];
  }));
  stitch = { ...meta, noses, rows, joined: mesh(meta.triangles, 468 + n), own: mesh(meta.original, 468) };
}

let face = null;      // smoothed face points in the head's own frame, unit = nasion to subnasale
let headRot = null;   // rows: head right, up, forward in camera space
let frozen = false, original = false, yaw = 0, pitch = 0, dirty = true;

function readFace(lm, W, H) {
  const p = lm.slice(0, 468).map((v) => [v.x * W, -v.y * H, -v.z * W]);
  const nasion = p[168];
  headRot = frame(sub(nasion, p[2]), sub(p[263], p[33]));
  const L = Math.hypot(...sub(nasion, p[2]));
  const local = p.map((v) => toFrame(headRot, sub(v, nasion)).map((c) => c / L));
  face = face ? local.map((v, i) => v.map((c, j) => face[i][j] + 0.3 * (c - face[i][j]))) : local;
  dirty = true;
}

const value = (id) => Number($(id).value) / 100;

// smooth vertex normals; the triangles are wound consistently, outward
function shade(mesh, rimEdge) {
  const { indices, points: p, out } = mesh;
  const N = new Float32Array(p.length);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const i of [a, b, c]) { N[i] += x; N[i + 1] += y; N[i + 2] += z; }
  }
  const unit = (i) => { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; for (let j = 0; j < 3; j++) N[i + j] /= l; };
  for (let i = 0; i < p.length; i += 3) unit(i);
  // vertices on the seam take their normal from the two landmarks they lie between
  for (const [v, a, b, w] of rimEdge) {
    for (let j = 0; j < 3; j++) N[v * 3 + j] = w * N[a * 3 + j] + (1 - w) * N[b * 3 + j];
    unit(v * 3);
  }
  for (let i = 0; i < p.length; i += 3) {
    out.set(p.subarray(i, i + 3), i * 2);
    out.set(N.subarray(i, i + 3), i * 2 + 3);
  }
  mesh.shape.set(out);
}

function build() {
  const mesh = original ? stitch.own : stitch.joined;
  const p = mesh.points;
  face.forEach((v, i) => p.set(v, i * 3));
  if (!original) {
    const { patch, rows } = stitch, nose = stitch.noses[current];
    const size = value('size'), width = value('width'), up = value('up'), forward = value('forward');
    for (let k = 0; k < patch; k++) {
      let x = 0, y = 0, z = 0;
      for (let j = 0, row = rows[k]; j < row.length; j += 2) {
        const v = face[row[j]], w = row[j + 1];
        x += w * v[0]; y += w * v[1]; z += w * v[2];
      }
      // the sliders act fully on the nose and not at all on the seam
      const a = nose.amount[k], grow = 1 + (size - 1) * a;
      p[(468 + k) * 3] = x * grow * (1 + (width - 1) * a);
      p[(468 + k) * 3 + 1] = -0.65 + (y + 0.65) * grow + nose.lift[k * 3 + 1] * size + up * a;
      p[(468 + k) * 3 + 2] = z + nose.lift[k * 3 + 2] * size + forward * a;
    }
  }
  shade(mesh, original ? [] : stitch.rimEdge);
}

for (const [id, name] of Object.entries(NOSES)) {
  const b = Object.assign(document.createElement('button'), { textContent: name, className: id === current ? 'on' : '' });
  b.onclick = () => { current = id; dirty = true; for (const o of $('noses').children) o.classList.toggle('on', o === b); };
  $('noses').append(b);
}
for (const input of document.querySelectorAll('input')) {
  input.value = localStorage.getItem(input.id) ?? input.value;
  const show = () => { input.nextElementSibling.textContent = input.value; localStorage.setItem(input.id, input.value); dirty = true; };
  input.oninput = show;
  show();
}

function setFrozen(on) {
  frozen = on;
  $('freeze').classList.toggle('on', on);
  $('freeze').textContent = on ? 'ادامه‌ی دوربین' : 'ثابت کن';
}
$('freeze').onclick = () => { if (face) { setFrozen(!frozen); yaw = pitch = 0; } };
$('original').onclick = () => { original = !original; dirty = true; $('original').classList.toggle('on', original); };
for (const b of $('views').children) b.onclick = () => { if (!face) return; setFrozen(true); yaw = Number(b.dataset.yaw) * Math.PI / 180; pitch = 0; };
let drag = null;
canvas.onpointerdown = (e) => {
  if (!face) return;
  if (!frozen) { setFrozen(true); yaw = pitch = 0; }
  drag = [e.clientX, e.clientY];
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove = (e) => {
  if (!drag) return;
  yaw -= (e.clientX - drag[0]) * 0.01; // the canvas is mirrored
  pitch = Math.min(1.2, Math.max(-1.2, pitch + (e.clientY - drag[1]) * 0.01));
  drag = [e.clientX, e.clientY];
};
canvas.onpointerup = canvas.onpointercancel = () => { drag = null; };

// column-major rotation from the head frame to the screen
function viewMatrix() {
  if (!frozen) return new Float32Array([0, 1, 2].flatMap((c) => headRot[c]));
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(pitch), sx = Math.sin(pitch);
  return new Float32Array([cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy]);
}

async function start() {
  const shader = program(VS, FS);
  await loadStitch();
  const vision = await import(`${CDN}/vision_bundle.mjs`);
  const files = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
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
  let last = -1, seen = false;
  const tick = () => {
    requestAnimationFrame(tick);
    const W = source.videoWidth || source.width, H = source.videoHeight || source.height;
    const time = still ? 0 : source.currentTime;
    if (!frozen && W && time !== last) {
      last = time;
      const lm = landmarker.detectForVideo(source, performance.now()).faceLandmarks[0];
      seen = !!lm;
      if (lm) readFace(lm, W, H);
    }
    $('status').textContent = frozen ? 'با انگشت بچرخانید.' : seen ? 'سر را بچرخانید، یا «ثابت کن» را بزنید.' : 'صورت خود را جلوی دوربین بگیرید.';
    const w = Math.round(canvas.clientWidth * devicePixelRatio), h = Math.round(canvas.clientHeight * devicePixelRatio);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!face) return;
    if (dirty) { build(); dirty = false; }
    const s = Math.min(0.5, w / h / 1.7);
    gl.useProgram(shader);
    gl.uniformMatrix3fv(gl.getUniformLocation(shader, 'uRot'), false, viewMatrix());
    gl.uniform2f(gl.getUniformLocation(shader, 'uScale'), s * h / w, s);
    gl.enable(gl.DEPTH_TEST);
    (original ? stitch.own : stitch.joined).shape.draw();
  };
  tick();
}

start().catch((e) => { console.error(e); $('status').textContent = 'خطا: ' + e.message; });

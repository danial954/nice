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
layout(location = 2) in float aShade;
uniform mat3 uRot;
uniform vec2 uScale;
out vec3 vNormal;
out float vShade;
void main() {
  vec3 p = uRot * (aPos - vec3(0.0, -0.45, -0.7));
  vNormal = uRot * aNormal;
  vShade = aShade;
  gl_Position = vec4(p.xy * uScale, -p.z * 0.15, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vNormal;
in float vShade;
out vec4 color;
void main() {
  vec3 n = normalize(vNormal);
  vec3 key = normalize(vec3(0.5, 0.6, 0.65));
  vec3 fill = normalize(vec3(-0.7, -0.1, 0.5));
  float wrap = max(dot(n, key) * 0.6 + 0.4, 0.0);
  float sky = 0.5 + 0.5 * n.y;
  float f = max(dot(n, fill), 0.0);
  float rim = pow(1.0 - max(n.z, 0.0), 3.0);
  float shine = 0.16 * pow(max(dot(n, normalize(key + vec3(0.0, 0.0, 1.0))), 0.0), 36.0);
  vec3 base = vec3(0.80, 0.74, 0.70);
  vec3 light = vec3(0.10, 0.11, 0.13) * sky + vec3(1.0, 0.95, 0.9) * wrap * 0.75 + vec3(0.5, 0.6, 0.8) * f * 0.22;
  color = vec4(base * light * vShade + shine + rim * 0.06, 1.0);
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

// A drawable whose vertices (position, normal, shade) are rewritten when the geometry changes.
function drawable(indices) {
  const vao = gl.createVertexArray(), buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 28, i * 12); }
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return {
    set(data) { gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW); },
    draw() { gl.bindVertexArray(vao); gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0); },
  };
}

let current = 'man_natural';
let stitch = null; // the smooth face: triangles, two weight tables (own / stitched) and one nose shape per style

async function loadStitch() {
  const meta = await (await fetch('stitch.json')).json();
  const buf = await (await fetch('stitch.bin')).arrayBuffer();
  const n = meta.vertices;
  let at = 0;
  const read = (Type, count) => { const a = new Type(buf, at, count); at += Math.ceil(a.byteLength / 4) * 4; return a; };
  const indices = read(Uint16Array, meta.indices);
  // sparse weights per vertex: landmark ids and weights, with the start of each vertex's run
  const table = (entries) => {
    const count = read(Uint16Array, n), ids = read(Uint16Array, entries), w = read(Float32Array, entries);
    const start = new Uint32Array(n + 1);
    for (let i = 0; i < n; i++) start[i + 1] = start[i] + count[i];
    return { start, ids, w };
  };
  const own = table(meta.entries[0]), joined = table(meta.entries[1]);
  const ownShade = read(Float32Array, n), noses = {};
  for (const id of meta.noses) noses[id] = { lift: read(Float32Array, n * 3), amount: read(Float32Array, n), shade: read(Float32Array, n) };
  const mesh = () => ({ points: new Float32Array(n * 3), out: new Float32Array(n * 7), shape: drawable(indices) });
  stitch = { n, indices, tables: { own, joined }, ownShade, noses, own: mesh(), joined: mesh() };
}

let face = null;      // smoothed face points in the head's own frame, unit = nasion to subnasale
let headRot = null;   // rows: head right, up, forward in camera space
let frozen = false, original = false, compare = false, yaw = 0, pitch = 0, dirty = true;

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
function shade(mesh, shadow) {
  const { points: p, out } = mesh, indices = stitch.indices;
  const N = new Float32Array(p.length);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const i of [a, b, c]) { N[i] += x; N[i + 1] += y; N[i + 2] += z; }
  }
  for (let i = 0, k = 0; i < p.length; i += 3, k++) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1;
    out.set(p.subarray(i, i + 3), k * 7);
    out[k * 7 + 3] = N[i] / l; out[k * 7 + 4] = N[i + 1] / l; out[k * 7 + 5] = N[i + 2] / l;
    out[k * 7 + 6] = shadow[k];
  }
  mesh.shape.set(out);
}

// every vertex is a fixed mixture of the 468 face points
function mix(mesh, table) {
  const { start, ids, w } = table, p = mesh.points;
  for (let v = 0; v < stitch.n; v++) {
    let x = 0, y = 0, z = 0;
    for (let j = start[v]; j < start[v + 1]; j++) { const q = face[ids[j]], k = w[j]; x += k * q[0]; y += k * q[1]; z += k * q[2]; }
    p[v * 3] = x; p[v * 3 + 1] = y; p[v * 3 + 2] = z;
  }
}

function build() {
  if (original || compare) { mix(stitch.own, stitch.tables.own); shade(stitch.own, stitch.ownShade); }
  if (original) return;
  const mesh = stitch.joined, p = mesh.points, nose = stitch.noses[current];
  mix(mesh, stitch.tables.joined);
  const size = value('size'), width = value('width'), up = value('up'), forward = value('forward');
  for (let k = 0; k < stitch.n; k++) {
    // the sliders act fully on the nose and not at all on the seam
    const a = nose.amount[k], l = nose.lift;
    const grow = 1 + (size - 1) * a;
    p[k * 3] = p[k * 3] * grow * (1 + (width - 1) * a) + l[k * 3] * size;
    p[k * 3 + 1] = -0.65 + (p[k * 3 + 1] + 0.65) * grow + l[k * 3 + 1] * size + up * a;
    p[k * 3 + 2] += l[k * 3 + 2] * size + forward * a;
  }
  shade(mesh, nose.shade);
}

for (const [id, name] of Object.entries(NOSES)) {
  const b = Object.assign(document.createElement('button'), { textContent: name, className: id === current ? 'on' : '' });
  b.onclick = () => { current = id; dirty = true; for (const o of $('noses').children) o.classList.toggle('on', o === b); };
  $('noses').append(b);
}
for (const input of document.querySelectorAll('label input')) {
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
$('original').onclick = () => { original = !original; compare = false; dirty = true; $('original').classList.toggle('on', original); $('compare').classList.remove('on'); $('split').hidden = $('splitLine').hidden = true; };
// before / after: the person's own nose on the right of the screen, the new one on the left
$('compare').onclick = () => {
  compare = !compare; original = false; dirty = true;
  $('compare').classList.toggle('on', compare); $('original').classList.remove('on');
  $('split').hidden = $('splitLine').hidden = !compare;
};
$('split').oninput = () => { $('splitLine').style.left = $('split').value + '%'; };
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
    if (compare) {
      const edge = Math.round(w * (1 - $('split').value / 100)); // the canvas is mirrored on screen
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, edge, h); stitch.own.shape.draw();
      gl.scissor(edge, 0, w - edge, h); stitch.joined.shape.draw();
      gl.disable(gl.SCISSOR_TEST);
    } else (original ? stitch.own : stitch.joined).shape.draw();
  };
  tick();
}

start().catch((e) => { console.error(e); $('status').textContent = 'خطا: ' + e.message; });

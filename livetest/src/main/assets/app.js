// Form test: the face mesh taken from the camera, with the library nose joined onto it, as one plain 3D shape.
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
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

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
const meshes = {};
async function loadMesh(id) {
  const meta = await (await fetch(`${id}_mesh.json`)).json();
  const data = await (await fetch(`${id}_mesh.bin`)).arrayBuffer();
  const raw = new Float32Array(data, 0, meta.vertices * 7);
  const indices = new Uint16Array(data, meta.vertices * 28, meta.indices);
  meshes[id] = { ...meta, raw, shape: drawable(indices), out: new Float32Array(meta.vertices * 6) };
}

let face = null;      // smoothed face points in the head's own frame, unit = nasion to subnasale
let headRot = null;   // rows: head right, up, forward in camera space
let frozen = false, original = false, yaw = 0, pitch = 0, dirty = true;
let triangles = [], neighbours = [], faceShape = null;

function readFace(lm, W, H) {
  const p = lm.slice(0, 468).map((v) => [v.x * W, -v.y * H, -v.z * W]);
  const nasion = p[168];
  headRot = frame(sub(nasion, p[2]), sub(p[263], p[33]));
  const L = Math.hypot(...sub(nasion, p[2]));
  const local = p.map((v) => toFrame(headRot, sub(v, nasion)).map((c) => c / L));
  face = face ? local.map((v, i) => v.map((c, j) => face[i][j] + 0.3 * (c - face[i][j]))) : local;
  dirty = true;
}

// The face without its own nose: depth inside the nose area is stretched smoothly between its surroundings.
function withoutNose() {
  const P = face.map((v) => v.slice());
  const inside = [];
  P.forEach((v, i) => {
    const t = -v[1]; // 0 at the nasion, 1 under the nose
    if (i !== 168 && i !== 6 && t > 0.08 && t < 1.04 && Math.abs(v[0]) < 0.2 + 0.28 * t && v[2] > -0.5) inside.push(i);
  });
  for (let k = 0; k < 80; k++) {
    for (const i of inside) {
      let z = 0;
      for (const j of neighbours[i]) z += P[j][2];
      if (neighbours[i].length) P[i][2] = z / neighbours[i].length;
    }
  }
  return P;
}

function normals(P) {
  const N = P.map(() => [0, 0, 0]);
  for (const t of triangles) {
    const [a, b, c] = t.map((i) => P[i]);
    let n = cross(sub(b, a), sub(c, a));
    if (dot(n, [a[0], a[1] + 0.5, a[2] + 2.5]) < 0) n = n.map((v) => -v); // outward from inside the head
    for (const i of t) for (let j = 0; j < 3; j++) N[i][j] += n[j];
  }
  return N.map(norm);
}

// Front-most face surface at (x, y): depth and normal.
function surface(P, N, near, x, y) {
  let best = null;
  for (const [i, j, k] of near) {
    const a = P[i], b = P[j], c = P[k];
    const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d;
    const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d;
    const w = 1 - u - v;
    if (u < -1e-3 || v < -1e-3 || w < -1e-3) continue;
    const z = u * a[2] + v * b[2] + w * c[2];
    if (!best || z > best.z) best = { z, n: [0, 1, 2].map((m) => u * N[i][m] + v * N[j][m] + w * N[k][m]) };
  }
  return best;
}

const value = (id) => Number($(id).value) / 100;

function build() {
  const P = original ? face : withoutNose();
  const N = normals(P);
  faceShape.set(new Float32Array(P.flatMap((v, i) => [...v, ...N[i]])));
  if (original) return;
  const m = meshes[current];
  const up = sub(m.nasion, m.subnasale), model = frame(up, [1, 0, 0]);
  const k = value('size') / Math.hypot(...up), stretch = [k * value('width'), k, k];
  const near = triangles.filter((t) => t.some((i) => Math.abs(P[i][0]) < 0.9 && P[i][1] > -1.5 && P[i][1] < 0.4));
  for (let i = 0; i < m.vertices; i++) {
    const r = m.raw.subarray(i * 7, i * 7 + 7);
    const p = toFrame(model, sub(r, m.nasion)).map((v, j) => v * stretch[j]);
    let n = norm(toFrame(model, [r[3], r[4], r[5]]).map((v, j) => v / stretch[j]));
    p[1] += value('up');
    p[2] += value('forward');
    // the rim of the new nose lies exactly on the face, so both read as one surface
    const a = smooth(0.02, 0.6, r[6]);
    const s = a < 1 ? surface(P, N, near, p[0], p[1]) : null;
    if (s) {
      p[2] = s.z + 0.006 + a * (p[2] - s.z - 0.006);
      n = norm(n.map((v, j) => s.n[j] + a * (v - s.n[j])));
    }
    m.out.set(p, i * 6);
    m.out.set(n, i * 6 + 3);
  }
  m.shape.set(m.out);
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
  await Promise.all(Object.keys(NOSES).map(loadMesh));
  const vision = await import(`${CDN}/vision_bundle.mjs`);
  const files = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
  const landmarker = await vision.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: 'face_landmarker.task', delegate: 'GPU' }, runningMode: 'VIDEO', numFaces: 1 });
  // the tesselation is a list of edges, three per triangle
  const edges = vision.FaceLandmarker.FACE_LANDMARKS_TESSELATION;
  const links = Array.from({ length: 468 }, () => new Set());
  for (let i = 0; i + 2 < edges.length; i += 3) {
    const t = [...new Set(edges.slice(i, i + 3).flatMap((e) => [e.start, e.end]))];
    if (t.length !== 3) continue;
    triangles.push(t);
    for (const a of t) for (const b of t) if (a !== b) links[a].add(b);
  }
  neighbours = links.map((s) => [...s]);
  faceShape = drawable(new Uint16Array(triangles.flat()));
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
    faceShape.draw();
    if (!original) meshes[current].shape.draw();
  };
  tick();
}

start().catch((e) => { console.error(e); $('status').textContent = 'خطا: ' + e.message; });

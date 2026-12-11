// Form test: the camera, and on it only the library nose as a plain shaded 3D shape. No skin texture.
const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const NOSES = { man_natural: 'مرد طبیعی', man_fancy: 'مرد فانتزی', woman_natural: 'زن طبیعی', woman_fancy: 'زن فانتزی' };
const $ = (id) => document.getElementById(id);
const canvas = $('view');
const gl = canvas.getContext('webgl2', { antialias: true });

const BACK_VS = `#version 300 es
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv.x * 2.0 - 1.0, 1.0 - vUv.y * 2.0, 0.99, 1.0);
}`;
const BACK_FS = `#version 300 es
precision highp float;
uniform sampler2D uVideo;
in vec2 vUv;
out vec4 color;
void main() { color = texture(uVideo, vUv); }`;
const NOSE_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in float aAlpha;
uniform mat3 uRot;
uniform vec3 uOrigin, uAnchor, uStretch;
uniform vec2 uSize;
out vec3 vNormal;
out float vAlpha;
void main() {
  vec3 p = uAnchor + uRot * ((aPos - uOrigin) * uStretch);
  vNormal = uRot * (aNormal / uStretch);
  vAlpha = aAlpha;
  gl_Position = vec4(p.x / uSize.x * 2.0 - 1.0, 1.0 + p.y / uSize.y * 2.0, -(p.z - uAnchor.z) / (uSize.x * 2.0), 1.0);
}`;
const NOSE_FS = `#version 300 es
precision highp float;
uniform float uOpacity;
in vec3 vNormal;
in float vAlpha;
out vec4 color;
void main() {
  vec3 n = normalize(vNormal);
  vec3 light = normalize(vec3(0.45, 0.55, 0.7));
  float shade = 0.28 + 0.72 * max(dot(n, light), 0.0);
  float shine = 0.18 * pow(max(dot(n, normalize(light + vec3(0.0, 0.0, 1.0))), 0.0), 30.0);
  color = vec4(vec3(0.78, 0.72, 0.68) * shade + shine, smoothstep(0.02, 0.35, vAlpha) * uOpacity);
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
const frame = (up, right) => { const y = norm(up); const x = norm(sub(right, y.map((v) => v * dot(right, y)))); return [x, y, cross(x, y)]; };

let current = 'man_natural';
const meshes = {};
async function loadMesh(id) {
  const meta = await (await fetch(`${id}_mesh.json`)).json();
  const data = await (await fetch(`${id}_mesh.bin`)).arrayBuffer();
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data, 0, meta.vertices * 7), gl.STATIC_DRAW);
  [[3, 0], [3, 12], [1, 24]].forEach(([size, offset], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, 28, offset); });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(data, meta.vertices * 28, meta.indices), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  meshes[id] = { ...meta, vao };
}

for (const [id, name] of Object.entries(NOSES)) {
  const b = Object.assign(document.createElement('button'), { textContent: name, className: id === current ? 'on' : '' });
  b.onclick = () => { current = id; for (const o of $('noses').children) o.classList.toggle('on', o === b); };
  $('noses').append(b);
}
const value = (id) => Number($(id).value) / 100;
for (const input of document.querySelectorAll('input')) {
  input.value = localStorage.getItem(input.id) ?? input.value;
  const show = () => { input.nextElementSibling.textContent = input.value; localStorage.setItem(input.id, input.value); };
  input.oninput = show;
  show();
}

function smoothed(p, previous) {
  if (!previous) return p;
  const L = Math.hypot(...sub(p[0], p[1]));
  return p.map((v, i) => {
    const k = Math.min(1, 0.3 + Math.hypot(v[0] - previous[i][0], v[1] - previous[i][1]) / (0.05 * L));
    return v.map((c, j) => previous[i][j] + k * (c - previous[i][j]));
  });
}

async function start() {
  const back = program(BACK_VS, BACK_FS), front = program(NOSE_VS, NOSE_FS);
  const video = gl.createTexture();
  await Promise.all(Object.keys(NOSES).map(loadMesh));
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
  let points = null, last = -1, frames = 0, since = performance.now();
  const tick = () => {
    requestAnimationFrame(tick);
    const W = source.videoWidth || source.width, H = source.videoHeight || source.height;
    const time = still ? performance.now() : source.currentTime;
    if (!W || time === last) return;
    last = time;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const lm = landmarker.detectForVideo(source, performance.now()).faceLandmarks[0];
    // nasion, subnasale, outer eye corners; x right, y up, z to the viewer, in pixels
    points = lm ? smoothed([168, 2, 33, 263].map((i) => [lm[i].x * W, -lm[i].y * H, -lm[i].z * W]), points) : null;
    gl.viewport(0, 0, W, H);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.useProgram(back.p);
    gl.bindTexture(gl.TEXTURE_2D, video);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const m = meshes[current];
    if (points) {
      const [n, s, eyeA, eyeB] = points;
      const world = frame(sub(n, s), sub(eyeB, eyeA)), model = frame(sub(m.nasion, m.subnasale), [1, 0, 0]);
      const rot = new Float32Array(9); // column major: world * model^T
      for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) rot[c * 3 + r] = world[0][r] * model[0][c] + world[1][r] * model[1][c] + world[2][r] * model[2][c];
      const L = Math.hypot(...sub(n, s));
      const scale = value('size') * L / Math.hypot(...sub(m.nasion, m.subnasale));
      const anchor = n.map((v, i) => v + L * (value('up') * world[1][i] + value('forward') * world[2][i]));
      gl.useProgram(front.p);
      gl.uniformMatrix3fv(front.u('uRot'), false, rot);
      gl.uniform3fv(front.u('uOrigin'), m.nasion);
      gl.uniform3fv(front.u('uAnchor'), anchor);
      gl.uniform3f(front.u('uStretch'), scale * value('width'), scale, scale);
      gl.uniform2f(front.u('uSize'), W, H);
      gl.uniform1f(front.u('uOpacity'), value('opacity'));
      gl.bindVertexArray(m.vao);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      // nearest surface into the depth buffer first, then blend just that surface
      gl.colorMask(false, false, false, false);
      gl.drawElements(gl.TRIANGLES, m.indices, gl.UNSIGNED_SHORT, 0);
      gl.colorMask(true, true, true, true);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawElements(gl.TRIANGLES, m.indices, gl.UNSIGNED_SHORT, 0);
    }
    frames++;
    const now = performance.now();
    if (now - since > 500) {
      $('status').textContent = lm ? `${Math.round(frames * 1000 / (now - since))} فریم در ثانیه` : 'صورت خود را جلوی دوربین بگیرید.';
      frames = 0;
      since = now;
    }
  };
  tick();
}

start().catch((e) => { console.error(e); $('status').textContent = 'خطا: ' + e.message; });

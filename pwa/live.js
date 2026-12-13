// Live preview: the nose part of the face mesh is reshaped into the chosen library nose. It is one
// continuous surface textured with the person's own camera pixels; only the change in lighting
// between the old and the new shape is added. Nothing leaves the phone here.
const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';

const BACK_VS = `#version 300 es
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv.x * 2.0 - 1.0, 1.0 - vUv.y * 2.0, 0.99, 1.0);
}`;

const BACK_FS = `#version 300 es
precision highp float;
uniform sampler2D uVideo;
uniform float uMask;
in vec2 vUv;
out vec4 color;
void main() { color = vec4(texture(uVideo, vUv).rgb * (1.0 - uMask), 1.0); }`;

const NOSE_VS = `#version 300 es
in vec3 aPos, aOld, aNew;
in vec2 aFrom;
in float aChanged;
uniform vec2 uSize;
uniform float uDepth;
out vec2 vUv;
out vec3 vOld, vNew;
out float vChanged;
void main() {
  vUv = aFrom / uSize;
  vOld = aOld; vNew = aNew; vChanged = aChanged;
  gl_Position = vec4(aPos.x / uSize.x * 2.0 - 1.0, 1.0 + aPos.y / uSize.y * 2.0, -(aPos.z - uDepth) / (uSize.x * 2.0), 1.0);
}`;

const NOSE_FS = `#version 300 es
precision highp float;
uniform sampler2D uVideo;
uniform vec3 uLight;
uniform float uMask;
in vec2 vUv;
in vec3 vOld, vNew;
in float vChanged;
out vec4 color;
float shade(vec3 n) { return 0.45 + 0.55 * max(dot(normalize(n), uLight), 0.0); }
void main() {
  if (uMask > 0.5) { color = vec4(vec3(step(0.15, vChanged)), 1.0); return; }
  // softened: the camera pixels already carry real light, too much on top looks painted
  float ratio = clamp(mix(1.0, shade(vNew) / shade(vOld), 0.55), 0.86, 1.06);
  // under the tip the face mesh is too coarse to compare lighting
  ratio = mix(ratio, 1.0, smoothstep(0.1, 0.6, -normalize(vNew).y));
  vec3 c = texture(uVideo, vUv).rgb * ratio;
  color = vec4(c, 1.0);
}`;

const SMOOTHING = 8;

let canvas, gl, back, front, landmarker, tessellation, videoTexture, patch, light, lightAge = 0, running = null;
const noses = {};

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const smooth = (a, b, v) => { const t = Math.min(Math.max((v - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

/** Nose coordinates: x sideways, t down from the nasion (0) to the subnasale (1), z forward; in nose lengths. */
function noseFrame(nasion, subnasale, right) {
  const up = sub(nasion, subnasale), L = Math.hypot(...up), Y = norm(up);
  const X = norm(sub(right, Y.map((v) => v * dot(right, Y)))), Z = cross(X, Y);
  return { X, Y, Z, L, to: (p) => { const d = sub(p, nasion); return [dot(d, X) / L, -dot(d, Y) / L, dot(d, Z) / L]; } };
}

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  ['aPos', 'aFrom', 'aOld', 'aNew', 'aChanged'].forEach((name, i) => gl.bindAttribLocation(p, i, name));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const cache = {};
  return { p, u: (name) => (cache[name] ??= gl.getUniformLocation(p, name)) };
}

function texture(unit, mipmaps) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

async function setup(element) {
  if (!gl) {
    canvas = element;
    gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('این مرورگر WebGL2 ندارد.');
    back = program(BACK_VS, BACK_FS);
    front = program(NOSE_VS, NOSE_FS);
    videoTexture = texture(0, true);
  }
  if (!landmarker) {
    const vision = await import(`${CDN}/vision_bundle.mjs`);
    const files = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
    tessellation = vision.FaceLandmarker.FACE_LANDMARKS_TESSELATION;
    landmarker = await vision.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: 'assets/face_landmarker.task', delegate: 'GPU' }, runningMode: 'VIDEO', numFaces: 1 });
  }
}

/** A library nose as a depth map z(x, t) in nose coordinates, plus its half width at the wings. */
function depthMap(meta, data) {
  const v = new Float32Array(data, 0, meta.vertices * 7), tris = new Uint16Array(data, meta.vertices * 28, meta.indices);
  const f = noseFrame(meta.nasion, meta.subnasale, [1, 0, 0]);
  const P = Array.from({ length: meta.vertices }, (_, i) => f.to([v[i * 7], v[i * 7 + 1], v[i * 7 + 2]]));
  const N = 64, X0 = -0.6, X1 = 0.6, T0 = -0.1, T1 = 1.1;
  const grid = new Float32Array(N * N).fill(NaN);
  const gx = (x) => (x - X0) / (X1 - X0) * (N - 1), gt = (t) => (t - T0) / (T1 - T0) * (N - 1);
  for (let k = 0; k < tris.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => { const p = P[tris[k + j]]; return [gx(p[0]), gt(p[1]), p[2]]; });
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(area) < 1e-9) continue;
    for (let y = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]))); y <= Math.min(N - 1, Math.max(a[1], b[1], c[1])); y++)
      for (let x = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]))); x <= Math.min(N - 1, Math.max(a[0], b[0], c[0])); x++) {
        const u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / area;
        const w = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / area;
        if (u < -0.01 || w < -0.01 || u + w > 1.01) continue;
        const z = a[2] + u * (b[2] - a[2]) + w * (c[2] - a[2]);
        if (!(grid[y * N + x] >= z)) grid[y * N + x] = z;
      }
  }
  // empty cells take the average of their filled neighbours, growing outwards
  for (let left = true; left;) {
    left = false;
    const from = grid.slice();
    for (let i = 0; i < N * N; i++) if (Number.isNaN(from[i])) {
      const near = [i % N ? from[i - 1] : NaN, i % N < N - 1 ? from[i + 1] : NaN, from[i - N], from[i + N]].filter(Number.isFinite);
      if (near.length) grid[i] = near.reduce((s, z) => s + z, 0) / near.length; else left = true;
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    const from = grid.slice();
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
      const i = y * N + x;
      grid[i] = (4 * from[i] + 2 * (from[i - 1] + from[i + 1] + from[i - N] + from[i + N]) + from[i - N - 1] + from[i - N + 1] + from[i + N - 1] + from[i + N + 1]) / 16;
    }
  }
  const wings = P.filter((p, i) => v[i * 7 + 6] > 0.5 && p[1] > 0.7 && p[1] < 0.95).map((p) => Math.abs(p[0])).sort((a, b) => a - b);
  const at = (x, t) => {
    const u = Math.min(Math.max(gx(x), 0), N - 1.001), w = Math.min(Math.max(gt(t), 0), N - 1.001);
    const i = (w | 0) * N + (u | 0), a = u % 1, b = w % 1;
    return mix(mix(grid[i], grid[i + 1], a), mix(grid[i + N], grid[i + N + 1], a), b);
  };
  return { at, wing: wings[Math.floor(wings.length * 0.97)] };
}

function nose(id) {
  if (!(id in noses)) {
    noses[id] = null; // loading
    Promise.all([
      fetch(`assets/noselib/${id}_mesh.json`).then((r) => r.json()),
      fetch(`assets/noselib/${id}_mesh.bin`).then((r) => r.arrayBuffer()),
    ]).then(([meta, data]) => { noses[id] = depthMap(meta, data); })
      .catch((e) => { console.error(e); delete noses[id]; });
  }
  return noses[id];
}

/** The face points for this frame (x right, y up, z to the viewer; pixels), smoothed against jitter. */
function pose(lm, W, H, previous) {
  const p = lm.map((q) => [q.x * W, -q.y * H, -q.z * W]);
  if (!previous) return p;
  const L = Math.hypot(...sub(p[168], p[2]));
  return p.map((v, i) => {
    const k = Math.min(1, 0.3 + Math.hypot(v[0] - previous[i][0], v[1] - previous[i][1]) / (0.05 * L));
    return v.map((c, j) => previous[i][j] + k * (c - previous[i][j]));
  });
}

function vertexNormals(P, tris, count) {
  const n = new Float32Array(count * 3);
  for (let k = 0; k < tris.length; k += 3) {
    const a = P[tris[k]], b = P[tris[k + 1]], c = P[tris[k + 2]];
    const f = cross(sub(b, a), sub(c, a));
    for (let j = 0; j < 3; j++) for (let d = 0; d < 3; d++) n[tris[k + j] * 3 + d] += f[d];
  }
  return Array.from({ length: count }, (_, i) => norm([n[i * 3], n[i * 3 + 1], n[i * 3 + 2]]));
}

/** Once: the triangles around the nose, with one winding, each split into 16 smaller ones. */
function buildPatch(points, f) {
  const faces = [];
  for (let i = 0; i + 2 < tessellation.length; i += 3) faces.push([...new Set(tessellation.slice(i, i + 3).flatMap((e) => [e.start, e.end]))]);
  // give neighbouring triangles the same winding (a shared edge runs in opposite directions)
  const edges = new Map();
  faces.forEach((t, i) => t.forEach((a, j) => { const key = [a, t[(j + 1) % 3]].sort((x, y) => x - y).join(); (edges.get(key) || edges.set(key, []).get(key)).push(i); }));
  const runs = (t, a, b) => t[(t.indexOf(a) + 1) % 3] === b;
  const done = new Set();
  for (let seed = 0; seed < faces.length; seed++) {
    if (done.has(seed)) continue;
    done.add(seed);
    const queue = [seed];
    while (queue.length) {
      const t = faces[queue.pop()];
      for (let j = 0; j < 3; j++) {
        const a = t[j], b = t[(j + 1) % 3];
        for (const o of edges.get([a, b].sort((x, y) => x - y).join())) if (!done.has(o)) {
          if (runs(faces[o], a, b)) faces[o].reverse();
          done.add(o);
          queue.push(o);
        }
      }
    }
  }
  let facing = 0;
  for (const [a, b, c] of faces) facing += dot(cross(sub(points[b], points[a]), sub(points[c], points[a])), f.Z);
  if (facing < 0) faces.forEach((t) => t.reverse());
  const local = points.map(f.to);
  const near = faces.filter((t) => t.some((i) => { const [x, y, z] = local[i]; return Math.abs(x) < 0.95 && y > -0.2 && y < 1.3 && z > -0.5; }));
  const S = 4, vertices = [], index = new Map(), tris = [];
  for (const face of near) {
    const id = (i, j) => {
      const weights = [[face[0], S - i - j], [face[1], i], [face[2], j]].filter((w) => w[1] > 0);
      const key = weights.slice().sort((a, b) => a[0] - b[0]).map((w) => w.join(':')).join();
      if (!index.has(key)) { index.set(key, vertices.length); vertices.push(weights.map(([v, w]) => [v, w / S])); }
      return index.get(key);
    };
    for (let i = 0; i < S; i++) for (let j = 0; j < S - i; j++) {
      tris.push(id(i, j), id(i + 1, j), id(i, j + 1));
      if (i + j < S - 1) tris.push(id(i + 1, j), id(i + 1, j + 1), id(i, j + 1));
    }
  }
  const linked = vertices.map(() => new Set());
  for (let k = 0; k < tris.length; k += 3) for (let j = 0; j < 3; j++) { const a = tris[k + j], b = tris[k + (j + 1) % 3]; linked[a].add(b); linked[b].add(a); }
  const neighbours = linked.map((set) => [...set]);
  const vao = gl.createVertexArray(), buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  [[3, 0], [2, 3], [3, 5], [3, 8], [1, 11]].forEach(([size, offset], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, 48, offset * 4); });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(tris), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { faces, vertices, tris, neighbours, vao, buffer, data: new Float32Array(vertices.length * 12) };
}

/** The smooth face surface around the nose, as it is and reshaped into `target`. */
function reshape(points, f, target, strength) {
  const normals = vertexNormals(points, patch.faces.flat(), points.length);
  // curved subdivision: pull each new point towards the tangent planes of its corners
  const old = patch.vertices.map((weights) => {
    const flat = [0, 0, 0];
    for (const [v, w] of weights) for (let d = 0; d < 3; d++) flat[d] += w * points[v][d];
    const out = flat.slice();
    for (const [v, w] of weights) {
      const off = dot(sub(flat, points[v]), normals[v]);
      for (let d = 0; d < 3; d++) out[d] -= 0.7 * w * off * normals[v][d];
    }
    return out;
  });
  const wing = Math.min(Math.max([129, 358, 64, 294].reduce((s, i) => s + Math.abs(f.to(points[i])[0]), 0) / 4, 0.25), 0.6);
  const toWing = Math.min(Math.max(target.wing / wing, 0.82), 1.06);
  const changed = new Float32Array(old.length);
  let shift = old.map((p, i) => {
    const [x, t, z] = f.to(p);
    const across = Math.abs(x) / (wing * mix(0.55, 1, smooth(0.45, 0.85, t)));
    // width: a slimmer bridge, the wings as wide as the library nose's
    const width = (mix(0.88, toWing, smooth(0.65, 0.9, t)) - 1) * (1 - smooth(1.1, 2.0, across)) * smooth(0, 0.3, t) * (1 - smooth(0.98, 1.18, t));
    // depth: the library nose's profile and cross-section
    const core = (1 - smooth(0.65, 1.4, across)) * smooth(0, 0.25, t) * (1 - smooth(0.82, 1.08, t));
    const depth = core * Math.min(Math.max(target.at(x * target.wing / wing, t) - z, -0.22), 0.22);
    const dx = x * width * strength * f.L, dz = depth * strength * f.L;
    changed[i] = strength * Math.max(core, Math.min(1, Math.abs(width) * 10));
    return [0, 1, 2].map((d) => dx * f.X[d] + dz * f.Z[d]);
  });
  // even out sharp steps in the movement: they fold the surface and leave spots
  for (let pass = 0; pass < SMOOTHING; pass++) {
    shift = shift.map((v, i) => {
      const near = patch.neighbours[i];
      if (!near.length) return v;
      return v.map((c, d) => 0.4 * c + 0.6 * near.reduce((s, j) => s + shift[j][d], 0) / near.length);
    });
  }
  const moved = old.map((p, i) => p.map((c, d) => c + shift[i][d]));
  return { old, moved, changed };
}

function render(source, W, H, points, id, mask) {
  gl.viewport(0, 0, W, H);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, videoTexture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.disable(gl.DEPTH_TEST);
  gl.bindVertexArray(null);
  gl.useProgram(back.p);
  gl.uniform1i(back.u('uVideo'), 0);
  gl.uniform1f(back.u('uMask'), mask ? 1 : 0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const target = id && nose(id);
  if (!points || !target) return { strength: 0, L: 1 };
  const f = noseFrame(points[168], points[2], sub(points[263], points[33]));
  const L = Math.hypot(points[2][0] - points[168][0], points[2][1] - points[168][1]);
  // how far the head is turned sideways: the effect fades out towards profile
  const strength = 1 - smooth(0.6, 0.8, Math.abs(f.Z[0]));
  if (strength <= 0) return { strength, L };
  patch ??= buildPatch(points, f);
  const { old, moved, changed } = reshape(points, f, target, strength);
  const before = vertexNormals(old, patch.tris, old.length), after = vertexNormals(moved, patch.tris, old.length);
  const data = patch.data;
  for (let i = 0; i < old.length; i++) data.set([...moved[i], old[i][0], -old[i][1], ...before[i], ...after[i], changed[i]], i * 12);
  // light from the side of the brighter cheek, slightly from above
  const cheek = (i) => { const px = new Uint8Array(4); gl.readPixels(Math.min(Math.max(points[i][0] | 0, 0), W - 1), Math.min(Math.max((H + points[i][1]) | 0, 0), H - 1), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return px[0] + px[1] + px[2]; };
  // reading pixels back stalls the GPU, and the light changes slowly: only now and then
  if (lightAge++ % 15 === 0) {
    const a = cheek(205), b = cheek(425);
    light = norm([Math.min(Math.max(2.5 * (b - a) / (a + b + 1), -0.65), 0.65), 0.5, 0.65]);
  }
  gl.useProgram(front.p);
  gl.uniform1i(front.u('uVideo'), 0);
  gl.uniform2f(front.u('uSize'), W, H);
  gl.uniform1f(front.u('uDepth'), points[168][2]);
  gl.uniform3fv(front.u('uLight'), light);
  gl.uniform1f(front.u('uMask'), mask ? 1 : 0);
  gl.bindVertexArray(patch.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, patch.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.drawElements(gl.TRIANGLES, patch.tris.length, gl.UNSIGNED_SHORT, 0);
  gl.bindVertexArray(null);
  return { strength, L };
}

/**
 * Starts the live preview on `element`. getId() names the chosen nose. `still` (an image) replaces
 * the camera, for testing. onStatus({ face, turned, fps }) is called about twice a second.
 */
export async function startLive(element, getId, onStatus, still) {
  stopLive();
  lightAge = 0;
  const session = (running = { points: null, frames: 0, since: performance.now() });
  await setup(element);
  let source = still;
  if (!still) {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    if (running !== session) return stream.getTracks().forEach((t) => t.stop());
    session.stream = stream;
    source = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream });
    await source.play();
  }
  if (running !== session) return;
  session.source = source;
  let last = -1, lm = null;
  const tick = () => {
    if (running !== session) return;
    const W = source.videoWidth || source.width, H = source.videoHeight || source.height;
    const time = still ? performance.now() : source.currentTime;
    if (W && time !== last) { // only new camera frames
      last = time;
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      lm = landmarker.detectForVideo(source, performance.now()).faceLandmarks[0];
      session.points = lm ? pose(lm, W, H, session.points) : null;
      const drawn = render(source, W, H, session.points, getId(), false);
      session.frames++;
      const now = performance.now();
      if (now - session.since > 500) {
        onStatus({ face: !!lm, turned: !!lm && drawn.strength < 0.5, fps: Math.round(session.frames * 1000 / (now - session.since)) });
        session.frames = 0;
        session.since = now;
      }
    }
    requestAnimationFrame(tick);
  };
  tick();
}

export function stopLive() {
  running?.stream?.getTracks().forEach((t) => t.stop());
  running = null;
}

/**
 * The frame on screen, mirrored as the person sees it: the untouched photo, the preview, and the
 * mask of the changed area (what the image model may retouch). Null when no face is being edited.
 */
export function capture(getId) {
  const session = running;
  if (!session?.points) return null;
  const W = canvas.width, H = canvas.height;
  const mirrored = (image) => {
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const x = c.getContext('2d', { willReadFrequently: true });
    x.setTransform(-1, 0, 0, 1, W, 0);
    x.drawImage(image, 0, 0, W, H);
    return c;
  };
  const photo = mirrored(session.source);
  const drawn = render(session.source, W, H, session.points, getId(), false);
  if (drawn.strength < 0.5) return null;
  const preview = mirrored(canvas);
  render(session.source, W, H, session.points, getId(), true);
  const data = mirrored(canvas).getContext('2d').getImageData(0, 0, W, H).data;
  const mask = new Float32Array(W * H);
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let i = 0; i < mask.length; i++) if (data[i * 4] > 127) {
    mask[i] = 1;
    const x = i % W, y = (i / W) | 0;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const side = Math.min(Math.round(Math.max(x1 - x0, y1 - y0) * 2.2), W, H);
  const crop = {
    side,
    x: Math.round(Math.min(Math.max((x0 + x1) / 2 - side / 2, 0), W - side)),
    y: Math.round(Math.min(Math.max((y0 + y1) / 2 - side / 2, 0), H - side)),
  };
  // turned: true makes the image model receive the preview as it is (it is already shaded)
  return { photo, edit: { preview, box: { x: 0, y: 0, w: W, h: H }, mask, crop, L: drawn.L, turned: true, live: true } };
}

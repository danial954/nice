// Geometry of the nose library: port of :face:geometry/library (LibraryFitter, RbfField, FieldWarp).
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function solveSpd(a, n, b, m) {
  const l = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = a[i * n + j];
    for (let k = 0; k < j; k++) s -= l[i * n + k] * l[j * n + k];
    l[i * n + j] = i === j ? Math.sqrt(s) : s / l[j * n + j];
  }
  const x = Float64Array.from(b);
  for (let c = 0; c < m; c++) {
    for (let i = 0; i < n; i++) {
      let s = x[i * m + c];
      for (let k = 0; k < i; k++) s -= l[i * n + k] * x[k * m + c];
      x[i * m + c] = s / l[i * n + i];
    }
    for (let i = n - 1; i >= 0; i--) {
      let s = x[i * m + c];
      for (let k = i + 1; k < n; k++) s -= l[k * n + i] * x[k * m + c];
      x[i * m + c] = s / l[i * n + i];
    }
  }
  return x;
}

function rbf(points, moves, sigma, lambda) {
  const n = points.length, k = new Float64Array(n * n), rhs = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) k[i * n + j] = Math.exp(-(dist(points[i], points[j]) ** 2) / sigma ** 2);
    k[i * n + i] += lambda;
    rhs[i * 2] = moves[i].x;
    rhs[i * 2 + 1] = moves[i].y;
  }
  const w = solveSpd(k, n, rhs, 2);
  return (x, y) => {
    let sx = 0, sy = 0;
    for (let i = 0; i < n; i++) {
      const q = ((x - points[i].x) ** 2 + (y - points[i].y) ** 2) / sigma ** 2;
      if (q > 20) continue;
      const g = Math.exp(-q);
      sx += g * w[i * 2];
      sy += g * w[i * 2 + 1];
    }
    return { x: sx, y: sy };
  };
}

/** Warps ImageData of the region [box] by the field (inverse mapping on a coarse grid). */
export function warp(src, box, field) {
  const w = src.width, h = src.height, G = 4;
  const gw = Math.floor((w - 1) / G) + 2, gh = Math.floor((h - 1) / G) + 2;
  const gx = new Float32Array(gw * gh), gy = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const d = field(box.x + i * G, box.y + j * G);
    gx[j * gw + i] = d.x;
    gy[j * gw + i] = d.y;
  }
  const at = (g, x, y) => {
    const fx = Math.min(Math.max(x / G, 0), gw - 1.001), fy = Math.min(Math.max(y / G, 0), gh - 1.001);
    const i = fx | 0, j = fy | 0, tx = fx - i, ty = fy - j;
    const a = g[j * gw + i] * (1 - tx) + g[j * gw + i + 1] * tx;
    const b = g[(j + 1) * gw + i] * (1 - tx) + g[(j + 1) * gw + i + 1] * tx;
    return a * (1 - ty) + b * ty;
  };
  const out = new ImageData(w, h), s = src.data, o = out.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sx = x, sy = y;
    for (let k = 0; k < 12; k++) {
      const dx = at(gx, sx, sy), dy = at(gy, sx, sy);
      sx = x - dx;
      sy = y - dy;
    }
    const cx = Math.min(Math.max(sx, 0), w - 1), cy = Math.min(Math.max(sy, 0), h - 1);
    const x0 = cx | 0, y0 = cy | 0, x1 = Math.min(x0 + 1, w - 1), y1 = Math.min(y0 + 1, h - 1);
    const tx = cx - x0, ty = cy - y0, p = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) {
      const top = s[(y0 * w + x0) * 4 + c] * (1 - tx) + s[(y0 * w + x1) * 4 + c] * tx;
      const bot = s[(y1 * w + x0) * 4 + c] * (1 - tx) + s[(y1 * w + x1) * 4 + c] * tx;
      o[p + c] = top * (1 - ty) + bot * ty;
    }
    o[p + 3] = 255;
  }
  return out;
}

function resample(line, count) {
  const s = [0];
  for (let i = 1; i < line.length; i++) s.push(s[i - 1] + dist(line[i], line[i - 1]));
  const total = s[s.length - 1];
  let j = 0;
  return Array.from({ length: count }, (_, k) => {
    const at = (total * k) / (count - 1);
    while (j < line.length - 2 && s[j + 1] < at) j++;
    const seg = s[j + 1] - s[j], t = seg > 0 ? Math.min(Math.max((at - s[j]) / seg, 0), 1) : 0;
    return { x: line[j].x + t * (line[j + 1].x - line[j].x), y: line[j].y + t * (line[j + 1].y - line[j].y) };
  });
}

function clipBox(x0, y0, x1, y1, W, H) {
  const x = Math.max(0, x0 | 0), y = Math.max(0, y0 | 0);
  return { x, y, w: Math.min(W, x1 | 0) - x, h: Math.min(H, y1 | 0) - y };
}

/** chain: the face outline, one point per image row; iN, iS: rows (indices) of nasion and subnasale. */
export function fitProfile(chain, iN, iS, facing, nose, W, H) {
  const arc = chain.slice(iN, iS + 1);
  if (arc.length < 12) return null;
  const n = arc[0], s = arc[arc.length - 1], chord = dist(n, s);
  let nx = (s.y - n.y) / chord, ny = -(s.x - n.x) / chord;
  if (nx * facing < 0) { nx = -nx; ny = -ny; }
  let tip = 0, best = -1e18;
  arc.forEach((p, i) => {
    const d = (p.x - n.x) * nx + (p.y - n.y) * ny;
    if (d > best) { best = d; tip = i; }
  });
  if (tip < 1 || tip > arc.length - 2) return null;
  const L = dist(arc[tip], n);
  const join = (a, b) => a.concat(b.slice(1));
  const src = join(resample(arc.slice(0, tip + 1), 24), resample(arc.slice(tip), 24));
  const side = nose.outline.map(([z, y]) => ({ x: facing * z, y: -y }));
  const a0 = side[0], a1 = side[side.length - 1];
  const sx = a1.x - a0.x, sy = a1.y - a0.y, vx = s.x - n.x, vy = s.y - n.y, l2 = sx * sx + sy * sy;
  const re = (vx * sx + vy * sy) / l2, im = (vy * sx - vx * sy) / l2;
  const tx = n.x - (re * a0.x - im * a0.y), ty = n.y - (im * a0.x + re * a0.y);
  const placed = side.map((p) => ({ x: re * p.x - im * p.y + tx, y: im * p.x + re * p.y + ty }));
  const target = join(resample(placed.slice(0, nose.tipIndex + 1), 24), resample(placed.slice(nose.tipIndex), 24));
  const points = src.slice(), moves = src.map((p, i) => ({ x: target[i].x - p.x, y: target[i].y - p.y }));
  const anchor = (p) => { points.push(p); moves.push({ x: 0, y: 0 }); };
  for (let i = 0; i < src.length; i += 3) {
    for (const k of [0.35, 0.7, 1.1]) anchor({ x: src[i].x - facing * k * L, y: src[i].y });
    anchor({ x: src[i].x + facing * 0.9 * L, y: src[i].y });
  }
  for (const k of [0.25, 0.5]) { // the forehead above the nasion stays
    if (chain[iN - Math.round(k * L)]) anchor(chain[iN - Math.round(k * L)]);
  }
  // the upper lip and the skin under the nose stay put: dense anchors on the outline below subnasale
  for (let k = 0.06; k <= 0.9; k += 0.06) {
    const q = chain[iS + Math.round(k * L)];
    if (!q) break;
    anchor(q);
    anchor({ x: q.x - facing * 0.12 * L, y: q.y });
  }
  const free = rbf(points, moves, 0.32 * L, 2e-3);
  // below the subnasale the face is not touched at all: the displacement fades out over 0.12 nose lengths
  const ux = (s.x - n.x) / chord, uy = (s.y - n.y) / chord;
  const field = (x, y) => {
    const t = ((x - s.x) * ux + (y - s.y) * uy) / L, d = free(x, y);
    const w = t <= 0 ? 1 : t >= 0.12 ? 0 : (1 - t / 0.12) ** 2 * (1 + 2 * t / 0.12);
    return { x: d.x * w, y: d.y * w };
  };
  const cx = (n.x + s.x + arc[tip].x) / 3, cy = (n.y + s.y + arc[tip].y) / 3;
  const box = clipBox(cx - 2.6 * L, cy - 2.6 * L, cx + 2.6 * L, cy + 2.6 * L, W, H);
  const p = nose.pixelsPerUnit, ox = nose.side.originX, oy = nose.side.originY;
  const map = [re * facing / p, im * facing / p, -im / p, re / p,
    tx - re * facing * ox / p + im * oy / p, ty - im * facing * ox / p - re * oy / p]; // canvas a b c d e f
  const silhouette = chain.map((q) => { const d = field(q.x, q.y); return { x: q.x + d.x, y: q.y + d.y }; });
  return { field, box, map, side: true, mirrored: facing < 0, L, cover: null, silhouette, facing, roll: 0, floor: { x: s.x, y: s.y, ux, uy, limit: 0.05 * L } };
}

const EDGE = [[188, 412], [236, 456], [198, 420], [131, 360], [49, 279], [129, 358]];
const BASE = [129, 358, 98, 327, 97, 326, 2, 60, 290, 240, 460, 64, 294, 219, 439, 166, 392, 59, 289, 45, 275, 4, 1];

/** lm: MediaPipe landmarks in pixels. */
export function fitFront(lm, nose, W, H) {
  const n = lm[168], s = lm[2], L = dist(n, s);
  const ax = (s.x - n.x) / L, ay = (s.y - n.y) / L, px = ay, py = -ax;
  const scale = L / (nose.nasionY - nose.subnasaleY);
  const width = (t) => {
    const T = nose.halfWidthT, w = nose.halfWidth;
    for (let i = 1; i < T.length; i++) if (t <= T[i]) return w[i - 1] + ((t - T[i - 1]) / (T[i] - T[i - 1])) * (w[i] - w[i - 1]);
    return w[w.length - 1];
  };
  const points = [], moves = [];
  for (const [l, r] of EDGE) for (const [idx, sign] of [[l, -1], [r, 1]]) {
    const p = lm[idx];
    const along = (p.x - n.x) * ax + (p.y - n.y) * ay, across = (p.x - n.x) * px + (p.y - n.y) * py;
    const delta = sign * width(Math.min(Math.max(1 - along / L, 0), 1)) * scale - across;
    points.push(p);
    moves.push({ x: px * delta, y: py * delta });
  }
  const anchor = (side, up) => {
    points.push({ x: s.x + (px * side - ax * up) * L, y: s.y + (py * side - ay * up) * L });
    moves.push({ x: 0, y: 0 });
  };
  for (const off of [0.9, 1.4]) for (const k of [-1, 1]) for (const up of [-0.5, -0.2, 0.2, 0.5, 0.9]) anchor(k * off, up);
  anchor(0, 1.3); anchor(0, -0.45); anchor(-0.3, -0.45); anchor(0.3, -0.45);
  const field = rbf(points, moves, 0.28 * L, 0.05);
  const cx = (n.x + s.x) / 2;
  const box = clipBox(cx - 1.7 * L, s.y - 1.5 * L, cx + 1.7 * L, s.y + 0.8 * L, W, H);
  const k = scale / nose.pixelsPerUnit, ox = nose.front.originX * k, oy = nose.front.originY * k, up = nose.subnasaleY * scale;
  const map = [px * k, py * k, ax * k, ay * k, s.x - px * ox - ax * oy + ax * up, s.y - py * ox - ay * oy + ay * up];
  const cover = BASE.map((i) => { const d = field(lm[i].x, lm[i].y); return { x: lm[i].x + d.x, y: lm[i].y + d.y }; });
  return { field, box, map, side: false, mirrored: false, L, cover, silhouette: null, roll: Math.atan2(py, px) };
}

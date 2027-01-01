// The nose the user wishes for: moves the points of the 3D nose by the sliders of nose_live/forms.json. The same sums as wishes.py and forms.py in
// tools/lab/nose_lens (form.test.mjs compares them); no graphics here.
// Centimetres on the head: x to the side, y up (tip 0, root about 4), z forward (tip 4).
const STEP = 0.25, LOW = -3; // heights at which frame.cheeks gives the depth of the face beside the nose
const VALUES = 8; // numbers for each point: x, y down, z, normal, opening, share

const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const bell = (v, m, s) => Math.exp(-(((v - m) / s) ** 2));
const beside = (cheeks, y) => { const at = Math.min(cheeks.length - 1, Math.max(0, (y - LOW) / STEP)), i = Math.min(cheeks.length - 2, Math.floor(at)); return cheeks[i] + (cheeks[i + 1] - cheeks[i]) * (at - i); };
const grip = (x, y, over) => Math.exp(-((x / (2 - 0.55 * ss(1, 4, y))) ** 4)) * ss(-0.1, 0.6, over) * ss(-2.1, -1.1, y) * ss(5, 3.6, y);
const sideGrip = (x, y) => Math.exp(-((x / (2.7 - ss(1, 3.4, y))) ** 4)) * ss(-2.1, -1, y) * ss(5, 3.4, y);

/** Slider values -> degrees the tip turns up and the amounts of forms.py. */
export function amounts(wish, sliders) {
  const a = { turn: 0, big: 0, tall: 0, forward: 0, hump: 0, sink: 0, bridge: 0, tip: 0, alae: 0 };
  for (const [name, v] of Object.entries(wish)) {
    const s = sliders[name];
    if (!s) throw new Error(`no slider ${name}`);
    a.turn += (s.turn || 0) * v;
    for (const [k, by] of Object.entries((v > 0 ? s.more : s.less) || {})) {
      if (!(k in a)) throw new Error(`no amount ${k}`);
      a[k] += by * Math.abs(v);
    }
  }
  return a;
}

/** One point, in cm, with the amounts a. frame: see Frame.data() in wishes.py. */
const TOP = 4; // cm: height of the root, from which the nose is stretched upright; as in forms.py
export function moved([x, y, z], a, { cheeks, lip: [y0, z0], slope }) {
  if (a.turn) {
    const w = ss(z0 - 0.15, z0 + 0.45, z) * ss(2.3, 0.3, y) * ss(y0 - 0.5, y0 + 0.02, y) * Math.sqrt(grip(x, y, z - beside(cheeks, y))) * (1 - 0.45 * ss(0.55, 1.15, Math.abs(x)));
    y += Math.max(z - z0, 0) * (Math.tan((slope + a.turn) * Math.PI / 180) - Math.tan(slope * Math.PI / 180)) * w;
  }
  const w = grip(x, y, z - beside(cheeks, y)), v = sideGrip(x, y), ball = bell(y, 0.1, 0.8) * ss(1.7, 3.3, z);
  const wide = a.alae * bell(y, -0.2, 1.3) * ss(4.1, 2.6, z) + a.bridge * bell(y, 2, 1.5) + a.tip * ball;
  return [
    x + v * x * (wide > 0 ? 0.55 * Math.tanh(wide / 0.55) : wide) + a.big * x * v * (1 - 0.6 * Math.min(Math.abs(wide), 1)),
    y + a.big * (y - 2.6) * 0.8 * w - a.tall * Math.max(TOP - y, 0) * w,
    z + w * (a.hump * bell(y, 2.2, 1.1) + a.forward * bell(y, 0, 1.2) - a.sink * bell(y, 1.9, 1) + a.tip * 0.18 * ball) + a.big * (z - 1.6) * w,
  ];
}

/** Sum of the crossed edges of the triangles at every point, as directions. */
function normals(points, triangles, each) {
  const n = new Float32Array(points.length / each * 3);
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]], p = a * each, q = b * each, r = c * each;
    const ux = points[q] - points[p], uy = points[q + 1] - points[p + 1], uz = points[q + 2] - points[p + 2], vx = points[r] - points[p], vy = points[r + 1] - points[p + 1], vz = points[r + 2] - points[p + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const i of [a, b, c]) { n[i * 3] += x; n[i * 3 + 1] += y; n[i * 3 + 2] += z; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.max(Math.hypot(n[i], n[i + 1], n[i + 2]), 1e-12); n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}

/** Points and normals after a move. The normals change by as much as those of the triangles do: the given ones are finer than the triangles. */
function dressed(from, out, triangles, flat, sign) {
  const now = normals(out, triangles, VALUES);
  for (let i = 0, j = 0; i < out.length; i += VALUES, j += 3) {
    const n = [0, 1, 2].map((c) => from[i + 3 + c] + (now[j + c] - flat[j + c]) * sign), l = Math.max(Math.hypot(...n), 1e-12);
    out[i + 3] = n[0] / l; out[i + 4] = n[1] / l; out[i + 5] = n[2] / l;
  }
  return out;
}

export class Form {
  /** mesh: readMesh() of drawn.js; frame: Frame.data() of wishes.py; sliders: of forms.json. */
  constructor(mesh, frame, sliders) {
    Object.assign(this, { mesh, frame, sliders, flat: normals(mesh.points, mesh.triangles, VALUES) });
    const p = mesh.points;
    let same = 0;
    for (let i = 0; i < this.flat.length / 3; i++) same += Math.sign(this.flat[i * 3] * p[i * VALUES + 3] + this.flat[i * 3 + 1] * p[i * VALUES + 4] + this.flat[i * 3 + 2] * p[i * VALUES + 5]);
    this.sign = Math.sign(same) || 1; // which way round the corners of the triangles go
  }

  /** Another ready-made nose on the same triangles (models.py). moves: Int16Array, three for every point, in `step`; slope: of its underside. The sliders act on it. */
  model(moves, step, slope) {
    const { mesh, frame, sliders, flat, sign } = this, out = mesh.points.slice();
    if (moves.length !== out.length / VALUES * 3) throw new Error('nose of another mesh');
    for (let i = 0, j = 0; i < out.length; i += VALUES, j += 3) for (let c = 0; c < 3; c++) out[i + c] += moves[j + c] * step;
    return new Form({ ...mesh, points: dressed(mesh.points, out, mesh.triangles, flat, sign) }, { ...frame, slope }, sliders);
  }

  /** The points of the mesh with the wished nose, in the layout of mesh.points. */
  points(wish) {
    const { k, foot, down, ahead } = this.frame, from = this.mesh.points, a = amounts(wish, this.sliders), out = from.slice();
    if (!Object.values(a).some(Boolean)) return out;
    for (let i = 0; i < out.length; i += VALUES) {
      const c = [from[i] * k, (-from[i + 1] - foot) * k + down, from[i + 2] * k + ahead], q = moved(c, a, this.frame);
      out[i] += (q[0] - c[0]) / k; out[i + 1] -= (q[1] - c[1]) / k; out[i + 2] += (q[2] - c[2]) / k;
    }
    return dressed(from, out, this.mesh.triangles, this.flat, this.sign);
  }
}

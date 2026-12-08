"""Nose re-shading experiment (front view): warp the nose to a target shape, remove the old
shading and apply the shading of the target shape.

Usage (from the repository root, lab venv):
  python -I tools/lab/nose_relight/relight.py <front.jpg> <out_dir>

Pipeline
  1. Face Landmarker (478 points, z in pixel units) -> dense height map h of the face
     (piecewise-linear over the tessellation, smoothed) -> per-pixel normals.
  2. Lighting: 2nd-order spherical harmonics fitted to the skin (constant albedo per channel).
  3. Target nose: a smooth displacement field (dx, dy, dh) in nose-aligned coordinates
     (narrower dorsum and base, refined and slightly rotated tip, more projection).
     Inverted by fixed-point iteration -> source map s(p) and target height map.
  4. Outputs, composited onto the original only inside the nose region:
       warp  : I(s)                                  (C1-style: pixels only move)
       ratio : I(s) * S_tgt / S_cur(s)               (old shading divided out, new one applied)
       freq  : base(s) * S_tgt * detail(s)           (only fine skin detail kept from the photo;
                                                       base = heavily blurred albedo)
Writes sheet.jpg and the diagnostic maps to <out_dir>. Faces: never commit the outputs.
"""
import os
import sys

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks.python import BaseOptions, vision
from PIL import Image, ImageOps

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
LANDMARKER = os.path.join(REPO, "face", "engine", "src", "main", "assets", "face_landmarker.task")

NASION, SUBNASALE, PRONASALE = 168, 2, 1
ALAR = [48, 64, 98, 129, 278, 294, 327, 358]
EYE_INNER = (133, 362)

# Target presets (fractions of nose length L or half alar width hw). Front view only.
PRESETS = {
    "natural": dict(dorsum=0.10, base=0.10, tip_narrow=0.12, rot=0.020, proj=0.03, ridge=0.02),
    "fancy": dict(dorsum=0.20, base=0.18, tip_narrow=0.22, rot=0.045, proj=0.06, ridge=0.04),
}


def landmarks(img):
    opts = vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=LANDMARKER), num_faces=1)
    with vision.FaceLandmarker.create_from_options(opts) as det:
        res = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(img)))
    h, w = img.shape[:2]
    return np.array([[p.x * w, p.y * h, -p.z * w] for p in res.face_landmarks[0]])  # z: towards camera


def triangles():
    edges = {}
    for c in vision.FaceLandmarksConnections.FACE_LANDMARKS_TESSELATION:
        edges.setdefault(c.start, set()).add(c.end)
        edges.setdefault(c.end, set()).add(c.start)
    tris = set()
    for a, nb in edges.items():
        for b in nb:
            for c in nb & edges[b]:
                tris.add(tuple(sorted((a, b, c))))
    return np.array(sorted(tris))


def rasterize(pts, tris, shape):
    """Linear interpolation of pts[:,2] over the triangles; NaN outside."""
    out = np.full(shape, np.nan, np.float32)
    for t in tris:
        p = pts[t]
        x0, y0 = np.floor(p[:, :2].min(0)).astype(int)
        x1, y1 = np.ceil(p[:, :2].max(0)).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0)
        x1, y1 = min(x1, shape[1] - 1), min(y1, shape[0] - 1)
        if x1 < x0 or y1 < y0:
            continue
        ys, xs = np.mgrid[y0:y1 + 1, x0:x1 + 1].astype(np.float32)
        (ax, ay), (bx, by), (cx, cy) = p[:, :2]
        d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(d) < 1e-6:
            continue
        l1 = ((by - cy) * (xs - cx) + (cx - bx) * (ys - cy)) / d
        l2 = ((cy - ay) * (xs - cx) + (ax - cx) * (ys - cy)) / d
        l3 = 1 - l1 - l2
        m = (l1 >= -1e-4) & (l2 >= -1e-4) & (l3 >= -1e-4)
        z = l1 * p[0, 2] + l2 * p[1, 2] + l3 * p[2, 2]
        out[ys[m].astype(int), xs[m].astype(int)] = z[m]
    return out


def fill_and_smooth(h, sigma):
    valid = ~np.isnan(h)
    hv = np.where(valid, h, 0).astype(np.float32)
    k = (0, 0)
    num = cv2.GaussianBlur(hv, k, sigma)
    den = cv2.GaussianBlur(valid.astype(np.float32), k, sigma)
    sm = num / np.maximum(den, 1e-4)
    return np.where(valid, sm, np.nan), valid


def normals(h):
    hz = np.nan_to_num(h)
    gx = cv2.Sobel(hz, cv2.CV_32F, 1, 0, ksize=3) / 8
    gy = cv2.Sobel(hz, cv2.CV_32F, 0, 1, ksize=3) / 8
    n = np.dstack([-gx, -gy, np.ones_like(gx)])
    return n / np.linalg.norm(n, axis=2, keepdims=True)


def sh_basis(n):
    x, y, z = n[..., 0], n[..., 1], n[..., 2]
    return np.stack([np.ones_like(x), x, y, z, x * y, x * z, y * z, x * x - y * y, 3 * z * z - 1], -1)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def band(x, a, b, soft):
    return smoothstep(a - soft, a, x) * (1 - smoothstep(b, b + soft, x))


class NoseFrame:
    """Nose-aligned coordinates: t = 0 at the nasion, 1 at the subnasale; u = lateral / hw."""

    def __init__(self, lm):
        self.n, self.s = lm[NASION, :2], lm[SUBNASALE, :2]
        self.axis = self.s - self.n
        self.L = np.linalg.norm(self.axis)
        self.dir = self.axis / self.L
        self.perp = np.array([-self.dir[1], self.dir[0]])
        lat = (lm[ALAR, :2] - self.n) @ self.perp
        self.hw = (lat.max() - lat.min()) / 2
        self.mid = (lat.max() + lat.min()) / 2  # lateral offset of the alar centre (yaw)

    def coords(self, xs, ys):
        rel = np.dstack([xs - self.n[0], ys - self.n[1]])
        t = rel @ self.dir / self.L
        lat = rel @ self.perp
        u = (lat - self.mid * smoothstep(0.3, 0.9, t)) / self.hw
        return t, u, lat


def displacement(frame, xs, ys, p):
    """(dx, dy, dh) in pixels for source pixels (xs, ys)."""
    t, u, lat = frame.coords(xs, ys)
    L, hw = frame.L, frame.hw
    au = np.abs(u)

    def prof(v):  # |displacement| profile: grows to the edge (v = 1), then decays to 0 at v = 2
        return np.where(v < 1, v, 1 - smoothstep(1.0, 2.0, v))

    dw = 0.6  # dorsum half-width / hw
    d_mag = (p["dorsum"] * band(t, 0.2, 0.62, 0.25) * dw * prof(au / dw)
             + p["base"] * band(t, 0.72, 0.98, 0.2) * prof(au)
             + p["tip_narrow"] * band(t, 0.7, 0.92, 0.15) * 0.5 * prof(au / 0.5))
    d_mag *= 1 - smoothstep(0.95, 1.2, t)
    d_lat = -np.sign(u) * hw * d_mag
    # tip lobule: a local bump (centre near the pronasale), not a band across the face
    tip = np.exp(-(((t - 0.84) / 0.13) ** 2) - (u / 0.55) ** 2)
    lift = np.exp(-(((t - 0.82) / 0.18) ** 2) - (u / 1.0) ** 2)
    d_axis = -p["rot"] * L * lift
    dx = d_lat * frame.perp[0] + d_axis * frame.dir[0]
    dy = d_lat * frame.perp[1] + d_axis * frame.dir[1]
    ridge = np.exp(-(u / 0.35) ** 2) * band(t, 0.2, 0.65, 0.2)
    dh = p["proj"] * L * tip + p["ridge"] * L * ridge
    return dx.astype(np.float32), dy.astype(np.float32), dh.astype(np.float32)


def invert(dx, dy, iters=25):
    hgt, wid = dx.shape
    ys, xs = np.mgrid[0:hgt, 0:wid].astype(np.float32)
    sx, sy = xs.copy(), ys.copy()
    for _ in range(iters):
        sx = xs - cv2.remap(dx, sx, sy, cv2.INTER_LINEAR)
        sy = ys - cv2.remap(dy, sx, sy, cv2.INTER_LINEAR)
    return sx, sy


def skin_mask(lm, shape, valid, erode=None):
    """Face skin for the light fit: `valid` minus eyes, brows and lips, eroded by `erode` px
    (default 1.2 % of the image's long side; relight3d passes 0.087 nose lengths)."""
    m = valid.astype(np.uint8)
    C = vision.FaceLandmarksConnections
    for group in (C.FACE_LANDMARKS_LEFT_EYE, C.FACE_LANDMARKS_RIGHT_EYE, C.FACE_LANDMARKS_LEFT_EYEBROW,
                  C.FACE_LANDMARKS_RIGHT_EYEBROW, C.FACE_LANDMARKS_LIPS):
        idx = sorted({c.start for c in group} | {c.end for c in group})
        hull = cv2.convexHull(lm[idx, :2].astype(np.int32))
        cv2.fillConvexPoly(m, hull, 0)
    ero = int(max(shape) * 0.012) if erode is None else int(erode)
    m = cv2.erode(m, np.ones((ero, ero), np.uint8))
    return m.astype(bool)


def main(path, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    img = np.asarray(ImageOps.exif_transpose(Image.open(path)).convert("RGB"))
    I = img.astype(np.float32) / 255.0
    lin = I ** 2.2  # shading is multiplicative in linear light
    hgt, wid = I.shape[:2]
    lm = landmarks(img)
    frame = NoseFrame(lm)
    tris = triangles()

    sigma = frame.hw * 0.12
    h_raw = rasterize(lm, tris, (hgt, wid))
    h_cur, valid = fill_and_smooth(h_raw, sigma)

    # lighting fit on the skin (low-passed image, constant albedo per channel)
    skin = skin_mask(lm, (hgt, wid), valid)
    lum = lin.mean(2)
    B = sh_basis(normals(h_cur))
    blur = cv2.GaussianBlur(lin, (0, 0), 2.0)
    coef = []
    sel = skin & (lum > 0.02)
    for c in range(3):
        A, b = B[sel], blur[..., c][sel]
        x = np.linalg.lstsq(A, b, rcond=None)[0]
        r = np.abs(A @ x - b)
        keep = r < np.percentile(r, 85)
        x = np.linalg.lstsq(A[keep], b[keep], rcond=None)[0]
        coef.append(x)
    coef = np.array(coef).T  # 9 x 3

    def shade(h):
        s = sh_basis(normals(h)) @ coef
        return np.clip(s, 1e-3, None)

    S_cur = shade(h_cur)
    albedo = lin / S_cur
    # nostrils / dark openings: not shading, keep them from the photo as they are
    loc = cv2.GaussianBlur(lum, (0, 0), frame.hw * 0.6)
    t, u, _ = frame.coords(*np.meshgrid(np.arange(wid, dtype=np.float32), np.arange(hgt, dtype=np.float32)))
    lower = band(t, 0.8, 1.05, 0.05) * (1 - smoothstep(1.0, 1.4, np.abs(u)))
    nostril = (lum < 0.45 * loc) & (lower > 0.5)
    nostril = cv2.GaussianBlur(cv2.dilate(nostril.astype(np.uint8), np.ones((3, 3))).astype(np.float32),
                               (0, 0), 1.5)

    detail = lin / np.maximum(cv2.GaussianBlur(lin, (0, 0), frame.hw * 0.05), 1e-4)
    detail = np.clip(detail, 0.8, 1.25)
    base = cv2.GaussianBlur(albedo, (0, 0), frame.hw * 0.9)

    u_lim = 0.7 + 1.3 * smoothstep(0.3, 0.75, t)
    region = band(t, 0.2, 1.1, 0.15) * (1 - smoothstep(u_lim, u_lim + 0.5, np.abs(u)))
    region = cv2.GaussianBlur(region.astype(np.float32), (0, 0), frame.hw * 0.1)[..., None]

    ys, xs = np.mgrid[0:hgt, 0:wid].astype(np.float32)
    rows = []
    maps = {}
    for name, p in PRESETS.items():
        dx, dy, dh = displacement(frame, xs, ys, p)
        sx, sy = invert(dx, dy)
        rm = lambda a: cv2.remap(a.astype(np.float32), sx, sy, cv2.INTER_LINEAR)  # noqa: E731
        h_tgt = cv2.remap(np.nan_to_num(h_cur), sx, sy, cv2.INTER_LINEAR) + rm(dh)
        h_tgt = np.where(valid, h_tgt, np.nan)
        S_tgt = shade(h_tgt)
        warp = rm(lin)
        ratio = rm(albedo) * S_tgt
        freq = rm(base) * S_tgt * rm(detail)
        nos = rm(nostril)[..., None]
        ratio = nos * warp + (1 - nos) * ratio
        freq = nos * warp + (1 - nos) * freq
        outs = [lin] + [region * o + (1 - region) * lin for o in (warp, ratio, freq)]
        rows.append([np.clip(o, 0, 1) ** (1 / 2.2) for o in outs])
        maps[name] = S_tgt

    # crop around the nose, 2x up
    cx, cy = (frame.n + frame.s) / 2
    half = int(frame.L * 0.95)
    x0, x1 = int(cx - half), int(cx + half)
    y0, y1 = int(cy - half * 1.05), int(cy + half * 0.95)

    def crop(a):
        a = np.clip(a[y0:y1, x0:x1], 0, 1)
        if a.ndim == 2:
            a = np.dstack([a] * 3)
        a = (a * 255).astype(np.uint8)
        return cv2.resize(a, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)

    def label(a, text):
        a = a.copy()
        cv2.putText(a, text, (8, 26), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 0), 2, cv2.LINE_AA)
        return a

    names = ["original", "warp only", "ratio", "freq"]
    sheet = [np.hstack([label(crop(o), f"{pn}: {n}") for o, n in zip(r, names)]) for pn, r in zip(PRESETS, rows)]
    smax = max(S_cur[valid].max(), 1e-3)
    diag = np.hstack([
        label(crop(S_cur / smax), "shading now"),
        label(crop(maps["fancy"] / smax), "shading fancy"),
        label(crop(albedo / max(np.percentile(albedo[valid], 99), 1e-3)) ** 1, "photo / shading"),
        label(crop(base / max(np.percentile(base[valid], 99), 1e-3)), "base colour"),
    ])
    sheet.append(diag)
    sheet = np.vstack(sheet)
    Image.fromarray(sheet).save(os.path.join(out_dir, "sheet.jpg"), quality=92)
    print("L", round(frame.L, 1), "hw", round(frame.hw, 1), "sh", np.round(coef[:4, 1], 3))


if __name__ == "__main__":
    main(*sys.argv[1:3])

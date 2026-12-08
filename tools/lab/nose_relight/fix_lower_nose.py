"""Repairs the lower nose of the subdivided MediaPipe canonical mesh.

The canonical mesh opens the nostrils towards the side and the front, so the ala shows a deep
hollow in profile and in front view. This script
  1. closes hollows narrower than ~6 mm as seen from the side and from the front (grey-scale
     morphological closing of height maps; only the visible surface is moved, outwards), and
  2. carves new nostrils into the underside (facing down, as on a real nose).

Usage (lab venv):  python -I fix_lower_nose.py <basis.npz> <out.npy>
  basis.npz: verts (N,3) Blender canonical axes (x lateral, -y towards the camera, z up), quads.
"""
import sys

import cv2
import numpy as np


def vertex_normals(P, quads):
    fn = np.cross(P[quads[:, 2]] - P[quads[:, 0]], P[quads[:, 3]] - P[quads[:, 1]])
    vn = np.zeros_like(P)
    for k in range(4):
        np.add.at(vn, quads[:, k], fn)
    vn /= np.linalg.norm(vn, axis=1, keepdims=True) + 1e-12
    return -vn if vn[np.argmin(P[:, 1]), 1] > 0 else vn


def close_from(P, N, d, region, radius=0.003, grid=0.0002):
    d = d / np.linalg.norm(d)
    e1 = np.cross(d, [0, 0, 1.0])
    if np.linalg.norm(e1) < 1e-6:
        e1 = np.cross(d, [1.0, 0, 0])
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(d, e1)
    sel = region & ((N @ d) > -0.3)
    Q = P[sel]
    a, b, h = Q @ e1, Q @ e2, Q @ d
    ia = ((a - a.min()) / grid).astype(int) + 20
    ib = ((b - b.min()) / grid).astype(int) + 20
    H = np.full((ib.max() + 21, ia.max() + 21), -np.inf)
    np.maximum.at(H, (ib, ia), h)
    lo = h.min() - 0.01
    Hf = np.where(np.isfinite(H), H, lo).astype(np.float32)
    Hf = cv2.dilate(Hf, np.ones((3, 3), np.uint8))  # fill the gaps between vertices
    r = int(radius / grid)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
    Hc = cv2.erode(cv2.dilate(Hf, k), k)
    tgt = Hc[ib, ia]
    vis = h >= Hf[ib, ia] - 0.0004  # the visible surface only
    lift = np.where(vis, np.maximum(tgt - h, 0), 0)
    out = P.copy()
    out[np.where(sel)[0]] += lift[:, None] * d
    return out, lift.max()


def smooth_moved(P0, P, nbr_idx, cnt, iters=8):
    moved = (np.linalg.norm(P - P0, axis=1) > 1e-6).astype(float)
    w = moved
    mx = nbr_idx.shape[1]
    for _ in range(4):
        w = 0.5 * w + 0.5 * (w[nbr_idx].sum(1) - w * (mx - cnt[:, 0])) / cnt[:, 0]
    for _ in range(iters):
        avg = (P[nbr_idx].sum(1) - P * (mx - cnt)) / cnt
        P = P + (avg - P) * (0.5 * w)[:, None]
    return P


def neighbours(quads, n):
    nb = [set() for _ in range(n)]
    for q in quads:
        for i in range(4):
            a, b = q[i], q[(i + 1) % 4]
            nb[a].add(b)
            nb[b].add(a)
    mx = max(len(s) for s in nb)
    idx = np.array([list(s) + [i] * (mx - len(s)) for i, s in enumerate(nb)])
    return idx, np.array([len(s) for s in nb])[:, None]


def carve_nostrils(P, N, depth=0.0035):
    """Downward-facing nostrils: teardrop ellipses on the underside, lifted (+z) into the lobule."""
    under = N[:, 2] < -0.5
    x, y, z = P.T
    # columella front and alar base on the underside, to place the ellipses
    lob = under & (np.abs(x) < 0.02) & (z < -0.008)
    y_front, y_back = y[lob].min(), np.percentile(y[lob], 85)
    out = P.copy()
    for s in (-1, 1):
        cx, cy = s * 0.0068, y_front + 0.55 * (y_back - y_front)
        ang = np.radians(-s * 22)  # long axes converge towards the tip
        dx, dy = x - cx, y - cy
        u = dx * np.cos(ang) - dy * np.sin(ang)
        v = dx * np.sin(ang) + dy * np.cos(ang)
        r2 = (u / 0.0033) ** 2 + (v / 0.0056) ** 2
        prof = np.clip(1 - r2, 0, 1) ** 0.6
        out[:, 2] += np.where(under, depth * prof, 0)
    return out


def main(src, dst):
    d = np.load(src)
    P0, quads = d["verts"].astype(np.float64), d["quads"]
    idx, cnt = neighbours(quads, len(P0))
    x, y, z = P0.T
    lower = (np.abs(x) < 0.026) & (z > -0.028) & (z < 0.002) & (y < -0.040)
    P = P0.copy()
    for s in (-1, 1):
        side = lower & (s * x > 0.003) & (y < -0.046)
        for d_ in ([s, 0, 0], [s, -1, 0], [0, -1, -0.3]):
            N = vertex_normals(P, quads)
            P, m = close_from(P, N, np.array(d_, float), side)
            print("pass", s, d_, "max lift mm", round(m * 1000, 2))
    P = smooth_moved(P0, P, idx, cnt)
    N = vertex_normals(P, quads)
    if "--carve" in sys.argv:
        P = carve_nostrils(P, N)
    P = smooth_moved(P0, P, idx, cnt, iters=3)
    np.save(dst, P)
    print("max change mm", round(np.linalg.norm(P - P0, axis=1).max() * 1000, 2))


if __name__ == "__main__":
    main(*sys.argv[1:3])

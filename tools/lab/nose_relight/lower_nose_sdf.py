"""Replaces the lower nose of the subdivided canonical mesh with a clean anatomical shape.

The MediaPipe canonical mesh opens the nostrils towards the side and the front, which shows
as a hollow on the ala (front and profile). Here the lower nose is an implicit surface:
tip lobule + two alae + columella (smooth union) minus two nostrils that open downwards.
Template vertices of the lower nose are moved radially (from a point inside the lobule) onto
that surface, blended into the original mesh towards the dorsum, cheeks and lip.

Usage (lab venv):  python -I lower_nose_sdf.py <basis.npz> <out.npy>
Axes: Blender canonical (metres; x lateral, -y towards the camera, z up).
"""
import sys

import numpy as np


def rot_z(a):
    c, s = np.cos(a), np.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1.0]])


def ellipsoid(p, c, r, R=np.eye(3)):
    q = (p - c) @ R  # into the ellipsoid frame
    k = np.linalg.norm(q / r, axis=-1)
    return (k - 1) * r.min()


def capsule(p, a, b, r):
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[..., None] * ab), axis=-1) - r


def smin(a, b, k):
    return -k * np.logaddexp(-a / k, -b / k)


def smax(a, b, k):
    return -smin(-a, -b, k)


# shape parameters (metres) — first guesses on the canonical proportions, to be calibrated
LOBULE = dict(c=(0, -0.0655, -0.0120), r=(0.0080, 0.0092, 0.0072))
ALA = dict(c=(0.0138, -0.0525, -0.0138), r=(0.0052, 0.0082, 0.0056), yaw=28)
COLUMELLA = dict(a=(0, -0.0700, -0.0165), b=(0, -0.0590, -0.0200), r=0.0028)
NOSTRIL = dict(c=(0.0066, -0.0612, -0.0212), r=(0.0031, 0.0056, 0.0042), yaw=22)
BLEND = 0.0028


def sdf(p):
    d = ellipsoid(p, np.array(LOBULE["c"]), np.array(LOBULE["r"]))
    for s in (-1, 1):
        c = np.array(ALA["c"]) * [s, 1, 1]
        d = smin(d, ellipsoid(p, c, np.array(ALA["r"]), rot_z(np.radians(s * ALA["yaw"]))), BLEND)
    d = smin(d, capsule(p, np.array(COLUMELLA["a"]), np.array(COLUMELLA["b"]), COLUMELLA["r"]), 0.0015)
    for s in (-1, 1):
        c = np.array(NOSTRIL["c"]) * [s, 1, 1]
        d = smax(d, -ellipsoid(p, c, np.array(NOSTRIL["r"]), rot_z(np.radians(-s * NOSTRIL["yaw"]))), 0.0008)
    return d


def project(P, O, tmax=0.04, iters=40):
    d = P - O
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    lo, hi = np.zeros(len(P)), np.full(len(P), tmax)
    for _ in range(iters):
        mid = (lo + hi) / 2
        inside = sdf(O + mid[:, None] * d) < 0
        lo = np.where(inside, mid, lo)
        hi = np.where(inside, hi, mid)
    return O + ((lo + hi) / 2)[:, None] * d


def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def main(src, dst):
    d = np.load(src)
    P0 = d["verts"].astype(np.float64)
    x, y, z = P0.T
    O = np.array([0, -0.0585, -0.0120])
    # blend weight: full on the lower nose, fading towards the dorsum, cheeks and lip
    w = ((1 - ss(-0.006, 0.001, z)) * ss(-0.030, -0.024, z) * (1 - ss(0.019, 0.025, np.abs(x)))
         * (1 - ss(-0.050, -0.044, y)))
    sel = w > 0
    Pt = P0.copy()
    Pt[sel] = project(P0[sel], O)
    # keep the lip and cheek: never pull a point inwards by more than it is inside the shape
    dist = np.linalg.norm(Pt - P0, axis=1)
    w = w * (1 - ss(0.004, 0.007, dist))  # rays that land far away (lip, cheek) keep the original
    P = P0 + (Pt - P0) * w[:, None]
    np.save(dst, P)
    print("moved", sel.sum(), "max mm", round(np.linalg.norm(P - P0, axis=1).max() * 1000, 2))


if __name__ == "__main__":
    main(*sys.argv[1:3])

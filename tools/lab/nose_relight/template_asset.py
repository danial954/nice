"""Converts mpfb_face.npz (mpfb_template.py) into the app asset nose_template.bin, and reads it back.

Usage (repo root, lab venv):
  python -I tools/lab/nose_relight/template_asset.py <mpfb_face.npz> [<out.bin>]
  (default out: face/engine/src/main/assets/nose_template.bin)

What goes into the asset
  - only the surface seen from outside: triangles whose three vertices are visible (`vis`);
    vertices used by no such triangle are dropped and the rest renumbered;
  - template space = image-like axes: x right (subject's left), y down, z towards the camera,
    metres (relight3d.to_img of the Blender axes);
  - the 468 Face Landmarker points, with a flag: False where the landmark ray went into a hole
    (eye opening, mouth) and hit an inner surface, i.e. no visible template vertex within
    CANON_OK_MM. The fit leaves those points out;
  - the side outline of the nose for profile photos: the template seen from its side (facing
    +1: forward = +z, down = +y), rasterised at SIDE_RES, its outline from the nasion over the
    tip to the subnasale (the short way, Prn = farthest point in front of N-Sn), resampled by
    arc length to ARC_POINTS points per half and joined (2 * ARC_POINTS - 1 points, metres).
    For facing -1 the app negates the forward coordinate.

Format (little-endian), version 2
  bytes 0..3  "NTPL"
  u32 version, u32 vertexCount, u32 triangleCount, u32 landmarkCount
  f32[vertexCount * 3]    vertices
  u16[triangleCount * 3]  triangles (vertex indices; vertexCount < 65536)
  f32[landmarkCount * 3]  landmarks
  u8[landmarkCount]       landmark usable (0 / 1)
  u32 sideCount, f32[sideCount * 2] side outline (forward, down)
"""
import os
import struct
import sys

import numpy as np

MAGIC, VERSION = b"NTPL", 2
CANON_OK_MM = 1.5
SIDE_RES = 0.0002  # metres per raster pixel
ARC_POINTS = 16
NASION, SUBNASALE = 168, 2
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
DEFAULT_OUT = os.path.join(REPO, "face", "engine", "src", "main", "assets", "nose_template.bin")


def to_img(p):
    return np.stack([p[..., 0], -p[..., 2], -p[..., 1]], -1)


def convert(npz):
    d = np.load(npz)
    V, T, C, vis = d["verts"].astype(np.float64), d["tris"], d["canon"].astype(np.float64), d["vis"]
    T = T[vis[T].all(1)]
    used = np.zeros(len(V), bool)
    used[T.ravel()] = True
    remap = np.full(len(V), -1)
    remap[used] = np.arange(used.sum())
    V, T = V[used], remap[T]
    assert len(V) < 65536
    # landmark usable: a kept (visible) vertex close by
    ok = np.zeros(len(C), bool)
    for i, c in enumerate(C):
        ok[i] = np.sqrt(((V - c) ** 2).sum(1).min()) * 1000 < CANON_OK_MM
    V, C = to_img(V), to_img(C)
    return V.astype(np.float32), T.astype(np.uint16), C.astype(np.float32), ok, side_outline(V, T, C)


def side_outline(V, T, C):
    import cv2

    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import relight3d as R3
    import relight_profile as RP

    Q = np.stack([V[:, 2], V[:, 1], V[:, 0]], -1)  # forward, down, towards the camera (facing +1)
    lo = Q[:, :2].min(0) - 0.005
    q = np.c_[(Q[:, :2] - lo) / SIDE_RES, Q[:, 2] / SIDE_RES]
    shp = tuple(int(v) + 20 for v in q[:, :2].max(0)[::-1])
    nq = R3.vertex_normals(q, T)
    _, cov = R3.splat(q, np.ones((len(q), 1)), shp, nq[:, 2] > -0.2, 4.0)
    cnts, _ = cv2.findContours(cov.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    tc = max(cnts, key=cv2.contourArea)[:, 0, :].astype(float)
    cq = (np.stack([C[:, 2], C[:, 1]], -1) - lo) / SIDE_RES
    jN = int(np.argmin(np.linalg.norm(tc - cq[NASION], axis=1)))
    jS = int(np.argmin(np.linalg.norm(tc - cq[SUBNASALE], axis=1)))
    up, dn, _ = RP.nose_arcs(tc, jN, jS, 1.0, n=ARC_POINTS)
    return (np.vstack([up, dn[1:]]) * SIDE_RES + lo).astype(np.float32)


def write(path, V, T, C, ok, side):
    with open(path, "wb") as f:
        f.write(MAGIC)
        f.write(struct.pack("<4I", VERSION, len(V), len(T), len(C)))
        f.write(V.astype("<f4").tobytes())
        f.write(T.astype("<u2").tobytes())
        f.write(C.astype("<f4").tobytes())
        f.write(ok.astype(np.uint8).tobytes())
        f.write(struct.pack("<I", len(side)))
        f.write(side.astype("<f4").tobytes())


def read(path):
    """Returns (verts, tris, canon, canon_ok, side) in template space."""
    b = open(path, "rb").read()
    assert b[:4] == MAGIC
    ver, nv, nt, nc = struct.unpack_from("<4I", b, 4)
    assert ver == VERSION
    o = 20
    V = np.frombuffer(b, "<f4", nv * 3, o).reshape(nv, 3)
    o += nv * 12
    T = np.frombuffer(b, "<u2", nt * 3, o).reshape(nt, 3).astype(np.int64)
    o += nt * 6
    C = np.frombuffer(b, "<f4", nc * 3, o).reshape(nc, 3)
    o += nc * 12
    ok = np.frombuffer(b, np.uint8, nc, o).astype(bool)
    o += nc
    (ns,) = struct.unpack_from("<I", b, o)
    side = np.frombuffer(b, "<f4", ns * 2, o + 4).reshape(ns, 2)
    assert o + 4 + ns * 8 == len(b)
    return V.astype(np.float64), T, C.astype(np.float64), ok, side.astype(np.float64)


if __name__ == "__main__":
    out = sys.argv[2] if len(sys.argv) > 2 else DEFAULT_OUT
    V, T, C, ok, side = convert(sys.argv[1])
    write(out, V, T, C, ok, side)
    print(out, "verts", len(V), "tris", len(T), "landmarks usable", int(ok.sum()), "of", len(C),
          "bytes", os.path.getsize(out))
    print("unusable landmarks:", np.where(~ok)[0].tolist())

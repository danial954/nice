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
    CANON_OK_MM. The fit leaves those points out.

Format (little-endian), version 1
  bytes 0..3  "NTPL"
  u32 version, u32 vertexCount, u32 triangleCount, u32 landmarkCount
  f32[vertexCount * 3]    vertices
  u16[triangleCount * 3]  triangles (vertex indices; vertexCount < 65536)
  f32[landmarkCount * 3]  landmarks
  u8[landmarkCount]       landmark usable (0 / 1)
"""
import os
import struct
import sys

import numpy as np

MAGIC, VERSION = b"NTPL", 1
CANON_OK_MM = 1.5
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
    return to_img(V).astype(np.float32), T.astype(np.uint16), to_img(C).astype(np.float32), ok


def write(path, V, T, C, ok):
    with open(path, "wb") as f:
        f.write(MAGIC)
        f.write(struct.pack("<4I", VERSION, len(V), len(T), len(C)))
        f.write(V.astype("<f4").tobytes())
        f.write(T.astype("<u2").tobytes())
        f.write(C.astype("<f4").tobytes())
        f.write(ok.astype(np.uint8).tobytes())


def read(path):
    """Returns (verts, tris, canon, canon_ok) in template space."""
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
    assert o + nc == len(b)
    return V.astype(np.float64), T, C.astype(np.float64), ok


if __name__ == "__main__":
    out = sys.argv[2] if len(sys.argv) > 2 else DEFAULT_OUT
    V, T, C, ok = convert(sys.argv[1])
    write(out, V, T, C, ok)
    print(out, "verts", len(V), "tris", len(T), "landmarks usable", int(ok.sum()), "of", len(C),
          "bytes", os.path.getsize(out))
    print("unusable landmarks:", np.where(~ok)[0].tolist())

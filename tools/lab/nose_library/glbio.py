"""Minimal GLB reader (positions, normals, triangle indices) for the nose library."""
import json
import struct

import numpy as np


def load_glb(path):
    b = open(path, "rb").read()
    n = struct.unpack("<I", b[12:16])[0]
    js = json.loads(b[20:20 + n])
    off = 20 + n
    bl = struct.unpack("<I", b[off:off + 4])[0]
    blob = b[off + 8:off + 8 + bl]
    prim = js["meshes"][0]["primitives"][0]

    def acc(i, dt, k):
        a = js["accessors"][i]
        v = js["bufferViews"][a["bufferView"]]
        o = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(blob, dt, a["count"] * k, o).reshape(-1, k) if k > 1 else np.frombuffer(blob, dt, a["count"], o)

    V = acc(prim["attributes"]["POSITION"], np.float32, 3).astype(np.float64)
    N = acc(prim["attributes"]["NORMAL"], np.float32, 3).astype(np.float64)
    T = acc(prim["indices"], np.uint32, 1).reshape(-1, 3).astype(np.int64)
    return V, N, T

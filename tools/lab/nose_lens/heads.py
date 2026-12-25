"""Turns generated heads (GLB, one mesh without texture) into the form that forms.py and pair.py use.

python -I heads.py <out dir> <head.glb> ...      the sex is read from the first letter of the name (w = woman)

In cm (the outer corners of the eyes are 9.3 cm apart, as in the lens), tip of the nose at (0, 0, 4); eyes, brows and
lips are found with the face tracker and coloured; ripples that the generator leaves on the cheeks are smoothed."""
import json
import os
import pathlib
import struct
import sys

import numpy as np
import scipy.sparse as sp
from scipy.spatial import cKDTree

HERE = pathlib.Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / "lip_lens"), str(HERE)]
import camera_check as K  # noqa: E402
from forms import ss  # noqa: E402

COLOURS = np.array([[222, 178, 152], [235, 232, 228], [60, 42, 32], [70, 52, 42], [176, 92, 88]])  # those of camera_check.paint
FAR = 400


def triangles(path):
    d = open(path, "rb").read()
    n = struct.unpack("<I", d[12:16])[0]
    j = json.loads(d[20:20 + n])
    a = j["accessors"][j["meshes"][0]["primitives"][0]["indices"]]
    v = j["bufferViews"][a["bufferView"]]
    kind = {5125: np.uint32, 5123: np.uint16}[a["componentType"]]
    return np.frombuffer(d, kind, a["count"], 28 + n + v.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, 3).astype(np.int32)


def smoothed(P, F, lab, rounds=150):
    """Cheeks without ripples; nose, lips, eyes and the outline keep every point."""
    keep = (P[:, 2] > -2.6) & (np.abs(P[:, 0]) < 7) & (P[:, 1] > -6) & (P[:, 1] < 4.5)
    new = np.cumsum(keep) - 1
    f, X = new[F[keep[F].all(1)]], P[keep].copy()
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
    near = sp.coo_matrix((np.ones(len(e), np.float32), (e[:, 0], e[:, 1])), (len(X), len(X))).tocsr()
    near = near + near.T
    near.data[:] = 1
    near = sp.diags(1 / np.maximum(np.asarray(near.sum(1)).ravel(), 1)) @ near
    far, x = cKDTree(P[lab > 0]).query(X, distance_upper_bound=1.0)[0], np.abs(X[:, 0])
    w = (ss(1.9, 2.5, x) * ss(6.2, 5.0, x) * ss(-4.5, -3.2, X[:, 1]) * ss(3.4, 2.4, X[:, 1]) * ss(0.25, 0.9, np.minimum(far, 1.0)))
    on = w > 0
    near, w = near[on], w[on][:, None]
    for _ in range(rounds):
        X[on] += w * (near @ X - X[on])
    out = P.copy()
    out[keep] = X
    return out


def convert(path, find):
    X, N = K.head(path)
    xy, d = K.look(X, FAR, K.F * 10)
    marks = np.array(find(K.picture(xy, d, COLOURS[0] * K.light(N))[0]))
    colour = K.paint(X, N, xy, marks)
    P = X * (K.F * 10 / FAR) / K.fit(marks)[1]
    tip = P[np.argmax(P[:, 2] * (np.abs(P[:, 0]) < 2))]
    P = P - [tip[0], tip[1], tip[2] - 4]
    lab = np.zeros(len(P), np.uint8)
    for v, c in enumerate(COLOURS):
        lab[(np.abs(colour - c) < 1).all(1)] = v
    F = triangles(path)
    return smoothed(P, F, lab), F, lab


if __name__ == "__main__":
    out, *files = sys.argv[1:]
    os.makedirs(out, exist_ok=True)
    tracker = K.tracker()
    for path in files:
        name = pathlib.Path(path).stem.replace("ref_", "")
        P, F, lab = convert(path, tracker)
        np.savez_compressed(pathlib.Path(out) / f"{name}.npz", F=F, after=P.astype(np.float32), lab=lab, who=json.dumps("woman" if name[0] == "w" else "man"))
        print(name, len(P), flush=True)

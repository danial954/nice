"""Cuts the nose out of MediaPipe's canonical face and stitches each library nose into the hole.

Usage (repo root, lab venv):
  python -I tools/lab/nose_library/stitch_face.py <nose_library_dir> livetest/src/main/assets

Works in the head frame the app uses: origin at the nasion (landmark 168), y up to it from the
subnasale (2), x to the viewer's right, unit = that distance.

The hole is refilled with a dense patch whose vertices are fixed mixtures of the rim landmarks (a
smooth membrane over the hole, so nothing depends on the person's own nose) plus a per-style offset
that raises the library nose out of it (Poisson cloning: zero at the rim, so there is no seam).

stitch.json  rim landmark ids, patch size, triangles (0..467 landmarks, 468.. patch), rim-edge vertices
stitch.bin   float32: weights (patch x rim), then per nose offsets (patch x 3) and nose-ness (patch)
"""
import json
import os
import sys
import zipfile

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "nose_relight"))
from export_app_assets import NOSES, landmarks, midline  # noqa: E402
from glbio import load_glb  # noqa: E402
import relight_nose as RN  # noqa: E402

LEVELS = 3
TILT = np.radians(25)  # the nose is raised along a direction tipped down, so its underside exists
D = np.array([0, -np.sin(TILT), np.cos(TILT)])
UP = np.array([0, np.cos(TILT), np.sin(TILT)])
RES = 0.008  # height-map cell


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def fields(buf):
    """Minimal protobuf reader: yields (field number, wire type, value)."""
    i = 0

    def varint():
        nonlocal i
        v = s = 0
        while True:
            b = buf[i]
            i += 1
            v |= (b & 127) << s
            s += 7
            if b < 128:
                return v

    while i < len(buf):
        key = varint()
        num, wire = key >> 3, key & 7
        if wire == 0:
            yield num, wire, varint()
        else:
            n = varint() if wire == 2 else {1: 8, 5: 4}[wire]
            yield num, wire, buf[i:i + n]
            i += n


def canonical(task):
    meta = zipfile.ZipFile(task).read("geometry_pipeline_metadata_landmarks.binarypb")
    for _, wire, mesh in fields(meta):
        if wire != 2:
            continue
        floats, ints = [], []
        for num, w, v in fields(mesh):
            if num == 3:
                floats += list(np.frombuffer(v, "<f4"))
            if num == 4:
                if w == 0:
                    ints.append(v)
                else:  # packed
                    j = 0
                    while j < len(v):
                        x = s = 0
                        while True:
                            b = v[j]
                            j += 1
                            x |= (b & 127) << s
                            s += 7
                            if b < 128:
                                break
                        ints.append(x)
        if len(floats) == 468 * 5:
            return np.array(floats).reshape(468, 5)[:, :3], np.array(ints).reshape(-1, 3)
    raise SystemExit("canonical mesh not found")


def frame(up, right):
    y = up / np.linalg.norm(up)
    x = right - y * (right @ y)
    x /= np.linalg.norm(x)
    return np.stack([x, y, np.cross(x, y)])


def height_map(path):
    V, _, T = load_glb(path)
    ys, z = midline(V)
    nas, _, sn = landmarks(ys, z)
    n = np.array([0, ys[nas], z[nas]])
    s = np.array([0, ys[sn], z[sn]])
    w = RN.nose_vertex_weight(V)
    w = np.where(np.abs(V[:, 0]) > 0.14, 0.0, w)
    Q = (V - n) @ frame(n - s, np.array([1.0, 0, 0])).T / np.linalg.norm(n - s)
    pts = [Q] + [(Q[T[:, a]] + Q[T[:, b]]) / 2 for a, b in ((0, 1), (1, 2), (2, 0))] + [Q[T].mean(1)]
    ws = [w] + [(w[T[:, a]] + w[T[:, b]]) / 2 for a, b in ((0, 1), (1, 2), (2, 0))] + [w[T].mean(1)]
    P, w = np.concatenate(pts), np.concatenate(ws)
    sel = (np.abs(P[:, 0]) < 0.9) & (P[:, 1] > -1.6) & (P[:, 1] < 0.4) & (P[:, 2] > -0.8)
    P, w = P[sel], w[sel]
    nx, ny = int(1.8 / RES), int(2.4 / RES)
    ix = np.clip(((P[:, 0] + 0.9) / RES).astype(int), 0, nx - 1)
    iy = np.clip(((P @ UP + 1.8) / RES).astype(int), 0, ny - 1)
    h = np.full(nx * ny, -9.0, np.float32)
    np.maximum.at(h, iy * nx + ix, (P @ D).astype(np.float32))
    m = np.zeros(nx * ny, np.float32)
    np.maximum.at(m, iy * nx + ix, w.astype(np.float32))
    h, m = h.reshape(ny, nx), m.reshape(ny, nx)
    empty = (h < -8).astype(np.uint8)
    h = cv2.inpaint(np.where(empty, 0, h).astype(np.float32), empty, 3, cv2.INPAINT_NS)
    h = cv2.GaussianBlur(h, (0, 0), 1.2)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    m = cv2.GaussianBlur(cv2.dilate(m, np.ones((9, 9), np.uint8)), (0, 0), 0.04 / RES)
    return h, m


def sample(img, P):
    x = ((P[:, 0] + 0.9) / RES - 0.5).astype(np.float32)
    y = ((P @ UP + 1.8) / RES - 0.5).astype(np.float32)
    return cv2.remap(img, x[None], y[None], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)[0]


def main(src, assets):
    C, T = canonical(os.path.join(assets, "face_landmarker.task"))
    C = (C - C[168]) @ frame(C[168] - C[2], C[263] - C[33]).T / np.linalg.norm(C[168] - C[2])
    t = -C[:, 1]
    inside = (t > 0.05) & (t < 1.12) & (np.abs(C[:, 0]) < 0.14 + 0.44 * np.clip(t, 0, 1)) & (C[:, 2] > -0.6)
    hole = inside[T].any(1)

    edges = {}
    for tri in T[hole]:
        for a, b in ((0, 1), (1, 2), (2, 0)):
            e = tuple(sorted((int(tri[a]), int(tri[b]))))
            edges[e] = edges.get(e, 0) + 1
    border = {e for e, n in edges.items() if n == 1}
    rim = sorted({i for e in border for i in e})
    assert len(rim) == len(border), "the hole's rim is not one simple loop"

    # dense vertices: each remembers its mixture of original vertices
    mix = {int(i): {int(i): 1.0} for i in np.unique(T[hole])}
    tris = [tuple(map(int, tri)) for tri in T[hole]]
    next_id = 468
    for _ in range(LEVELS):
        mids, new, new_border = {}, [], set()

        def mid(a, b):
            nonlocal next_id
            e = tuple(sorted((a, b)))
            if e not in mids:
                m = {}
                for v in e:
                    for k, x in mix[v].items():
                        m[k] = m.get(k, 0) + x / 2
                mix[next_id] = m
                mids[e] = next_id
                if e in border:
                    new_border.update({tuple(sorted((a, next_id))), tuple(sorted((b, next_id)))})
                next_id += 1
            return mids[e]

        for a, b, c in tris:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            new += [(a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)]
        tris, border = new, new_border

    ids = sorted({i for tri in tris for i in tri})
    at = {v: n for n, v in enumerate(ids)}
    on_rim = np.zeros(len(ids), bool)
    for e in border:
        on_rim[[at[e[0]], at[e[1]]]] = True
    links = [set() for _ in ids]
    for tri in tris:
        for a in tri:
            links[at[a]].update(at[b] for b in tri if b != a)

    # membrane: rim vertices keep their mixture, the rest are the average of their neighbours
    col = {v: n for n, v in enumerate(rim)}
    W = np.zeros((len(ids), len(rim)))
    for n, v in enumerate(ids):
        if on_rim[n]:
            for k, x in mix[v].items():
                W[n, col[k]] = x
    free = np.flatnonzero(~on_rim)
    slot = {n: i for i, n in enumerate(free)}
    A = np.eye(len(free))
    B = np.zeros((len(free), len(rim)))
    for i, n in enumerate(free):
        for j in links[n]:
            if on_rim[j]:
                B[i] += W[j] / len(links[n])
            else:
                A[i, slot[j]] -= 1 / len(links[n])
    W[free] = np.linalg.solve(A, B)
    M = W @ C[rim]  # the membrane: no trace of the person's own nose

    dist = np.min(np.linalg.norm(M[:, None, :2] - M[on_rim][None, :, :2], axis=2), axis=1)
    # spreads values given on the rim smoothly over the whole patch
    edge = np.flatnonzero(on_rim)
    G = np.zeros((len(free), len(edge)))
    for i, n in enumerate(free):
        for k, j in enumerate(edge):
            if j in links[n]:
                G[i, k] = 1 / len(links[n])
    spread = np.zeros((len(ids), len(edge)))
    spread[edge] = np.eye(len(edge))
    spread[free] = np.linalg.solve(A, G)

    # patch vertices = all dense vertices except the rim landmarks themselves
    patch = [n for n, v in enumerate(ids) if v not in col]
    out_id = {ids[n]: 468 + i for i, n in enumerate(patch)}
    out_id.update({v: v for v in rim})
    triangles = [list(map(int, tri)) for tri in T[~hole]] + [[out_id[i] for i in tri] for tri in tris]
    rim_edge = []
    for n in patch:
        if on_rim[n]:
            (a, wa), (b, _) = list(mix[ids[n]].items())
            rim_edge.append([out_id[ids[n]], a, b, wa])

    data = [W[patch]]
    for nid, fname in NOSES.items():
        h, m = height_map(os.path.join(src, fname))
        a = smooth(0.0, 0.85, sample(m, M)) * smooth(0.0, 0.16, dist)  # how much the sliders move a vertex
        # seamless (Poisson) cloning: keep the library nose's curvature, make it meet the face at the rim
        e = sample(h, M) - M @ D
        lift = e - spread @ e[edge]
        # only the nose is taken over: not the library head's lips or cheek folds
        near = smooth(0.0, 0.55, sample(cv2.GaussianBlur(m, (0, 0), 0.05 / RES), M))
        lift *= near * smooth(-1.18, -0.98, M[:, 1])
        for _ in range(6):  # take the stair-steps out
            lift = np.array([lift[n] if on_rim[n] else 0.5 * lift[n] + 0.5 * np.mean(lift[list(links[n])])
                             for n in range(len(ids))])
        data += [(lift[:, None] * D)[patch], a[patch][:, None]]
        print(nid, "max lift", round(float(lift.max()), 3))

    with open(os.path.join(assets, "stitch.bin"), "wb") as f:
        f.write(np.concatenate([d.ravel() for d in data]).astype("<f4").tobytes())
    with open(os.path.join(assets, "stitch.json"), "w") as f:
        json.dump({"rim": rim, "patch": len(patch), "noses": list(NOSES), "triangles": triangles,
                   "original": [list(map(int, tri)) for tri in T], "rimEdge": rim_edge}, f, separators=(",", ":"))
    print("rim", len(rim), "patch", len(patch), "triangles", len(triangles))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])

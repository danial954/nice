"""Cuts the nose out of MediaPipe's canonical face and stitches each library nose into the hole.

Usage (repo root, lab venv):
  python -I tools/lab/nose_library/stitch_face.py <nose_library_dir> livetest/src/main/assets

Works in the head frame the app uses: origin at the nasion (landmark 168), y up to it from the
subnasale (2), x to the viewer's right, unit = that distance.

The whole face is Loop-subdivided, so it is smooth rather than faceted. The hole is refilled with a
biharmonic membrane (continues the surrounding surface with the same slope, so nothing depends on the
person's own nose) plus a per-style offset that raises the library nose out of it.

Add a third argument (an .npz path) to also save the canonical shapes for a quick look.

stitch.json  vertex and index counts, nose ids, size of the two weight tables
stitch.bin   triangles (uint16); for "own face" then "stitched face": entries per vertex (uint16),
             landmark ids (uint16), weights (float32); own cavity shade; then per nose offsets
             (vertices x 3), slider amount and cavity shade. Arrays are padded to 4 bytes.
"""
import json
import os
import sys
import zipfile

import cv2
import numpy as np
from scipy import sparse
from scipy.sparse.linalg import splu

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
FLOOR = 0.05
RISE = (0.10, 0.25)  # how far the own face stands out of the membrane: below = keep own face, above = old nose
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


def loop_subdivide(W, T):
    """One Loop step on weights W (vertices x 468)."""
    edges = {}
    for a, b, c in T:
        for u, v, o in ((a, b, c), (b, c, a), (c, a, b)):
            edges.setdefault((min(u, v), max(u, v)), []).append(o)
    sharp = {e for e, o in edges.items() if len(o) != 2}
    n = W.shape[0]
    links = [set() for _ in range(n)]
    along = [[] for _ in range(n)]
    for u, v in edges:
        links[u].add(v)
        links[v].add(u)
        if (u, v) in sharp:
            along[u].append(v)
            along[v].append(u)
    rows, cols, vals = [], [], []

    def put(r, pairs):
        for c, x in pairs:
            rows.append(r)
            cols.append(c)
            vals.append(x)

    for v in range(n):
        if len(along[v]) == 2:
            put(v, [(v, 0.75)] + [(u, 0.125) for u in along[v]])
        elif along[v] or not links[v]:
            put(v, [(v, 1.0)])
        else:
            k = len(links[v])
            beta = (0.625 - (0.375 + 0.25 * np.cos(2 * np.pi / k)) ** 2) / k
            put(v, [(v, 1 - k * beta)] + [(u, beta) for u in links[v]])
    mids = {}
    for i, (e, opposite) in enumerate(edges.items()):
        m = mids[e] = n + i
        u, v = e
        if e in sharp:
            put(m, [(u, 0.5), (v, 0.5)])
        else:
            put(m, [(u, 0.375), (v, 0.375)] + [(o, 0.125) for o in opposite])
    S = sparse.csr_matrix((vals, (rows, cols)), (n + len(edges), n))
    new = []
    for a, b, c in T:
        ab, bc, ca = (mids[(min(u, v), max(u, v))] for u, v in ((a, b), (b, c), (c, a)))
        new += [(a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)]
    return S @ W, new


def subdivide(T):
    W, tris = sparse.identity(468, format="csr"), [tuple(map(int, t)) for t in T]
    for _ in range(LEVELS):
        W, tris = loop_subdivide(W, tris)
    return W.toarray(), np.array(tris)


def adjacency(T, n):
    i = np.concatenate([T.ravel(), T[:, [1, 2, 0]].ravel()])
    j = np.concatenate([T[:, [1, 2, 0]].ravel(), T.ravel()])
    A = sparse.csr_matrix((np.ones(len(i)), (i, j)), (n, n))
    A.data[:] = 1
    return A


def cavity(P, T, mean):
    """Soft shadow in hollows: how far each point lies below its smoothed surroundings."""
    face = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    N = np.zeros_like(P)
    for k in range(3):
        np.add.at(N, T[:, k], face)
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
    Q = P.copy()
    for _ in range(40):
        Q = mean @ Q
    c = ((Q - P) * N).sum(1)
    for _ in range(4):
        c = 0.5 * c + 0.5 * (mean @ c)
    return 1 - 0.3 * smooth(0.006, 0.06, c)


def table(W):
    """Sparse weights as (entries per vertex, landmark ids, weights); tiny ones dropped, rows sum to 1."""
    W = np.where(np.abs(W) > 1e-3, W, 0)
    W /= W.sum(1, keepdims=True)
    r, c = np.nonzero(W)
    return np.bincount(r, minlength=len(W)).astype("<u2"), c.astype("<u2"), W[r, c].astype("<f4")


def main(src, assets):
    C, T = canonical(os.path.join(assets, "face_landmarker.task"))
    C = (C - C[168]) @ frame(C[168] - C[2], C[263] - C[33]).T / np.linalg.norm(C[168] - C[2])
    t = -C[:, 1]
    inside = (t > 0.05) & (t < 1.12) & (np.abs(C[:, 0]) < 0.14 + 0.44 * np.clip(t, 0, 1)) & (C[:, 2] > -0.6)
    hole = inside[T].any(1)

    own, tris = subdivide(T)
    # outside the hole the stitched face is the same smooth surface; the hole is replaced below
    W = own.copy()
    in_hole = np.repeat(hole, 4 ** LEVELS)  # the four children of a triangle stay together, in order
    n = len(W)
    assert n < 65536
    A = adjacency(tris, n)
    deg = np.asarray(A.sum(1)).ravel()
    mean = sparse.diags(1 / deg) @ A

    outside = np.zeros(n, bool)
    outside[tris[~in_hole].ravel()] = True
    free = np.flatnonzero(~outside)
    fixed = np.flatnonzero(outside)
    # biharmonic membrane: continues the surrounding surface into the hole with the same slope (no crease)
    K = sparse.diags(deg) - A
    Q = (K.T @ sparse.diags(1 / deg) @ K).tocsr()
    solve = splu(Q[free][:, free].tocsc()).solve
    Qb = Q[free][:, fixed]
    W[free] = solve(-(Qb @ W[fixed]))
    # the membrane replaces the whole footprint of the old nose (so no old tip / columella shows below the new
    # nose); outside it (upper lip, cheeks) the person's own face is kept, so there is no crater around the nose
    P0 = own @ C
    tt = -P0[:, 1]
    half = 0.12 + 0.30 * np.clip(tt, 0, 1)
    foot = (1 - smooth(half - 0.04, half + 0.10, np.abs(P0[:, 0]))) * (1 - smooth(0.92, 1.10, tt))
    rise = (P0 - (W @ C)) @ D
    keep = np.zeros(n)
    keep[free] = np.maximum(foot, smooth(RISE[0], RISE[1], rise))[free]
    for _ in range(10):
        keep[free] = (0.5 * keep + 0.5 * (mean @ keep))[free]
    W[free] = own[free] + keep[free, None] * (W[free] - own[free])
    M = W @ C
    kept = np.maximum((1 - keep) * rise, 0)  # how much of the own face stands above the membrane

    rim_points = M[np.intersect1d(tris[in_hole], fixed)]
    dist = np.min(np.linalg.norm(M[free][:, None, :2] - rim_points[None, :, :2], axis=2), axis=1)

    noses, shadows = [], [cavity(own @ C, tris, mean)]
    for nid, fname in NOSES.items():
        h, m = height_map(os.path.join(src, fname))
        amount = np.zeros(n)
        amount[free] = smooth(0.0, 0.85, sample(m, M[free])) * smooth(0.0, 0.16, dist)
        # seamless cloning: keep the library nose's curvature, meet the face in both height and slope
        e = sample(h, M) - M @ D
        lift = np.zeros(n)
        lift[free] = e[free] - solve(-(Qb @ e[fixed]))
        # only the nose is taken over: not the library head's lips or cheek folds
        near = smooth(0.0, 0.55, sample(cv2.GaussianBlur(m, (0, 0), 0.05 / RES), M))
        lift *= near * smooth(-1.18, -0.98, M[:, 1])
        print(nid, "min lift", round(float(lift.min()), 3))
        lift = np.maximum(lift, -FLOOR - near * kept)  # the new nose may cut away the old nose base, not the cheeks and lip
        for _ in range(8):  # take the stair-steps out
            lift[free] = (0.5 * lift + 0.5 * (mean @ lift))[free]
        offset = lift[:, None] * D
        noses.append((offset, amount))
        shadows.append(cavity(M + offset, tris, mean))
        print(nid, "max lift", round(float(lift.max()), 3))

    tables = [table(own), table(W)]
    parts = [tris.astype("<u2").ravel()] + [p for tb in tables for p in tb]
    parts.append(shadows[0].astype("<f4"))
    for (offset, amount), ao in zip(noses, shadows[1:]):
        parts += [offset.astype("<f4").ravel(), amount.astype("<f4"), ao.astype("<f4")]
    with open(os.path.join(assets, "stitch.bin"), "wb") as f:
        for p in parts:  # every array starts on a 4-byte boundary
            f.write(p.tobytes() + b"\0" * (-p.nbytes % 4))
    with open(os.path.join(assets, "stitch.json"), "w") as f:
        json.dump({"vertices": n, "indices": tris.size, "noses": list(NOSES),
                   "entries": [len(tb[1]) for tb in tables]}, f)
    if len(sys.argv) > 3:  # canonical shapes, for a quick look without a phone
        np.savez(sys.argv[3], tris=tris, own=own @ C, ao=np.array(shadows),
                 joined=np.array([M + o for o, _ in noses]))
    print("vertices", n, "triangles", len(tris), "entries", [len(tb[1]) for tb in tables])


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])

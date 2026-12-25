"""Builds the lip patch and the skin patch (chin, jaw, cheeks, temples) of the live lens from MediaPipe's canonical face (Apache 2.0).

Usage:  python -I tools/lab/lip_lens/build_patch.py [<preview png>]
Writes pwa/lips/patch.bin + patch.json.

Every fine vertex sits on one canonical triangle (three landmarks + barycentric weights), so the patch
sticks to the live landmarks without lag. The smooth fields that say how filler moves each vertex are
solved once here (bi-Laplacian on the subdivided mesh), so the phone only does a weighted sum per vertex.
"""
import json
import os
import sys

import cv2
import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import spsolve

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
MESH = os.path.join(ROOT, "face", "geometry", "src", "main", "resources", "app", "nice", "face", "geometry", "canonical_face_mesh.txt")
OUT = os.path.join(ROOT, "pwa", "lips")
# lip rings from the outer red-lip line to the mouth line, right corner -> left corner
UPPER = [[61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291], [76, 184, 74, 73, 72, 11, 302, 303, 304, 408, 306],
         [62, 183, 42, 41, 38, 12, 268, 271, 272, 407, 292], [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308]]
LOWER = [[61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291], [76, 77, 90, 180, 85, 16, 315, 404, 320, 307, 306],
         [62, 96, 89, 179, 86, 15, 316, 403, 319, 325, 292], [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308]]
LEVELS = 3
BULGE = (0.45, 0.85, 1.0, 0.6)  # forward push per ring, relative to the fullest line
BODY = 0.7  # 0: every band of the lip opens alike, 1: only the middle opens


def load():
    rows = {"v": [], "t": [], "b": []}
    for line in open(MESH, encoding="utf-8"):
        k, *q = line.split() or ["#"]
        if k in rows:
            rows[k].append([float(x) for x in q])
    return [np.array(rows[k]) for k in "vtb"]


JAW = [58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288]  # lower rim of the canonical face


RIM = 0.7  # cm over which the light on the cheeks fades in from the rim of the patch
LIDS = [246, 161, 160, 159, 158, 157, 173, 466, 388, 387, 386, 385, 384, 398]  # upper lids
EYES = [33, 7, 163, 144, 145, 153, 154, 155, 133, 263, 249, 390, 373, 374, 380, 381, 382, 362]  # lower lids


def skin_patch(V, T):
    """Skin from below the lower lip to the jaw, a strip that curls under the jaw, where the canonical face ends, and after that the cheeks:
    from the lower lids and the temples to the chin's part, from the sides of the nose to the ears. The light fades out towards their rim.
    Last come the temples: from the brows to the hair. Their light is a second column, so that the cheeks keep theirs.

    It only carries the light: how far a place moves and how its slope changes is worked out in the shader from the injection points.
    Returns rows of bary3, offset3 (cm, head frame), normal3, light2; landmark indices; triangles; how many of them, from the first, are the chin's,
    and where those of the temples begin.
    """
    lower = {i for r in LOWER[:1] for i in r}
    inside = (V[:, 1] < V[17, 1] + 0.9) & (V[:, 2] > -2.2)
    lips = {i for r in UPPER + LOWER[1:] for i in r}
    tris = [t for t in T if inside[t].all() and not (set(t.tolist()) & lips) and not set(t.tolist()) <= lower]
    P, X, F = [({i: 1.0}, np.zeros(3)) for i in range(468)], V.copy(), [tuple(t) for t in tris]
    rows = [JAW]
    for down, back, inward in ((0.28, 0.65, 0.12), (0.34, 1.6, 0.35)):
        side = np.sign(V[JAW, 0]) * np.minimum(np.abs(V[JAW, 0]) / 4, 1)
        off = np.column_stack([-inward * side, np.full(len(JAW), -down), -back * (1 - 0.35 * np.abs(side))])
        rows.append(list(range(len(P), len(P) + len(JAW))))
        P += [({i: 1.0}, o) for i, o in zip(JAW, off)]
        X = np.vstack([X, V[JAW] + off])
    for a, b in zip(rows, rows[1:]):
        for k in range(len(JAW) - 1):
            F += [(a[k], b[k], a[k + 1]), (a[k + 1], b[k], b[k + 1])]
    F = F[len(tris):] + F[:len(tris)]  # the strip lies behind the face: drawn first
    chin, have = len(F), {tuple(t) for t in tris}
    side = np.abs(V[:, 0])
    beside = (V[:, 1] < np.where(side > 4.6, 5.2, 2.3)) & (V[:, 1] > V[17, 1] - 1.2) & (side > 1.0)
    F += [tuple(t) for t in T if beside[t].all() and tuple(t) not in have and not (set(t.tolist()) & (lips | set(EYES)))]
    temple, have = len(F), have | set(F)
    F += [tuple(t) for t in T if (side[t] > 3).all() and (V[t, 1] > 1.5).all() and tuple(t) not in have and not (set(t.tolist()) & set(EYES + LIDS))]
    F = np.array(F)
    fn = np.cross(X[F[:, 1]] - X[F[:, 0]], X[F[:, 2]] - X[F[:, 0]])
    fn *= np.sign((fn * (X[F].mean(1) - [0, -4, -3])).sum(1))[:, None]  # outwards
    N, first = np.zeros_like(X), np.unique(F[:temple])
    for c in range(3):
        np.add.at(N, F[:temple, c], fn[:temple])
    whole = N.copy()
    for c in range(3):
        np.add.at(whole, F[temple:, c], fn[temple:])
    whole[first] = N[first]  # what the cheeks were before the temples came they stay
    N = whole
    N /= np.linalg.norm(N, axis=1, keepdims=True).clip(1e-9)
    N = list(N)
    for _ in range(2):
        mid, new = {}, []

        def m(a, b):
            k = (min(a, b), max(a, b))
            if k not in mid:
                w = {}
                for q in k:
                    for i, x in P[q][0].items():
                        w[i] = w.get(i, 0) + x / 2
                mid[k] = len(P)
                P.append((w, (P[a][1] + P[b][1]) / 2))
                n = N[a] + N[b]
                N.append(n / np.linalg.norm(n))
            return mid[k]

        for a, b, c in F:
            ab, bc, ca = m(a, b), m(b, c), m(c, a)
            new += [(a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)]
        F = np.array(new)
    used = np.unique(F)
    remap = -np.ones(len(P), int)
    remap[used] = np.arange(len(used))
    idx, bary = np.zeros((len(used), 3), np.uint16), np.zeros((len(used), 3), np.float32)
    for k, q in enumerate(used):
        assert len(P[q][0]) <= 3
        for s, (i, w) in enumerate(P[q][0].items()):
            idx[k, s], bary[k, s] = i, w
    at = np.array([sum(V[i] * w for i, w in P[q][0].items()) + P[q][1] for q in used])
    F = remap[F]
    of_chin = np.isin(np.arange(len(used)), F[: chin * 16])
    out = (np.abs(at[:, 0]) - 4).clip(0, 1)  # under the chin the light goes to the very rim; at the angle of the jaw it fades like on the cheeks

    def inside_of(F):
        """0 at the rim of these triangles, 1 from RIM on."""
        edges = {}
        for t in F:
            for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
                edges[(min(a, b), max(a, b))] = edges.get((min(a, b), max(a, b)), 0) + 1
        rim = np.array(sorted({v for e, c in edges.items() if c == 1 for v in e if not of_chin[v] or out[v] > 0}))
        near = (np.linalg.norm(at[:, None] - at[rim][None], axis=2).min(1) / RIM).clip(0, 1)
        return near * near * (3 - 2 * near)
    near = inside_of(F[: temple * 16])
    light = np.where(of_chin, 1 - out * (1 - near), near) * np.isin(np.arange(len(used)), F[: temple * 16])
    light = np.column_stack([light, inside_of(F)])
    f32 = np.column_stack([bary, [P[q][1] for q in used], [N[q] for q in used], light]).astype(np.float32)
    print("skin vertices", len(used), "triangles", len(F), "of them chin", chin * 16, "temples from", temple * 16)
    return f32, idx, F, chin * 16, temple * 16


def main():
    V, T, B = load()
    T = T.astype(int)
    assert V.shape == (468, 3) and T.shape == (898, 3), (V.shape, T.shape)

    lips = sorted({i for r in UPPER + LOWER for i in r})
    mouth = V[lips]
    nose_y, chin_y = V[2, 1], V[199, 1]
    half = np.abs(mouth[:, 0]).max()
    inside = (V[:, 1] < nose_y + 0.45) & (V[:, 1] > chin_y - 0.6) & (np.abs(V[:, 0]) < half + 1.9)
    tris = T[inside[T].all(1)]
    print("patch triangles", len(tris), "mouth half width %.2f cm, y %.2f..%.2f" % (half, V[199, 1], nose_y))

    # subdivide, keeping weights on the landmarks
    P = [{i: 1.0} for i in range(468)]
    F = [tuple(t) for t in tris]
    for _ in range(LEVELS):
        mid, new = {}, []

        def m(a, b):
            k = (min(a, b), max(a, b))
            if k not in mid:
                w = {}
                for q in k:
                    for i, x in P[q].items():
                        w[i] = w.get(i, 0) + x / 2
                mid[k] = len(P)
                P.append(w)
            return mid[k]

        for a, b, c in F:
            ab, bc, ca = m(a, b), m(b, c), m(c, a)
            new += [(a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)]
        F = new
    F = np.array(F)
    used = np.unique(F)
    remap = -np.ones(len(P), int)
    remap[used] = np.arange(len(used))
    F = remap[F]
    P = [P[i] for i in used]
    n = len(P)
    X = np.array([sum(V[i] * w for i, w in p.items()) for p in P])
    print("fine vertices", n, "triangles", len(F))

    # cotangent Laplacian
    I, J, W = [], [], []
    area = np.zeros(n)
    for a, b, c in ((0, 1, 2), (1, 2, 0), (2, 0, 1)):
        u, v = X[F[:, a]] - X[F[:, c]], X[F[:, b]] - X[F[:, c]]
        cr = np.linalg.norm(np.cross(u, v), axis=1).clip(1e-9)
        cot = ((u * v).sum(1) / cr / 2).clip(-5, 5)
        I += [F[:, a], F[:, b]]; J += [F[:, b], F[:, a]]; W += [cot, cot]
        np.add.at(area, F[:, a], cr / 6)
    A = sp.coo_matrix((np.concatenate(W), (np.concatenate(I), np.concatenate(J))), (n, n)).tocsr()
    Lap = sp.diags(np.asarray(A.sum(1)).ravel()) - A
    Bi = (Lap @ sp.diags(1 / area) @ Lap).tocsr()

    index = {tuple(sorted((i, round(w, 6)) for i, w in p.items())): k for k, p in enumerate(P)}
    steps = 2 ** LEVELS

    def on_line(ring, vals):
        """Fine vertices on the mesh edges between consecutive ring landmarks, with interpolated values."""
        out = {}
        for (i, x), (j, y) in zip(zip(ring, vals), zip(ring[1:], vals[1:])):
            for s in range(steps + 1):
                f = s / steps
                p = {i: 1 - f, j: f} if 0 < s < steps else ({i: 1.0} if s == 0 else {j: 1.0})
                k = index.get(tuple(sorted((a, round(b, 6)) for a, b in p.items())))
                if k is not None:
                    out[k] = x * (1 - f) + y * f
        return out

    edges = {}
    for t in F:
        for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
            e = (min(a, b), max(a, b))
            edges[e] = edges.get(e, 0) + 1
    rim = sorted({v for e, c in edges.items() if c == 1 for v in e})

    def solve(fixed, M):
        k = np.array(sorted(fixed))
        x = np.zeros(n)
        x[k] = [fixed[i] for i in k]
        free = np.setdiff1d(np.arange(n), k)
        x[free] = spsolve(M[free][:, free].tocsc(), -M[free][:, k] @ x[k])
        return x

    line = np.linspace(-1, 1, 11)
    ones, zeros = np.ones(11), np.zeros(11)
    wide = {v: 0.0 for v in rim}
    # clamp two rings at the rim so value and slope both vanish there
    nb = A.tolil().rows
    for v in rim:
        for q in nb[v]:
            wide[q] = 0.0

    lines = lambda pairs: {k: x for ring, vals in pairs for k, x in on_line(ring, vals).items()}
    u = solve(lines([(r, line) for r in UPPER + LOWER]), Lap).clip(-1.6, 1.6)
    # Filler sits in the body of the lip: the middle band opens most, the bands next to the mouth line
    # and next to the outer line open least, so both lines stay as crisp as they are.
    band = lambda t: t + BODY * (t * t * (3 - 2 * t) - t)

    def ring(rings, j):
        full = np.linalg.norm((V[rings[0]] - V[rings[3]])[:, :2], axis=1)
        t = np.linalg.norm((V[rings[j]] - V[rings[3]])[:, :2], axis=1)[1:-1] / full[1:-1]
        return band(np.concatenate([t[:1], t, t[-1:]]).clip(0, 1))

    grow = lambda rings, other, M=Bi: solve({**wide, **lines([(r, zeros) for r in other]), **lines([(rings[3], zeros), (rings[2], ring(rings, 2)), (rings[1], ring(rings, 1)), (rings[0], ones)])}, M)
    up, low = grow(UPPER, LOWER[2:]), grow(LOWER, UPPER[2:])
    env = np.cos(np.linspace(-np.pi / 2, np.pi / 2, 11)) ** 0.55
    env[[0, -1]] = 0
    bulge = solve({**wide, **lines([(r, env * b) for rings in (UPPER, LOWER) for r, b in zip(rings, BULGE)])}, Bi)
    for nm, f in (("up", up), ("low", low), ("bulge", bulge)):
        print("%-6s min %.2f max %.2f" % (nm, f.min(), f.max()))

    def poly(rings):
        return np.float32(np.vstack([V[rings[0]], V[rings[3]][::-1]])[:, :2])

    def sdf(rings):
        q = poly(rings)
        return np.array([cv2.pointPolygonTest(q, (float(x), float(y)), True) for x, y in X[:, :2]])

    sd_up, sd_low = sdf(UPPER), sdf(LOWER)
    # beyond the red lip the skin gives way over a centimetre or two
    fall = lambda sd, reach: np.exp(-((-sd).clip(0) / reach) ** 2)
    # there is little room under the nose: an even squeeze over all of it is the gentlest one
    even = np.where((sd_up < 0) & (sd_low < 0), 0.75 * grow(UPPER, LOWER[2:], Lap) + 0.25 * up, up)
    up, low = even.clip(0, 1.0), low.clip(0, 1.0) * fall(sd_low, 1.1)
    bulge = bulge.clip(0)
    hole = np.float32(np.vstack([V[UPPER[3]], V[LOWER[3]][::-1]])[:, :2])

    # normals of the canonical face and the slope of the bulge (per cm), averaged over neighbouring triangles
    fn = np.cross(X[F[:, 1]] - X[F[:, 0]], X[F[:, 2]] - X[F[:, 0]])
    N = np.zeros((n, 3))
    G = np.zeros((n, 2))
    e1, e2 = (X[F[:, 1]] - X[F[:, 0]])[:, :2], (X[F[:, 2]] - X[F[:, 0]])[:, :2]
    det = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]
    d1, d2 = bulge[F[:, 1]] - bulge[F[:, 0]], bulge[F[:, 2]] - bulge[F[:, 0]]
    ok = np.abs(det) > 1e-6
    g = np.zeros((len(F), 2))
    g[ok] = np.stack([(d1 * e2[:, 1] - d2 * e1[:, 1])[ok] / det[ok], (d2 * e1[:, 0] - d1 * e2[:, 0])[ok] / det[ok]], 1)
    mid = X[F].mean(1)
    skin = np.array([cv2.pointPolygonTest(hole, (float(x), float(y)), False) < 0 for x, y in mid[:, :2]])
    wt = np.abs(det) * skin
    cnt = np.zeros(n)
    for c in range(3):
        np.add.at(N, F[:, c], fn * skin[:, None])
        np.add.at(G, F[:, c], g * wt[:, None])
        np.add.at(cnt, F[:, c], wt)
    G /= cnt[:, None].clip(1e-9)
    # between the lips: carried over from the lips, so nothing shows where a closed mouth folds this part away
    known = np.nonzero(cnt > 0)[0]
    N /= np.linalg.norm(N, axis=1, keepdims=True).clip(1e-9)
    for f in (N, G):
        for c in range(f.shape[1]):
            f[:, c] = solve(dict(zip(known, f[known, c])), Lap)
    N /= np.linalg.norm(N, axis=1, keepdims=True)
    N *= np.sign(N[:, 2:].mean())

    idx, bary = np.zeros((n, 3), np.uint16), np.zeros((n, 3), np.float32)
    for k, p in enumerate(P):
        for s, (i, w) in enumerate(p.items()):
            idx[k, s], bary[k, s] = i, w
    f32 = np.column_stack([bary, u, up, low, bulge, sd_up, sd_low, N, G]).astype(np.float32)
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "patch.bin"), "wb") as fh:
        skin_part = skin_patch(V, T)
        for a in (f32, idx, F.astype(np.uint16), skin_part[0], skin_part[1], skin_part[2].astype(np.uint16), T.astype(np.uint16)):
            b = a.tobytes()
            fh.write(b + b"\0" * (-len(b) % 4))
    basis = B[:, 0].astype(int).tolist()
    T_ref = [float(np.linalg.norm((V[r[0]] - V[r[3]])[:, :2], axis=1)[3:8].mean()) for r in (UPPER, LOWER)]
    json.dump({"skin": {"vertices": len(skin_part[0]), "triangles": len(skin_part[2]), "chin": skin_part[3], "temple": skin_part[4], "floats": skin_part[0].shape[1], "fields": "bary3 offset3 normal3 light2"}, "face": len(T), "vertices": n, "triangles": len(F), "floats": f32.shape[1], "fields": "bary3 u up low bulge sdUp sdLow normal3 slope2",
               "upper": UPPER, "lower": LOWER, "lipThickness": T_ref, "basis": basis, "basisWeights": B[:, 1].tolist(),
               "canonical": np.round(V, 4).ravel().tolist()}, open(os.path.join(OUT, "patch.json"), "w"), separators=(",", ":"))
    print("files", os.path.getsize(os.path.join(OUT, "patch.bin")), os.path.getsize(os.path.join(OUT, "patch.json")), "lip thickness cm", np.round(T_ref, 2))

    if len(sys.argv) > 1:
        pics = []
        s, o = 130, np.array([X[:, 0].min(), X[:, 1].max()])
        q = ((X[:, :2] - o) * [s, -s] + 10).astype(np.int32)
        size = (int(q[:, 1].max()) + 10, int(q[:, 0].max()) + 10)
        for f, lo, hi in ((u, -1.6, 1.6), (up, 0, 1), (low, 0, 1), (bulge, 0, 1), (sd_up, -.5, .5), (sd_low, -.5, .5), (G[:, 1], -2, 2), (np.zeros(n), 0, 1)):
            im = np.zeros((*size, 3), np.uint8)
            col = cv2.applyColorMap((((f - lo) / (hi - lo)).clip(0, 1) * 255).astype(np.uint8)[:, None], cv2.COLORMAP_VIRIDIS)[:, 0]
            for t in F:
                cv2.fillConvexPoly(im, q[t], col[t].mean(0).tolist())
            for r in UPPER + LOWER:
                cv2.polylines(im, [((V[r][:, :2] - o) * [s, -s] + 10).astype(np.int32)], False, (255, 255, 255), 1)
            pics.append(im)
        cv2.imwrite(sys.argv[1], np.vstack([np.hstack(pics[:4]), np.hstack(pics[4:])]))


if __name__ == "__main__":
    main()

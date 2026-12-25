"""How much of the distortion of a phone held close does pwa/lips/camera.js take away? Checked where the answer is known.

Usage:  python -I tools/lab/lip_lens/camera_check.py <head.glb> [<head.glb> ...]
Whole heads (such as those of the nose library) are painted, turned and seen from 25 and 35 cm. The face tracker looks at that picture as
the lens does; the same calculation as in camera.js then moves every visible point, and each is compared with where a camera at
CAMERA.seen sees it. Numbers are read from camera.js, so the check follows it. Printed: share of the error that is left, percent.
"""
import json
import os
import re
import struct
import sys
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "reality_check")]

import cv2  # noqa: E402
import numpy as np  # noqa: E402

import build_patch as B  # noqa: E402

W, H, F = 720, 1280, 0.72 * 1280  # picture and focal length of the test camera
CELL = 8                          # pixels per cell of the depth map
POSES = [(0, 0), (20, 0), (35, 0), (50, 0), (0, -14), (-25, 12)]
V, T, BASIS = B.load()
T = T.astype(int)


def constants():
    text = open(os.path.join(B.OUT, "camera.js"), encoding="utf-8").read()
    body = re.search(r"export const CAMERA = \{(.*?)\n\};", text, re.S)[1]
    body = re.sub(r"//.*", "", body).replace("4 / 3", str(4 / 3))
    return json.loads("{" + re.sub(r"(\w+):", r'"\1":', body).strip().rstrip(",") + "}")


C = constants()


def head(path):
    d = open(path, "rb").read()
    n = struct.unpack("<I", d[12:16])[0]
    j = json.loads(d[20:20 + n])

    def read(i):
        a = j["accessors"][i]
        v = j["bufferViews"][a["bufferView"]]
        return np.frombuffer(d, np.float32, a["count"] * 3, 28 + n + v.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, 3).astype(float)
    p = j["meshes"][0]["primitives"][0]["attributes"]
    return read(p["POSITION"]) * 12.5, read(p["NORMAL"])


def tracker():
    import compare_front
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision
    det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=compare_front.MODEL)))

    def find(im):
        r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(im))).face_landmarks
        return np.array([[q.x * W, q.y * H, q.z * W] for q in r[0]]) if r else None
    return find


def fit(m):
    """fitHead() of engine.js: axes as columns, pixels per cm, origin."""
    i, w = BASIS[:, 0].astype(int), BASIS[:, 1:2] / BASIS[:, 1].sum()
    a, b = V[i], m[i]
    ca, cb = (a * w).sum(0), (b * w).sum(0)
    U, D, Vt = np.linalg.svd(((a - ca) * w).T @ (b - cb))
    fix = np.diag([1, 1, np.sign(np.linalg.det(Vt.T @ U.T))])
    R = Vt.T @ fix @ U.T
    s = np.trace(fix @ np.diag(D)) / ((a - ca) ** 2 * w).sum()
    return R, s, cb - s * R @ ca


def look(X, distance, focal=F):
    d = distance - X[:, 2]
    return np.column_stack([W / 2 + focal * X[:, 0] / d, H / 2 - focal * X[:, 1] / d]), d


def picture(xy, d, colour):
    order = np.argsort(-d)
    u = np.floor(xy[order]).astype(int)
    z, who = np.full(W * H, 1e9), np.full(W * H, -1)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            x, y = u[:, 0] + dx, u[:, 1] + dy
            ok = (x >= 0) & (x < W) & (y >= 0) & (y < H)
            at, far = y[ok] * W + x[ok], d[order][ok] + 0.02 * (abs(dx) + abs(dy))
            near, last = np.full(W * H, 1e9), np.full(W * H, -1)
            near[at], last[at] = far, order[ok]
            m = near < z
            z[m], who[m] = near[m], last[m]
    im = np.full((W * H, 3), 186.0)
    im[who >= 0] = colour[who[who >= 0]]
    im = im.reshape(H, W, 3) + np.random.default_rng(1).normal(0, 3, (H, W, 3))
    return im.clip(0, 255).astype(np.uint8), np.unique(who[who >= 0])


def paint(X, N, xy, m):
    """Eyes, brows and lips: a tracker is not made for bare clay."""
    lab = np.zeros((H, W), np.uint8)
    fill = lambda ring, v: cv2.fillPoly(lab, [np.round(m[ring, :2]).astype(np.int32)], v)
    for ring in ([33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249]):
        fill(ring, 1)
    for i in (468, 473):
        cv2.circle(lab, tuple(np.round(m[i, :2]).astype(int).tolist()), int(np.linalg.norm(m[i, :2] - m[i + 1, :2])), 2, -1)
    for ring in ([70, 63, 105, 66, 107, 55, 65, 52, 53, 46], [300, 293, 334, 296, 336, 285, 295, 282, 283, 276]):
        fill(ring, 3)
    fill(B.UPPER[0] + B.LOWER[0][::-1], 4)
    u = np.round(xy).astype(int)
    v = lab[u[:, 1].clip(0, H - 1), u[:, 0].clip(0, W - 1)]
    v[(N[:, 2] < 0.05) | (X[:, 2] < np.percentile(X[:, 2], 70))] = 0
    return np.array([[222, 178, 152], [235, 232, 228], [60, 42, 32], [70, 52, 42], [176, 92, 88]], float)[v]


def light(N):
    way = np.array([-0.35, 0.45, 0.82])
    return (0.42 + 0.62 * (N @ (way / np.linalg.norm(way))).clip(0, 1))[:, None]


def smooth(a, b, x):
    t = ((x - a) / (b - a)).clip(0, 1)
    return t * t * (3 - 2 * t)


def moved(m, points):
    """What camera.js does to points of the picture (pixels), and the place it looks at."""
    R, s, at = fit(m)
    y, x = np.mgrid[0:H // CELL, 0:W // CELL]
    px, py = (x + 0.5) * CELL, (y + 0.5) * CELL
    half, mid = np.array(C["skull"]["half"]), np.array(C["skull"]["mid"])
    start, way = (np.stack([(px - at[0]) / s, (py - at[1]) / s, 0 * px], -1) @ R - mid) / half, (np.array([0, 0, -1.0]) @ R) / half
    a, b = way @ way, start @ way
    out = np.sqrt(((start ** 2).sum(-1) - b * b / a).clip(0))
    into = 1 - out ** 2
    skull = (np.sqrt(0.5 * (into + np.sqrt(into ** 2 + C["skull"]["round"])) * a) - b) / a
    z, val, q = np.full(px.shape, -1e9), -(m[:, 2] - at[2]) / s, m[:, :2] / CELL
    for t in T:
        p = q[t]
        x0, y0 = np.floor(p.min(0) - 0.5).astype(int).clip(0)
        x1, y1 = np.minimum(np.ceil(p.max(0) + 0.5).astype(int), [W // CELL - 1, H // CELL - 1])
        det = (p[1, 1] - p[2, 1]) * (p[0, 0] - p[2, 0]) + (p[2, 0] - p[1, 0]) * (p[0, 1] - p[2, 1])
        if x1 < x0 or y1 < y0 or abs(det) < 1e-9:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5 - p[2, 0], np.arange(y0, y1 + 1) + 0.5 - p[2, 1])
        k0, k1 = ((p[1, 1] - p[2, 1]) * X + (p[2, 0] - p[1, 0]) * Y) / det, ((p[2, 1] - p[0, 1]) * X + (p[0, 0] - p[2, 0]) * Y) / det
        ok, part = (k0 >= 0) & (k1 >= 0) & (k0 + k1 <= 1), z[y0:y1 + 1, x0:x1 + 1]
        part[ok] = np.maximum(part[ok], (k0 * val[t[0]] + k1 * val[t[1]] + (1 - k0 - k1) * val[t[2]])[ok])
    face = (z > -1e8).astype(np.float32)
    off = np.where(face > 0, z - skull, 0).astype(np.float32)
    even = lambda f, cm: cv2.GaussianBlur(f, (0, 0), cm * s / CELL, borderType=cv2.BORDER_REPLICATE)
    sharp, know = even(off, C["sharp"]), even(face, C["sharp"])
    wide, much = even(sharp, C["wide"]), even(know, C["wide"])
    t = smooth(*C["rim"], much)
    up = skull + (1 - t) * wide * C["carry"] + t * sharp / know.clip(0.05)
    distance = max(C["nearest"], C["focal"] * H / s + 1)
    seen = max(C["seen"], distance)
    size = 1 + ((distance - up) / distance * seen / (seen - up) - 1) * (1 - smooth(*C["fade"], out))
    eye = at[:2] + (R @ np.array(C["eye"], float))[:2] * s
    got = []
    for i in range(0, len(points), 30000):
        u = (points[i:i + 30000] / CELL - 0.5).astype(np.float32)
        got.append(cv2.remap(size.astype(np.float32), u[None, :, 0], u[None, :, 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)[0])
    return eye + (points - eye) * np.concatenate(got)[:, None], eye


def check(path):
    find, (X, N) = tracker(), head(path)
    xy, d = look(X, 400, F * 10)
    skin = np.array([222, 178, 152.0])
    m = find(picture(xy, d, skin * light(N))[0])
    s = fit(m)[1]
    colour = paint(X, N, xy, m)
    X = X * (F * 10 / 400) / s  # a face of average size, as the lens counts
    X = X - [0, X[np.argmax(X[:, 2]), 1], X[:, 2].max() - 4]
    keep = X[:, 1] > -10.5
    X, N, colour, rows = X[keep], N[keep], colour[keep], []
    for distance in (25, 35):
        for yaw, pitch in POSES:
            a, b = np.radians([yaw, pitch])
            R = np.array([[1, 0, 0], [0, np.cos(b), -np.sin(b)], [0, np.sin(b), np.cos(b)]]) @ np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])
            xy, d = look(X @ R.T, distance)
            im, seen = picture(xy, d, (colour * light(N @ R.T)).clip(0, 255))
            m = find(im)
            if m is None:
                print(os.path.basename(path), distance, yaw, pitch, "no face found")
                continue
            seen = seen[X[seen, 1] > -8][::5]
            p, own, near = xy[seen], X[seen], d[seen]
            q, eye = moved(m, p)
            true = eye + (p - eye) * (near / distance * C["seen"] / (C["seen"] - distance + near))[:, None]
            side = (own[:, 2] <= -2.5) & (own[:, 2] > -10) & (own[:, 1] > -4)
            face = (own[:, 2] > -2.5) & (np.abs(own[:, 1]) < 9)
            nose = (np.abs(own[:, 0]) < 1.9) & (own[:, 2] > 0.8) & (own[:, 1] > -1.5) & (own[:, 1] < 4)

            def error(g):  # mm on the face; the size of the whole face does not count
                u, v = g - g[face].mean(0), true - true[face].mean(0)
                e = np.hypot(*(u * (u[face] * v[face]).sum() / (u[face] ** 2).sum() - v).T) * distance / F * 10
                return [np.median(e[face]), np.percentile(e[face], 90), np.median(e[nose]), np.median(e[side])]
            rows.append([abs(yaw), *error(p), *error(q)])
    return rows


def main():
    with ProcessPoolExecutor(2) as pool:
        r = np.array([row for rows in pool.map(check, sys.argv[1:]) for row in rows])
    for name, some in (("front, up to 25 degrees", r[r[:, 0] <= 25]), ("turned 35 to 50 degrees", r[r[:, 0] >= 35])):
        a, b = some[:, 1:5].mean(0), some[:, 5:].mean(0)
        print(name, len(some), "pictures |", " | ".join(f"{k} {x:.1f} -> {y:.1f} mm, {100 * y / x:.0f} % left" for k, x, y in zip(("face", "worst tenth", "nose", "ears"), a, b)))


if __name__ == "__main__":
    main()

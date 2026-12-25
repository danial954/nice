"""How much of the distortion of a phone held close does pwa/lips/camera.js take away? Checked where the answer is known.

Usage:  python -I tools/lab/lip_lens/camera_check.py <head.glb> [<head.glb> ...]
Whole heads (such as those of the nose library) are painted, turned and seen from 20 to 45 cm. The face tracker looks at that picture as
the lens does; the same calculation as in camera.js then moves every visible point, and each is compared with where a camera at
CAMERA.seen sees it. Numbers are read from camera.js, so the check follows it. Printed: the error in the face before and after, what of it
is left, how wide the sides of the face are, from the eye to the ear, against the whole width, and how far the background beside the head is
moved. First with the face in the middle of the picture, for each distance; then beside the middle, for both centres and both `sides`. "Shape"
does not count that the whole face leans like a flat picture, which a face beside the middle does for every camera.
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
POSES = [(0, 0), (20, 0), (0, -14), (38, 0)]
DISTANCES = (20, 28, 45)
PLACES = [(-80, -220), (80, 220), (-105, -40)]  # of the face against the middle of the picture, pixels, at 28 cm
V, T, BASIS = B.load()
T = T.astype(int)


def constants():
    text = open(os.path.join(B.OUT, "camera.js"), encoding="utf-8").read()
    body = re.search(r"export const CAMERA = \{(.*?)\n\};", text, re.S)[1]
    body = re.sub(r"//.*", "", body).replace("4 / 3", str(4 / 3))
    return json.loads(re.sub(r",(\s*})", r"\1", "{" + re.sub(r"(\w+):", r'"\1":', body) + "}"))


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


def moved(m, points, sides="held", to_picture=False):
    """What camera.js does to points of the picture (pixels), the place everything shrinks towards, and how far places beside the head move (cm)."""
    R, s, at = fit(m)
    y, x = np.mgrid[0:H // CELL, 0:W // CELL]
    p = np.stack([(x + 0.5) * CELL, (y + 0.5) * CELL], -1)
    loc = (m[:468] - at) @ R / s
    val = -(m[:468, 2] - at[2]) / s + np.tan(np.radians(C["tilt"])) * (C["level"] - loc[:, 1])
    z, q = np.full(x.shape, -1e9), m[:, :2] / CELL
    for t in T:
        k = q[t]
        x0, y0 = np.floor(k.min(0) - 0.5).astype(int).clip(0)
        x1, y1 = np.minimum(np.ceil(k.max(0) + 0.5).astype(int), [W // CELL - 1, H // CELL - 1])
        det = (k[1, 1] - k[2, 1]) * (k[0, 0] - k[2, 0]) + (k[2, 0] - k[1, 0]) * (k[0, 1] - k[2, 1])
        if x1 < x0 or y1 < y0 or abs(det) < 1e-9:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5 - k[2, 0], np.arange(y0, y1 + 1) + 0.5 - k[2, 1])
        k0, k1 = ((k[1, 1] - k[2, 1]) * X + (k[2, 0] - k[1, 0]) * Y) / det, ((k[2, 1] - k[0, 1]) * X + (k[0, 0] - k[2, 0]) * Y) / det
        ok, part = (k0 >= 0) & (k1 >= 0) & (k0 + k1 <= 1), z[y0:y1 + 1, x0:x1 + 1]
        part[ok] = np.maximum(part[ok], (k0 * val[t[0]] + k1 * val[t[1]] + (1 - k0 - k1) * val[t[2]])[ok])
    face = (z > -1e8).astype(np.float32)
    even = lambda f, cm: cv2.GaussianBlur(f.astype(np.float32), (0, 0), cm * s / CELL, borderType=cv2.BORDER_REPLICATE)
    sharp, know = even(np.where(face > 0, z, 0), C["sharp"]), even(face, C["sharp"])
    wide, much = even(sharp, C["wide"]), even(know, C["wide"])
    t = smooth(*C["known"], know)
    up = (1 - t) * wide / much.clip(0.01) + t * sharp / know.clip(0.01)
    t = smooth(*C["known"], much)
    up = (1 - t) * val[152] + t * up
    # the ball: distance from the lens, lens moved back
    focal, middle = C["focal"] * H, np.array([W / 2, H / 2])
    eye = at[:2] + (R @ np.array(C["eye"], float))[:2] * s
    ray = lambda v: (lambda d: d / np.linalg.norm(d, axis=-1, keepdims=True))(np.concatenate([(v - middle) / focal, np.ones(v.shape[:-1] + (1,))], -1))
    distance = max(C["nearest"], focal / s + 1)
    start = max(distance, C["strongest"])
    seen, d = max(C["seen"], start), ray(p)
    stop, rim = C["sides"][sides]["stop"], C["sides"][sides]["rim"]

    def seen_at(near):
        g = d * (start - near)[..., None] + ray(middle if to_picture else eye) * (seen - start)
        return g[..., :2] / g[..., 2:] * focal * (seen - stop) / (start - stop)
    to = p + seen_at(np.maximum(distance - (distance - up) / (d @ ray(eye)), stop)) - seen_at(np.full(up.shape, stop))
    # what stays where it is
    flat = (p - at[:2]) / s
    side, high = flat @ R[:2, 0], flat @ R[:2, 1]
    oval = np.stack([side, high - C["oval"]["mid"]], -1) / C["oval"]["half"]
    out = np.hypot(*np.moveaxis(oval, -1, 0))
    down = smooth(*C["below"], -oval[..., 1] / out.clip(0.001)) * (1 - smooth(*C["beside"], np.abs(side)))
    neck = 1 - smooth(0, C["neck"], (out - 1) * C["oval"]["half"][1])
    yaw = abs(np.degrees(np.arcsin(R[2, 0].clip(-1, 1))))
    share = ((1 - down) * smooth(*rim, much) + down * neck) * (1 - smooth(*C["turned"], yaw)) * smooth(0, C["edge"], np.minimum(p, [W, H] - p).min(-1) / s)
    way = ((to - p) * share[..., None]).astype(np.float32)
    beside = (face == 0) & (np.abs(side) > 6) & (np.abs(high) < 9) & (np.abs(side) < 14)
    u = (points / CELL - 0.5).astype(np.float32)
    got = [cv2.remap(way, u[None, i:i + 30000, 0], u[None, i:i + 30000, 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)[0] for i in range(0, len(u), 30000)]
    return points + np.concatenate(got), eye, np.hypot(*np.moveaxis(way, -1, 0))[beside].max() / s


def turned_by(yaw, pitch):
    a, b = np.radians([yaw, pitch])
    return np.array([[1, 0, 0], [0, np.cos(b), -np.sin(b)], [0, np.sin(b), np.cos(b)]]) @ np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])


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
    X, N, colour, rows, middle = X[keep], N[keep], colour[keep], [], np.array([W / 2, H / 2])
    cases = [(D, yaw, pitch, (0, 0)) for D in DISTANCES for yaw, pitch in POSES] + [(28, 0, 0, place) for place in PLACES]
    for distance, yaw, pitch, place in cases:
        R = turned_by(yaw, pitch)
        way = np.array([*np.array(place) / F, 1.0])
        way /= np.linalg.norm(way)
        side = np.cross([0, -1, 0], -way)
        side /= np.linalg.norm(side)
        A = X @ R.T @ np.stack([side, np.cross(-way, side), -way]) + way * distance  # the face looks at the lens

        def see(A):
            return middle + F * A[:, :2] / A[:, 2:]
        xy = see(A)
        im, seen = picture(xy, A[:, 2], (colour * light(N @ R.T)).clip(0, 255))
        m = find(im)
        if m is None:
            print(os.path.basename(path), distance, yaw, pitch, place, "no face found")
            continue
        seen = seen[X[seen, 1] > -8]
        marks = [127, 33, 263, 356]  # ear, eye, eye, ear
        near = np.array([np.argsort(np.hypot(*(xy[seen] - m[i, :2]).T))[:6] for i in marks])
        some = seen[::5]
        p, own = np.concatenate([xy[some], xy[seen][near].mean(1)]), X[some]
        face = (own[:, 2] > -2.5) & (np.abs(own[:, 1]) < 9)
        nose = (np.abs(own[:, 0]) < 1.9) & (own[:, 2] > 0.8) & (own[:, 1] > -1.5) & (own[:, 1] < 4)
        for to_picture in ((False, True) if any(place) else (False,)):
            far = see(A + (np.array([0, 0, 1.0]) if to_picture else way) * (C["seen"] - distance))
            true = far[some]

            def error(g):  # mm on the face; the size of the whole face does not count
                g, (a, b, c, e) = g[:len(some)], g[len(some):]
                u, v = g - g[face].mean(0), true - true[face].mean(0)
                mm = distance / F * 10
                size = np.sqrt((v[face] ** 2).sum() / (u[face] ** 2).sum())
                e1 = np.hypot(*(u * (u[face] * v[face]).sum() / (u[face] ** 2).sum() - v).T) * mm / size
                f = np.column_stack([g, np.ones(len(g))]) @ cv2.findHomography(g[face], true[face], 0)[0].T
                e2 = np.hypot(*(f[:, :2] / f[:, 2:] - true).T) * mm / size
                return [np.median(e1[face]), np.percentile(e1[face], 90), np.median(e1[nose]), np.percentile(e2[face], 75), 100 - 100 * np.hypot(*(b - c)) / np.hypot(*(a - e))]
            for sides in C["sides"]:
                q, _, beside = moved(m, p, sides, to_picture)
                rows.append([distance, abs(yaw), any(place), to_picture, sides == "free", beside * 10, *error(p), *error(q), error(np.concatenate([true, far[seen][near].mean(1)]))[4]])
    return rows


def main():
    with ProcessPoolExecutor(2) as pool:
        r = np.array([row for rows in pool.map(check, sys.argv[1:]) for row in rows], float)

    def tell(name, some):
        if len(some):
            a, b = some[:, 6:11].mean(0), some[:, 11:16].mean(0)
            print(f"{name} {len(some):2d} |", " | ".join(f"{k} {x:.1f} -> {y:.1f}" for k, x, y in zip(("face", "worst tenth", "nose", "shape"), a, b)),
                  f"mm | sides {a[4]:.0f} -> {b[4]:.0f}, true {some[:, 16].mean():.0f} % | beside the head at most {some[:, 5].max():.1f} mm")
    held, middle = r[:, 4] == 0, r[:, 2] == 0
    for distance in DISTANCES:
        for name, turned in (("front ", r[:, 1] <= 25), ("turned", r[:, 1] > 25)):
            tell(f"{distance} cm {name}", r[turned & held & middle & (r[:, 0] == distance)])
    for centre in (0, 1):
        for free in (0, 1):
            tell(f"beside the middle, centre {('face   ', 'picture')[centre]}, sides {('held', 'free')[free]}", r[~middle & (r[:, 3] == centre) & (r[:, 4] == free)])


if __name__ == "__main__":
    main()

"""Can a plain lens (warp + light, no neural network) reach the look of an AI lip-filler edit? Still-photo test.

Usage:  python -I tools/lab/lip_lens/simple_lens.py <aligned dir from compare_front.py> <out dir> <edited name> [<edited name> ...]

For each edit the lens gets only two numbers from it, the growth of the upper and the lower lip; everything else
(shape of the push, falloff, light) is fixed, as it would be in a live lens. Writes rows of original | lens | edit.
Faces: never commit the output.
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "reality_check"))

import cv2  # noqa: E402
import numpy as np  # noqa: E402
from mediapipe.tasks.python import BaseOptions, vision  # noqa: E402
from PIL import Image  # noqa: E402
from scipy.interpolate import RBFInterpolator  # noqa: E402

import compare_front as F  # noqa: E402

UP_OUT = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291]
UP_IN = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308]
LO_IN = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308]
LO_OUT = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291]
STILL = [1, 2, 98, 327, 64, 294, 205, 425, 50, 280, 207, 427, 214, 434, 210, 430, 169, 394, 152, 148, 377, 199, 200, 175, 171, 396, 57, 287]


def thickness(p):
    """Mean height of the upper and the lower red lip over the middle part of the mouth."""
    m = slice(3, 8)
    f = lambda a, b: np.linalg.norm(p[a][m] - p[b][m], axis=1).mean()
    return f(UP_OUT, UP_IN), f(LO_OUT, LO_IN)


def lens(img, p, up, low, light=1.0):
    """Pushes the outer lip lines away from the mouth line and re-lights the fuller lips."""
    h, w = img.shape[:2]
    push = lambda o, i, k: (p[o] - p[i]) * k * np.sin(np.linspace(0, np.pi, 11))[:, None] ** 0.6
    d_up, d_lo = push(UP_OUT, UP_IN, up), push(LO_OUT, LO_IN, low)
    src = np.vstack([p[UP_OUT], p[LO_OUT][1:-1], p[UP_IN], p[LO_IN][1:-1], p[STILL]])
    dst = np.vstack([p[UP_OUT] + d_up, p[LO_OUT][1:-1] + d_lo[1:-1], p[UP_IN], p[LO_IN][1:-1], p[STILL]])
    x0, y0 = np.floor(dst.min(0)).astype(int)
    x1, y1 = np.ceil(dst.max(0)).astype(int)
    gx, gy = np.meshgrid(np.arange(x0, x1, 4), np.arange(y0, y1, 4))
    q = np.stack([gx.ravel(), gy.ravel()], 1).astype(float)
    back = RBFInterpolator(dst, src - dst, kernel="thin_plate_spline", smoothing=0.5)(q).reshape(*gx.shape, 2)
    full = cv2.resize(back.astype(np.float32), (x1 - x0, y1 - y0), interpolation=cv2.INTER_CUBIC)
    edge = np.zeros((y1 - y0, x1 - x0), np.uint8)
    cv2.fillConvexPoly(edge, cv2.convexHull((p[STILL] - [x0, y0]).astype(np.int32)), 1)
    fade = np.clip(cv2.distanceTransform(edge, cv2.DIST_L2, 5) / 30, 0, 1)[..., None]
    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    m = np.stack([xx, yy], 2) + full * fade
    out = img.astype(np.float32).copy()
    out[y0:y1, x0:x1] = cv2.remap(img, m[..., 0], m[..., 1], cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)

    # Light: no new edges, only what fuller lips do to the picture that is already there.
    amount = min(1.0, 0.45 + 2.5 * (up + low) / 2) * light
    unit = np.linalg.norm(p[61] - p[291]) / 100

    def region(*polys):
        m = np.zeros((h, w), np.float32)
        for q in polys:
            cv2.fillPoly(m, [q.astype(np.int32)], 1.0, cv2.LINE_AA)
        return m

    upper = region(np.vstack([p[UP_OUT] + d_up, p[UP_IN][::-1]]))
    lower = region(np.vstack([p[LO_OUT] + d_lo, p[LO_IN][::-1]]))
    lips = cv2.GaussianBlur(np.maximum(upper, lower), (0, 0), 1.6 * unit)
    lab = cv2.cvtColor((out.clip(0, 255) / 255).astype(np.float32), cv2.COLOR_RGB2LAB)
    soft = cv2.GaussianBlur(lab[..., 0], (0, 0), 5 * unit)
    fine = lab[..., 0] - soft
    lab[..., 0] += lips * amount * (0.55 * fine.clip(0) + 0.25 * fine.clip(None, 0))  # wetter highlights, deeper creases
    c = (p[14] + p[17] + d_lo[5]) / 2
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    lab[..., 0] += lips * amount * 2.5 * np.exp(-((xx - c[0]) / (17 * unit)) ** 2 - ((yy - c[1] + 2 * unit) / (6 * unit)) ** 2)
    lab[..., 1] += lips * amount * 3.5  # a little more red
    below = np.clip(cv2.GaussianBlur(np.roll(lower, int(5 * unit), 0), (0, 0), 3.5 * unit) - cv2.GaussianBlur(lower, (0, 0), 1.5 * unit), 0, 1)
    lab[..., 0] -= below * amount * 5  # shadow under the lower lip
    out = cv2.cvtColor(lab, cv2.COLOR_LAB2RGB) * 255
    return np.clip(out, 0, 255).astype(np.uint8)


def main():
    src, out, *names = sys.argv[1:]
    os.makedirs(out, exist_ok=True)
    read = lambda n: np.ascontiguousarray(np.asarray(Image.open(os.path.join(src, n + "__aligned.png")).convert("RGB")))
    det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=F.MODEL)))
    mean = lambda im: np.mean([q for q in F.repeated(det, im, 8) if q is not None], axis=0)
    base = read("front")
    p = mean(base)
    t0 = thickness(p)
    rows = []
    for n in names:
        edit = read(n)
        t1 = thickness(mean(edit))
        k = [b / a - 1 for a, b in zip(t0, t1)]
        mine = lens(base, p, *k)
        t2 = thickness(mean(mine))
        lip = np.zeros(base.shape[:2], np.uint8)
        cv2.fillPoly(lip, [np.vstack([p[UP_OUT], p[LO_OUT][::-1]]).astype(np.int32)], 1)
        near = cv2.dilate(lip, np.ones((25, 25), np.uint8)) > 0
        diff = lambda a, b: np.abs(cv2.GaussianBlur(a, (0, 0), 1.5).astype(float) - cv2.GaussianBlur(b, (0, 0), 1.5))[near].mean()
        col = lambda im: im[cv2.erode(lip, np.ones((7, 7), np.uint8)) > 0].mean(0).round().astype(int)
        print("%s: upper lip %+.0f %%, lower lip %+.0f %% | lens measured %+.0f / %+.0f %%" % (n, *(100 * np.array(k)), *(100 * (b / a - 1) for a, b in zip(t0, t2))))
        print("   pixel difference to the edit in the lip area: original %.1f, lens %.1f | mean lip RGB original %s lens %s edit %s" % (diff(base, edit), diff(mine, edit), col(base), col(mine), col(edit)))
        Image.fromarray(mine).save(os.path.join(out, "lens_%s.png" % n))
        c = p[[61, 291]].mean(0).astype(int)
        r = int(np.linalg.norm(p[61] - p[291]) * 0.72)
        cut = lambda im: cv2.resize(im[c[1] - int(r * 0.72):c[1] + int(r * 0.72), c[0] - r:c[0] + r], (760, 547), interpolation=cv2.INTER_CUBIC)
        rows.append(np.hstack([cut(base), cut(mine), cut(edit)]))
    Image.fromarray(np.vstack(rows)).save(os.path.join(out, "lens_vs_edit.jpg"), quality=93)


if __name__ == "__main__":
    main()

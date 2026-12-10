"""Library nose on a front photo: width profile fitting + photo warp (no generative image model).

Usage (repo root, lab venv):
  python -I tools/lab/nose_library/apply_front.py <front.jpg> <out_dir> <ref_*.glb> [<ref_*.glb> ...]

  1. MediaPipe landmarks give the owner's current nose edge (alar / side-wall points, both sides).
  2. The library mesh gives the nose's half-width per height: a height field of the face, minus its
     own heavy blur, thresholded; the connected component around the dorsum is the nose, its extent
     per row is the width. Heights are normalised by the nasion-subnasale length, widths likewise.
  3. Target half-width of each edge landmark = mesh half-width at the same normalised height times
     the owner's nasion(168)-subnasale(2) length in the photo.
  4. The horizontal displacement of the edge landmarks (zero anchors around, Gaussian RBF) is inverted
     and applied to the photo with cv2.remap: only the owner's own pixels are moved.
"""
import os
import sys

import cv2
import numpy as np
from PIL import Image, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "nose_relight"))
import relight as R  # noqa: E402
from apply_profile import RBF, to8  # noqa: E402
from glbio import load_glb  # noqa: E402
import relight_nose as RN  # noqa: E402

# (left, right, role) MediaPipe indices on the nose edge, top to bottom
EDGE = [(188, 412), (236, 456), (198, 420), (131, 360), (49, 279), (129, 358)]
Y_N, Y_SN = 0.34, 0.03  # nasion / subnasale heights of the library heads (see library_outline)


def mesh_halfwidths(path, res=0.002):
    """Half-width of the nose component per height row: returns (ys, left, right) in mesh units."""
    V, _, _ = load_glb(path)
    sel = (np.abs(V[:, 0]) < 0.3) & (V[:, 1] > -0.2) & (V[:, 1] < 0.6) & (V[:, 2] > 0.2)
    P = V[sel]
    nx, ny = int(0.6 / res), int(0.8 / res)
    ix = ((P[:, 0] + 0.3) / res).astype(int)
    iy = ((0.6 - P[:, 1]) / res).astype(int)
    Z = np.full(ny * nx, -1.0, np.float32)
    np.maximum.at(Z, iy * nx + ix, P[:, 2].astype(np.float32))
    Z = Z.reshape(ny, nx)
    hole = (Z < 0).astype(np.uint8)
    Zf = cv2.inpaint(np.where(Z < 0, 0, Z).astype(np.float32), hole, 3, cv2.INPAINT_NS)
    h = Zf - cv2.GaussianBlur(Zf, (0, 0), 0.07 / res)
    mask = (h > 0.015).astype(np.uint8)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    _, lab = cv2.connectedComponents(mask)
    comp = lab == lab[int((0.6 - 0.2) / res), nx // 2]
    ys = np.arange(Y_SN, Y_N + 1e-9, 0.01)
    L, Rr = [], []
    for y in ys:
        xs = np.flatnonzero(comp[int((0.6 - y) / res)])
        L.append((nx // 2 - xs.min()) * res if len(xs) else 0.0)
        Rr.append((xs.max() - nx // 2) * res if len(xs) else 0.0)
    L, Rr = np.array(L), np.array(Rr)
    env = lambda a: np.array([a[max(i - 2, 0):i + 3].max() for i in range(len(a))])  # noqa: E731  (nostril floor dips)
    return ys, env(L), env(Rr)


def apply(img, lm, ref, sigma_k=0.28):
    hgt, wid = img.shape[:2]
    ys, wl, wr = mesh_halfwidths(ref)
    hw = (wl + wr) / 2  # symmetric target
    Lm = Y_N - Y_SN
    n_pt, sn_pt = lm[168, :2], lm[2, :2]
    Lf = np.linalg.norm(sn_pt - n_pt)
    cx = (lm[168, 0] + lm[2, 0]) / 2
    src, d = [], []
    info = []
    for a, b in EDGE:
        for idx, sgn in ((a, -1), (b, 1)):
            p = lm[idx, :2]
            t = np.clip((sn_pt[1] - p[1]) / (sn_pt[1] - n_pt[1]), 0, 1)
            h_t = np.interp(t, (ys - Y_SN) / Lm, hw) * Lf / Lm
            cur = sgn * (p[0] - cx)
            dx = sgn * (h_t - cur)
            src.append(p)
            d.append([dx, 0.0])
            info.append((idx, round(t, 2), round(cur, 1), round(h_t, 1)))
    src, d = np.array(src), np.array(d)
    # zero anchors: eye corners, cheeks, lips, forehead side, mid line above/below the nose
    anchors = []
    for off in (0.9, 1.4):
        for k in (-1, 1):
            for yy in (-0.5, -0.2, 0.2, 0.5, 0.9):
                anchors.append([cx + k * off * Lf, sn_pt[1] - yy * Lf])
    anchors += [[cx, n_pt[1] - 0.3 * Lf], [cx, sn_pt[1] + 0.45 * Lf], [cx - 0.3 * Lf, sn_pt[1] + 0.45 * Lf], [cx + 0.3 * Lf, sn_pt[1] + 0.45 * Lf]]
    anchors = np.array(anchors)
    f = RBF(np.vstack([src, anchors]), np.vstack([d, np.zeros((len(anchors), 2))]), sigma_k * Lf, lam=0.05)
    half = int(1.7 * Lf)
    x0, x1 = max(int(cx - half), 0), min(int(cx + half), wid)
    y0, y1 = max(int(sn_pt[1] - 1.5 * Lf), 0), min(int(sn_pt[1] + 0.8 * Lf), hgt)
    gy, gx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    P = np.stack([gx.ravel(), gy.ravel()], 1).astype(np.float64)
    disp = f(P).reshape(y1 - y0, x1 - x0, 2).astype(np.float32)
    print('   max displacement %.1f px, at nose edge %.1f' % (np.abs(disp).max(), np.abs(d).max()))
    sx, sy = R.invert(np.ascontiguousarray(disp[..., 0]), np.ascontiguousarray(disp[..., 1]))
    lin = (img.astype(np.float32) / 255.0) ** 2.2
    res = lin.copy()
    res[y0:y1, x0:x1] = cv2.remap(lin[y0:y1, x0:x1], sx, sy, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    # old nostrils / lobule / columella after the warp: the model may repaint there too
    base_ids = [129, 358, 98, 327, 97, 326, 2, 60, 290, 240, 460, 64, 294, 219, 439, 166, 392, 59, 289, 45, 275, 4, 1]
    bp = lm[base_ids, :2]
    cover = bp + f(bp)
    V, Nm, _ = load_glb(ref)
    s = Lf / Lm
    Pm = np.stack([cx + V[:, 0] * s, sn_pt[1] - (V[:, 1] - Y_SN) * s, V[:, 2] * s], 1)
    Ni = np.stack([Nm[:, 0], -Nm[:, 1], Nm[:, 2]], 1)
    lit, dbg = RN.relight(res, Pm, Ni, RN.nose_vertex_weight(V), (x0, y0, x1, y1), Lf, ramp=np.clip((0.345 - V[:, 1]) / 0.05, 0, 1))
    lit = dict(lit, preview=dbg['preview'])
    return res, lit, dict(box=(x0, y0, x1, y1), info=info, Lf=Lf, dbg=dbg, cover=cover, warp=res)


def main(path, out_dir, refs):
    os.makedirs(out_dir, exist_ok=True)
    img = np.asarray(ImageOps.exif_transpose(Image.open(path)).convert("RGB"))
    lm = R.landmarks(img)
    base = os.path.splitext(os.path.basename(path))[0]
    for ref in refs:
        name = os.path.splitext(os.path.basename(ref))[0]
        res0, res, info = apply(img, lm, ref)
        print(name, "N-Sn px %.0f" % info["Lf"])
        for r in info["info"]:
            print("   lm %d t=%.2f  current half-width %.1f -> target %.1f" % r)
        x0, y0, x1, y1 = info["box"]
        Image.fromarray(to8(res0)).save(os.path.join(out_dir, f"{base}__{name}__warp_only.jpg"), quality=95)
        for key, im in res.items():
            tag = {"preview": "shade_preview"}.get(key, key) if isinstance(key, str) else "c%.1f" % key
            Image.fromarray(to8(im)).save(os.path.join(out_dir, f"{base}__{name}__{tag}.jpg"), quality=95)
        od = RN.export_ai(out_dir, "front", name, res0, info["box"], info["dbg"], info["Lf"], info["cover"], inside=None)
        od_b = RN.export_ai(out_dir, "front", name + "_B", res0, info["box"], info["dbg"], info["Lf"], info["cover"], inside=None, guide_lin=res["flat"])
        print("AI inputs:", od, od_b)
        res = res[0.6]
        out = to8(res)
        Image.fromarray(out).save(os.path.join(out_dir, f"{base}__{name}.jpg"), quality=95)
        Image.fromarray(np.hstack([img[y0:y1, x0:x1], out[y0:y1, x0:x1]])).save(
            os.path.join(out_dir, f"{base}__{name}__cmp.jpg"), quality=95)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3:])

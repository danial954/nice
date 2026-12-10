"""Library nose on a profile photo: outline fitting + photo warp (no generative image model).

Usage (repo root, lab venv):
  python -I tools/lab/nose_library/apply_profile.py <profile.jpg> <out_dir> <ref_*.glb> [<ref_*.glb> ...]

  1. Photo outline (person segmentation -> edge-snapped contour -> face chain) gives N, Sn, Prn,
     exactly as relight_profile.py does.
  2. The library nose: the mesh midline silhouette N -> Prn -> Sn (front-most z per height).
  3. Similarity that maps the mesh's N and Sn onto the photo's (scale = the owner's N-Sn length),
     so the library nose is the owner-sized version of the chosen form.
  4. The displacement from the photo's outline to the library outline (arc-length matched on
     both halves, N->Prn and Prn->Sn), spread by a Gaussian RBF with zero anchors on the face
     behind the nose, above N and below Sn and in the background in front; inverted and applied
     with cv2.remap to the photo itself. Only the owner's own pixels are moved: nothing is
     synthesised, the photo's skin texture, grain and light are kept.
"""
import os
import sys

import cv2
import numpy as np
from PIL import Image, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "nose_relight"))
sys.path.insert(0, os.path.join(HERE, "..", "accuracy"))
import measure_refs as MR  # noqa: E402
import relight as R  # noqa: E402
import relight_profile as RP  # noqa: E402
import silhouette as S  # noqa: E402
import profile_targets as PT  # noqa: E402
from glbio import load_glb  # noqa: E402
import relight_nose as RN  # noqa: E402
from mediapipe.tasks.python import BaseOptions, vision  # noqa: E402


def photo_outline(img):
    hgt, wid = img.shape[:2]
    opts = vision.ImageSegmenterOptions(base_options=BaseOptions(model_asset_path=MR.SEG), output_confidence_masks=True)
    with vision.ImageSegmenter.create_from_options(opts) as seg:
        person = MR.segment(seg, img)
    c, border = S.refined_contour(img, person, edge_radius=max(4.0, 0.012 * wid))
    chains = S.face_chains(c, border)
    facing = S.facing_from_contour(chains, wid)
    chain = max(chains, key=lambda ch: (np.sign(ch[:, 0].mean() - ch[0, 0]) == facing, len(ch)))
    pts = S.profile_points(chain, facing)
    pts["Sn"] = PT.subnasale_point(chain, pts, facing)
    iN = int(np.argmin(np.linalg.norm(chain - pts["N"], axis=1)))
    iS = int(np.argmin(np.linalg.norm(chain - pts["Sn"], axis=1)))
    inside = np.zeros((hgt, wid), np.float32)
    cv2.fillPoly(inside, [np.round(c).astype(np.int32)], 1.0)
    return chain, iN, iS, facing, inside


def library_outline(path, facing):
    """Mesh midline silhouette from N to Sn, in side coordinates (forward, down), N first."""
    V, _, _ = load_glb(path)
    P = V[np.abs(V[:, 0]) < 0.01]
    ys = np.arange(-0.02, 0.45, 0.002)
    z = np.array([(lambda b: b.max() if len(b) else np.nan)(P[(P[:, 1] >= y - 0.002) & (P[:, 1] < y + 0.004), 2]) for y in ys])
    ok = ~np.isnan(z)
    z = np.interp(ys, ys[ok], z[ok])
    k = np.ones(5) / 5
    z = np.convolve(np.pad(z, 2, mode="edge"), k, mode="valid")
    sel = lambda a, b: (ys >= a) & (ys <= b)  # noqa: E731
    iN = np.flatnonzero(sel(0.28, 0.40))[np.argmin(z[sel(0.28, 0.40)])]
    iS = np.flatnonzero(sel(-0.01, 0.07))[np.argmin(z[sel(-0.01, 0.07)])]
    iT = np.flatnonzero(sel(0.05, 0.25))[np.argmax(z[sel(0.05, 0.25)])]
    ii = np.arange(iN, iS - 1, -1)  # N (high) down to Sn
    out = np.stack([facing * z[ii], -ys[ii]], axis=1)
    return out, int(np.flatnonzero(ii == iT)[0])


def sim2(a0, a1, b0, b1):
    """Rotation + uniform scale + translation taking a0->b0 and a1->b1 (no reflection)."""
    u, v = a1 - a0, b1 - b0
    zc = complex(v[0], v[1]) / complex(u[0], u[1])
    A = np.array([[zc.real, -zc.imag], [zc.imag, zc.real]])
    return A, b0 - A @ a0


class RBF:
    def __init__(self, src, d, sigma, lam=1e-3):
        self.c, self.s = src, sigma
        K = np.exp(-((src[:, None] - src[None]) ** 2).sum(-1) / sigma ** 2)
        self.w = np.linalg.solve(K + lam * np.eye(len(src)), d)

    def __call__(self, p):
        out = np.empty((len(p), 2))
        for i in range(0, len(p), 20000):
            q = p[i:i + 20000]
            out[i:i + 20000] = np.exp(-((q[:, None] - self.c[None]) ** 2).sum(-1) / self.s ** 2) @ self.w
        return out


def inward(chain, i, facing):
    return np.array([-facing, 0.0])


def apply(img, chain, iN, iS, facing, ref, inside=None, n=24, sigma_k=0.32, lam=2e-3):
    hgt, wid = img.shape[:2]
    ph_up, ph_dn, ph_prn = RP.nose_arcs(chain, iN, iS, facing, n=n, closed=False)
    L = np.linalg.norm(ph_prn - chain[iN])
    ph_up, ph_dn = RP.resample(np.vstack([ph_up]), n), RP.resample(np.vstack([ph_dn]), n)
    src = np.vstack([ph_up, ph_dn[1:]])

    out, iT = library_outline(ref, facing)
    A, t = sim2(out[0], out[-1], chain[iN], chain[iS])
    tgt_full = out @ A.T + t
    tgt_up = RP.resample(tgt_full[:iT + 1], n)
    tgt_dn = RP.resample(tgt_full[iT:], n)
    tgt = np.vstack([tgt_up, tgt_dn[1:]])

    # zero anchors: behind the nose, above N / below Sn along the chain, in front of the outline
    anchors = []
    back = np.array([-facing, 0.0])
    for p in src[::3]:
        for k in (0.35, 0.7, 1.1):
            anchors.append(p + back * k * L)
        anchors.append(p - back * 0.9 * L)
    for i0, sgn in ((iN, -1), (iS, 1)):
        for k in (0.0, 0.25, 0.5):
            j = i0 + sgn * int(k * L)
            if 0 <= j < len(chain):
                anchors.append(chain[j] if k > 0 else chain[i0])
    anchors = np.array(anchors)
    cs = np.vstack([src, anchors])
    d = np.vstack([tgt - src, np.zeros((len(anchors), 2))])
    f = RBF(cs, d, sigma_k * L, lam=lam)

    cx, cy = (chain[iN] + chain[iS] + ph_prn) / 3
    half = int(2.6 * L)
    x0, x1 = max(int(cx - half), 0), min(int(cx + half), wid)
    y0, y1 = max(int(cy - half), 0), min(int(cy + half), hgt)
    gy, gx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    P = np.stack([gx.ravel(), gy.ravel()], 1).astype(np.float64)
    disp = f(P).reshape(y1 - y0, x1 - x0, 2).astype(np.float32)
    sx, sy = R.invert(np.ascontiguousarray(disp[..., 0]), np.ascontiguousarray(disp[..., 1]))
    lin = (img.astype(np.float32) / 255.0) ** 2.2
    crop = lin[y0:y1, x0:x1]
    mp_x, mp_y = sx, sy
    # sx, sy are in crop coordinates: invert() works on the crop grid starting at 0,0
    warped = cv2.remap(crop, mp_x, mp_y, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    res = lin.copy()
    # the displacement fades to zero at the crop border (anchors), so a straight paste is seamless
    res[y0:y1, x0:x1] = warped
    # re-light with the library head's own normals, placed with the same similarity
    V, Nm, _ = load_glb(ref)
    sc = np.sqrt(abs(np.linalg.det(A)))
    Pm = np.c_[np.stack([facing * V[:, 2], -V[:, 1]], 1) @ A.T + t, -facing * V[:, 0] * sc]
    Ni = np.stack([facing * Nm[:, 2], -Nm[:, 1], -facing * Nm[:, 0]], 1)
    ins = None
    if inside is not None:
        ins = np.zeros_like(inside)
        ins[y0:y1, x0:x1] = cv2.remap(inside[y0:y1, x0:x1], sx, sy, cv2.INTER_LINEAR)
    lit, dbg = RN.relight(res, Pm, Ni, RN.nose_vertex_weight(V), (x0, y0, x1, y1), L, inside=ins, ramp=np.clip((0.345 - V[:, 1]) / 0.05, 0, 1))
    lit = dict(lit, preview=dbg['preview'])
    return res, lit, dict(dbg=dbg, cover=None, ins=ins, L=L, box=(x0, y0, x1, y1), src=src, tgt=tgt, prn=ph_prn)


def to8(lin):
    return (np.clip(lin, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8)


def main(path, out_dir, refs):
    os.makedirs(out_dir, exist_ok=True)
    img = np.asarray(ImageOps.exif_transpose(Image.open(path)).convert("RGB"))
    chain, iN, iS, facing, inside = photo_outline(img)
    print("facing", facing, "N", chain[iN], "Sn", chain[iS])
    panels = []
    base = os.path.splitext(os.path.basename(path))[0]
    for ref in refs:
        name = os.path.splitext(os.path.basename(ref))[0]
        res0, res, info = apply(img, chain, iN, iS, facing, ref, inside)
        x0, y0, x1, y1 = info["box"]
        Image.fromarray(to8(res0)).save(os.path.join(out_dir, f"{base}__{name}__warp_only.jpg"), quality=95)
        for key, im in res.items():
            tag = {"preview": "shade_preview"}.get(key, key) if isinstance(key, str) else "c%.1f" % key
            Image.fromarray(to8(im)).save(os.path.join(out_dir, f"{base}__{name}__{tag}.jpg"), quality=95)
        od = RN.export_ai(out_dir, "profile", name, res0, info["box"], info["dbg"], info["L"], None, inside=info["ins"])
        od_b = RN.export_ai(out_dir, "profile", name + "_B", res0, info["box"], info["dbg"], info["L"], None, inside=info["ins"], guide_lin=res["flat"])
        print("AI inputs:", od, od_b)
        res = res[0.6]
        out = to8(res)
        Image.fromarray(out).save(os.path.join(out_dir, f"{base}__{name}.jpg"), quality=95)
        before = img[y0:y1, x0:x1].copy()
        after = out[y0:y1, x0:x1].copy()
        for im, pts, col in ((before, info["tgt"], (0, 255, 0)), (before, info["src"], (255, 0, 0))):
            cv2.polylines(im, [np.round(pts - [x0, y0]).astype(np.int32)], False, col, 1, cv2.LINE_AA)
        panels.append(np.hstack([before, after]))
        Image.fromarray(np.hstack([img[y0:y1, x0:x1], after])).save(os.path.join(out_dir, f"{base}__{name}__cmp.jpg"), quality=95)
    Image.fromarray(np.vstack(panels)).save(os.path.join(out_dir, f"{base}__debug.jpg"), quality=92)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3:])

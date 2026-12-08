"""Nose re-shading with the dense Blender template (front view).

Usage (repo root, lab venv):
  python -I tools/lab/nose_relight/relight3d.py <nose_template.bin> <front.jpg> <out_dir>

  1. Template = the MPFB face (mpfb_template.py -> template_asset.py), placed on the photo by an
     affine fit of its 468 landmarks to the photo's plus a Gaussian-RBF correction (rbf_place).
  2. Styles (nose_styles.py) deform the template in template space; the change is mapped to the
     photo with the linear part of the fit.
  3. The template is splatted into the image (z-buffer) -> normal maps for the current and the
     target nose -> shading with spherical-harmonics light fitted on the skin.
  4. warp / ratio / freq outputs as in relight.py, composited only where the template moved.
"""
import os
import sys

import cv2
import numpy as np
from PIL import Image, ImageOps

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import guides as G  # noqa: E402
import nose_styles as NS  # noqa: E402
import port_check as PC  # noqa: E402
import relight as R  # noqa: E402
import template_asset as TA  # noqa: E402


def vertex_normals(P, T):
    fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    vn = np.zeros_like(P)
    for k in range(3):
        np.add.at(vn, T[:, k], fn)
    vn /= np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-12)
    if vn[:, 2].mean() < 0:  # towards the camera
        vn = -vn
    return vn


def rbf_place(V, C, L, sigma=0.012, lam=0.3):
    """Affine canonical -> landmarks plus a smooth Gaussian-RBF correction of the residuals.
    Landmarks that do not fit (e.g. eye contour points that landed in the template's eye holes)
    are left out: residual above 3x the median after a first affine fit."""
    M, off = affine(C, L)
    r = np.linalg.norm(L - (C @ M.T + off), axis=1)
    ok = r < max(3 * np.median(r), 1e-9)
    C, L = C[ok], L[ok]
    M, off = affine(C, L)
    res = L - (C @ M.T + off)
    K = np.exp(-(((C[:, None] - C[None]) ** 2).sum(-1)) / sigma ** 2)
    w = np.linalg.solve(K + lam * np.eye(len(C)), res)
    out = V @ M.T + off
    for s in range(0, len(V), 5000):
        v = V[s:s + 5000]
        out[s:s + 5000] += np.exp(-(((v[:, None] - C[None]) ** 2).sum(-1)) / sigma ** 2) @ w
    return out, M


def affine(src, dst):
    X = np.hstack([src, np.ones((len(src), 1))])
    M = np.linalg.lstsq(X, dst, rcond=None)[0]
    return M[:3].T, M[3]


def splat(P, attrs, shape, keep, tol=2.0):
    """Z-buffered bilinear splat of per-vertex attrs (N,K) at P (x, y, z); hole-filled."""
    hgt, wid = shape
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ok = keep & (x >= 0) & (y >= 0) & (x < wid - 1) & (y < hgt - 1)
    ix, iy = np.round(x).astype(int), np.round(y).astype(int)
    zb = np.full(shape, -np.inf)
    np.maximum.at(zb, (iy[ok], ix[ok]), z[ok])
    zb = cv2.dilate(zb.astype(np.float32), np.ones((3, 3), np.uint8))
    vis = ok.copy()
    tol = np.broadcast_to(np.asarray(tol, float), z.shape)
    vis[ok] = z[ok] >= zb[iy[ok], ix[ok]] - tol[ok]
    K = attrs.shape[1]
    acc = np.zeros((hgt, wid, K + 1), np.float64)
    x0, y0 = np.floor(x[vis]).astype(int), np.floor(y[vis]).astype(int)
    fx, fy = x[vis] - x0, y[vis] - y0
    a = np.hstack([attrs[vis], np.ones((vis.sum(), 1))])
    for dx, dy, w in ((0, 0, (1 - fx) * (1 - fy)), (1, 0, fx * (1 - fy)), (0, 1, (1 - fx) * fy), (1, 1, fx * fy)):
        np.add.at(acc, (y0 + dy, x0 + dx), a * w[:, None])
    out = np.zeros((hgt, wid, K + 1))
    for sig in (0.0, 1.0, 2.0, 4.0):
        b = acc if sig == 0 else cv2.GaussianBlur(acc.astype(np.float32), (0, 0), sig).astype(np.float64)
        fill = (out[..., K] < 0.3) & (b[..., K] > (0.05 if sig == 0 else 2e-3))
        out[fill] = b[fill] / b[fill][:, K:K + 1]
        out[fill, K] = 1
    cov = out[..., K] > 0
    return out[..., :K], cov


def main(asset, path, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    V, T, C, c_ok, _ = TA.read(asset)  # template space, visible surface only

    img = np.asarray(ImageOps.exif_transpose(Image.open(path)).convert("RGB"))
    lin = (img.astype(np.float32) / 255.0) ** 2.2
    hgt, wid = lin.shape[:2]
    lm_full = R.landmarks(img)
    lm = lm_full[:468]
    frame = R.NoseFrame(lm_full)
    P, Mlin = rbf_place(V, C[c_ok], lm[c_ok])
    scale = abs(np.linalg.det(Mlin)) ** (1 / 3)
    # underside of the nose (nostrils, columella base): taken from the photo, not re-shaded
    VN = vertex_normals(V, T)
    tz = (C[NS.NASION, 1] - V[:, 1]) / (C[NS.NASION, 1] - C[NS.SUBNASALE, 1])
    under = ((VN[:, 1] > 0.35) & (tz > 0.7)).astype(np.float64)

    def render(Pu):
        N = vertex_normals(Pu, T)
        front = N[:, 2] > 0.05
        # depth tolerance grows with the slope (a steep surface spans many z per pixel)
        tol = np.clip(2.0 + 2.5 * np.sqrt(1 - np.clip(N[:, 2], 0.05, 1) ** 2) / np.clip(N[:, 2], 0.05, 1), 2, 15)
        nm, cov = splat(Pu, np.hstack([N, Pu[:, 2:3]]), (hgt, wid), front, tol)
        n = cv2.GaussianBlur(nm[..., :3].astype(np.float32), (0, 0), 1.2)
        n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6)
        return n.astype(np.float32), cov

    n_cur, cov = render(P)
    # lighting fit on the skin
    face_valid = cov
    skin = R.skin_mask(lm, (hgt, wid), face_valid, erode=0.087 * frame.L)
    blur = cv2.GaussianBlur(lin, (0, 0), 2.0)
    B = R.sh_basis(n_cur)
    sel = skin & (lin.mean(2) > 0.02)
    coef = []
    for c in range(3):
        A, b = B[sel], blur[..., c][sel]
        x = np.linalg.lstsq(A, b, rcond=None)[0]
        r = np.abs(A @ x - b)
        keep = r < np.percentile(r, 85)
        coef.append(np.linalg.lstsq(A[keep], b[keep], rcond=None)[0])
    coef = np.array(coef).T

    def shade(n):
        return np.clip(R.sh_basis(n) @ coef, 1e-3, None)

    S_cur = shade(n_cur)
    albedo = lin / S_cur
    lum = lin.mean(2)
    ys, xs = np.mgrid[0:hgt, 0:wid].astype(np.float32)
    t, u, _ = frame.coords(xs, ys)
    loc = cv2.GaussianBlur(lum, (0, 0), frame.hw * 0.6)
    lower = R.band(t, 0.8, 1.05, 0.05) * (1 - R.smoothstep(1.0, 1.4, np.abs(u)))
    nostril = (lum < 0.45 * loc) & (lower > 0.5)
    nostril = cv2.GaussianBlur(cv2.dilate(nostril.astype(np.uint8), np.ones((3, 3))).astype(np.float32), (0, 0), 1.5)
    detail = np.clip(lin / np.maximum(cv2.GaussianBlur(lin, (0, 0), frame.hw * 0.05), 1e-4), 0.8, 1.25)
    base = cv2.GaussianBlur(albedo, (0, 0), frame.hw * 0.4)

    rows, smaps = [], {}
    styles = NS.styles_from_procedure(os.environ["NICE_PRESETS"]) if os.environ.get("NICE_PRESETS") else NS.STYLES
    # profile values solved on the same person's profile photo (relight_profile.py), if exported
    pp = os.path.join(os.environ.get("NICE_EXPORT", ""), "profile_params.json")
    if os.path.exists(pp):
        import json
        with open(pp) as f:
            solved = json.load(f)
        styles = {k: dict(v, **solved.get(k, {})) for k, v in styles.items()}
    ratio = NS.alar_ic_ratio(lm_full)
    styles = {k: NS.resolve(v, ratio, C) for k, v in styles.items()}
    print("alar / inner-canthal", round(ratio, 3), "| base share:", {k: round(v["base"], 3) for k, v in styles.items()})
    export = os.environ.get("NICE_EXPORT")  # port check: inputs and full results for the Kotlin lab
    if export:
        os.makedirs(export, exist_ok=True)
        np.savetxt(os.path.join(export, "front_landmarks.txt"), lm_full)
        PC.write_argb(os.path.join(export, "front.argb"), img)
    for name, st in styles.items():
        Db = NS.deform(V, C, st) - V
        D = Db @ Mlin.T
        Pt = P + D
        moved = np.linalg.norm(Db, axis=1) > 2e-5
        # forward displacement field on the source image, then inverted
        fld, _ = splat(P, D[:, :2], (hgt, wid), vertex_normals(P, T)[:, 2] > -0.5)
        dx, dy = fld[..., 0].astype(np.float32), fld[..., 1].astype(np.float32)
        sx, sy = R.invert(dx, dy)
        rm = lambda a: cv2.remap(a.astype(np.float32), sx, sy, cv2.INTER_LINEAR)  # noqa: E731
        n_tgt, _ = render(Pt)
        S_tgt = shade(n_tgt)
        reg, _ = splat(Pt, moved[:, None].astype(np.float64), (hgt, wid), moved | True)
        region = cv2.GaussianBlur(cv2.dilate((reg[..., 0] > 0.02).astype(np.float32), np.ones((5, 5))),
                                  (0, 0), frame.hw * 0.08)[..., None]
        warp = rm(lin)
        # shading change is smooth; blurring the ratio hides splat edges of the template
        # brightness-only ratio: per-channel ratios tint the moved surface (orange / blue casts)
        q = np.clip(S_tgt.mean(2) / rm(S_cur).mean(2), 0.6, 1.7).astype(np.float32)
        if os.environ.get("NICE_DEBUG"):
            dbg = {"q": np.clip((q - 0.6) / 1.1, 0, 1), "region": region[..., 0],
                   "n_tgt": n_tgt * 0.5 + 0.5, "n_cur": n_cur * 0.5 + 0.5}
            for k, a in dbg.items():
                Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).save(
                    os.path.join(out_dir, f"dbg_{name}_{k}.png"))
        ratio = warp * cv2.GaussianBlur(q, (0, 0), 2.0)[..., None]
        freq = rm(base) * S_tgt * rm(detail)
        und, _ = splat(Pt, under[:, None], (hgt, wid), vertex_normals(Pt, T)[:, 2] > -1)
        und = cv2.GaussianBlur(np.clip(und[..., 0] * 1.5, 0, 1).astype(np.float32), (0, 0), 1.5)
        nos = np.maximum(rm(nostril), und)[..., None]
        ratio = nos * warp + (1 - nos) * ratio
        freq = nos * warp + (1 - nos) * freq
        if G.enabled():  # phase D guides: the nose with its own light (guides.py)
            valid = cov & (lum > 0.02)
            cbase = rm(G.smooth_colour(lin / S_cur.mean(2)[..., None], valid, frame.hw * G.BASE_SIGMA))
            # guide region: only where the nose really moves (2 % of the largest move); the absolute
            # threshold of the ratio method also catches sub-pixel moves around the eyes
            mv = np.linalg.norm(Db, axis=1)
            gr, _ = splat(Pt, (mv > 0.02 * mv.max())[:, None].astype(np.float64), (hgt, wid), np.ones(len(V), bool))
            region = cv2.GaussianBlur(cv2.dilate((gr[..., 0] > 0.02).astype(np.float32), np.ones((5, 5))),
                                      (0, 0), frame.hw * 0.08)[..., None]
            nw, _ = splat(Pt, NS.nose_weight(V, C)[:, None], (hgt, wid), vertex_normals(Pt, T)[:, 2] > -1)
            region = region * cv2.GaussianBlur(nw[..., :1].astype(np.float32), (0, 0), 1.5)[..., None]
            w2 = region[..., 0] * (1 - nos[..., 0])
            sw, _ = splat(Pt, NS.specular_weight(V, C)[:, None], (hgt, wid), vertex_normals(Pt, T)[:, 2] > 0.05)
            lit = G.relit(cbase, S_tgt.mean(2)[..., None], rm(detail), n_tgt, coef, w2, sw[..., 0])
            lit = nos * warp + (1 - nos) * lit
            G.save(os.path.join(export, f"lit_front_{name}.png"), region * lit + (1 - region) * lin)
            G.save_normals(os.path.join(export, f"nrm_front_{name}.png"), n_tgt, region[..., 0])
            nw0, _ = splat(P, NS.nose_weight(V, C)[:, None], (hgt, wid), vertex_normals(P, T)[:, 2] > -1)
            G.save_mask(os.path.join(export, f"msk_front_{name}.png"), nw[..., 0], nw0[..., 0])
        outs = [lin] + [region * o + (1 - region) * lin for o in (warp, ratio, freq)]
        if export:
            Image.fromarray((np.clip(outs[2], 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8)).save(
                os.path.join(export, f"py_front_{name}.png"))
        rows.append((name, [np.clip(o, 0, 1) ** (1 / 2.2) for o in outs]))
        smaps[name] = S_tgt

    cx, cy = (frame.n + frame.s) / 2
    half = int(frame.L * 0.8)
    x0, x1, y0, y1 = int(cx - half), int(cx + half), int(cy - half * 0.95), int(cy + half * 1.05)

    def crop(a):
        a = np.clip(a[y0:y1, x0:x1], 0, 1)
        if a.ndim == 2:
            a = np.dstack([a] * 3)
        return cv2.resize((a * 255).astype(np.uint8), None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)

    def label(a, text):
        a = a.copy()
        cv2.putText(a, text, (8, 26), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (255, 255, 0), 2, cv2.LINE_AA)
        return a

    cols = ["original", "warp only", "ratio", "freq"]
    sheet = [np.hstack([label(crop(o), f"{n}: {c}") for o, c in zip(r, cols)]) for n, r in rows]
    smax = np.percentile(S_cur[cov], 99.5)
    alb = albedo / np.percentile(albedo[cov], 99)
    sheet.append(np.hstack([
        label(crop(S_cur / smax), "shading now"),
        label(crop(smaps["fancy"] / smax), "shading fancy"),
        label(crop(alb), "photo / shading"),
        label(crop(np.clip(lin, 0, 1) ** (1 / 2.2) * 0.6 + 0.4 * (n_cur * 0.5 + 0.5)), "template fit"),
    ]))
    Image.fromarray(np.vstack(sheet)).save(os.path.join(out_dir, "sheet3d.jpg"), quality=92)
    by = dict(rows)
    clean = [label(crop(by["natural"][0]), "original"), label(crop(by["fancy"][1]), "fancy: warp only")]
    clean += [label(crop(by[n][2]), n) for n in ("natural", "semi", "fancy")]
    Image.fromarray(np.hstack(clean)).save(os.path.join(out_dir, "clean.jpg"), quality=92)
    print("scale px/m", round(scale, 1), "L", round(frame.L, 1))


if __name__ == "__main__":
    main(*sys.argv[1:4])

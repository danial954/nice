"""Nose styles on a profile photo: silhouette warp plus re-shading (lab experiment).

Usage (repo root, lab venv):
  python -I tools/lab/nose_relight/relight_profile.py <nose_template.bin> <profile.jpg> <out_dir>

  1. Photo outline: person segmentation -> refined contour -> face-side chain -> N, Sn
     (tools/lab/accuracy/silhouette.py). Prn = the outline point farthest in front of N-Sn.
  2. Template side view: the nose outline N -> Prn -> Sn of the MPFB face seen from its side,
     stored in nose_template.bin (template_asset.side_outline).
  3. Fit: similarity from the template's nose outline (N->Prn->Sn, resampled by arc length) to
     the photo's, plus a smooth 2D Gaussian-RBF correction, so the two outlines coincide.
  4. Styles (nose_styles.py) move the template; the displacement is splatted, extended a little
     beyond the outline (the background in front of the nose follows the tip) and inverted.
  5. Shading: SH light fitted on the visible template, ratio S_target / S_current as in
     relight3d.py, faded out where the surface is seen edge-on.
"""
import os
import sys

import cv2
import numpy as np
from PIL import Image, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "accuracy"))
import measure_refs as MR  # noqa: E402
import mediapipe as mp  # noqa: E402,F401
import guides as G  # noqa: E402
import nose_styles as NS  # noqa: E402
import profile_targets as PT  # noqa: E402
import tip2d as TD  # noqa: E402
import port_check as PC  # noqa: E402
import relight as R  # noqa: E402
import relight3d as R3  # noqa: E402
import template_asset as TA  # noqa: E402
import silhouette as S  # noqa: E402
from mediapipe.tasks.python import BaseOptions, vision  # noqa: E402



def side_view(V, facing, side=1.0):
    """Template space -> (forward along the facing direction, down, towards the camera)."""
    return np.stack([V[:, 2] * facing, V[:, 1], V[:, 0] * side], -1)


def resample(arc, n):
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(arc, axis=0), axis=1))]
    t = np.linspace(0, s[-1], n)
    return np.stack([np.interp(t, s, arc[:, i]) for i in range(2)], -1)


def nose_arcs(contour, iN, iS, facing, n=16, closed=True):
    """Outline from N over the tip to Sn (the way round that bulges forward); Prn = farthest
    point in front of the N-Sn line. Returns (N->Prn, Prn->Sn) resampled, and the Prn index."""
    m = len(contour)
    paths = []
    for step in (1, -1):
        idx, i = [iN], iN
        while i != iS and len(idx) < m:
            i = (i + step) % m
            idx.append(i)
        paths.append(np.array(idx))
    d = contour[iS] - contour[iN]
    nrm = np.array([d[1], -d[0]]) / (np.linalg.norm(d) + 1e-9)
    if nrm[0] * facing < 0:
        nrm = -nrm
    if not closed:  # open chain: no wrap-around
        paths = [np.arange(min(iN, iS), max(iN, iS) + 1)[::1 if iN < iS else -1]]
    best = min(paths, key=len)  # the nose is the short way between N and Sn
    k = int(np.argmax((contour[best] - contour[iN]) @ nrm))
    arc = contour[best]
    return resample(arc[:k + 1], n), resample(arc[k:], n), arc[k]


def similarity(src, dst):
    """Least-squares rotation + uniform scale + translation (Umeyama, no reflection)."""
    ms, md = src.mean(0), dst.mean(0)
    a, b = src - ms, dst - md
    U, sv, Vt = np.linalg.svd(b.T @ a)
    D = np.diag([1, np.sign(np.linalg.det(U @ Vt))])
    Rm = U @ D @ Vt
    s = (sv * np.diag(D)).sum() / (a ** 2).sum()
    return s * Rm, md - s * Rm @ ms


class Fit2D:
    def __init__(self, src, dst, sigma, lam=0.05):
        self.A, self.t = similarity(src, dst)
        res = dst - self(src, rbf=False)
        self.C, self.sig = src, sigma
        K = np.exp(-((src[:, None] - src[None]) ** 2).sum(-1) / sigma ** 2)
        self.w = np.linalg.solve(K + lam * np.eye(len(src)), res)

    def __call__(self, p, rbf=True):
        out = p @ self.A.T + self.t
        if rbf:
            out = out + np.exp(-((p[:, None] - self.C[None]) ** 2).sum(-1) / self.sig ** 2) @ self.w
        return out


def main(asset, path, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    V, T, C, _, side = TA.read(asset)  # template space

    img = np.asarray(ImageOps.exif_transpose(Image.open(path)).convert("RGB"))
    hgt, wid = img.shape[:2]
    lin = (img.astype(np.float32) / 255.0) ** 2.2

    # 1. photo outline
    opts = vision.ImageSegmenterOptions(base_options=BaseOptions(model_asset_path=MR.SEG), output_confidence_masks=True)
    with vision.ImageSegmenter.create_from_options(opts) as seg:
        person = MR.segment(seg, img)
    c, border = S.refined_contour(img, person, edge_radius=max(4.0, 0.012 * wid))
    # the person at the refined (edge-snapped) outline, sharper than the segmenter's mask
    inside = np.zeros((hgt, wid), np.float32)
    cv2.fillPoly(inside, [np.round(c).astype(np.int32)], 1.0)
    chains = S.face_chains(c, border)
    facing = S.facing_from_contour(chains, wid)
    chain = max(chains, key=lambda ch: (np.sign(ch[:, 0].mean() - ch[0, 0]) == facing, len(ch)))
    pts = S.profile_points(chain, facing)
    pts["Sn"] = PT.subnasale_point(chain, pts, facing)  # an open mouth pulled Sn inside it
    iN = int(np.argmin(np.linalg.norm(chain - pts["N"], axis=1)))
    iS = int(np.argmin(np.linalg.norm(chain - pts["Sn"], axis=1)))
    ph_up, ph_dn, ph_prn = nose_arcs(chain, iN, iS, facing, closed=False)
    L = np.linalg.norm(ph_prn - chain[iN])

    # 2. template outline: stored in the asset for facing +1 (template_asset.side_outline)
    src = side * np.array([facing, 1.0])
    k = (len(src) + 1) // 2  # index of the pronasale

    # 3. fit template -> photo (metres -> pixels)
    dst = np.vstack([ph_up, ph_dn[1:]])
    fit = Fit2D(src, dst, sigma=0.35 * np.linalg.norm(src[0] - src[k - 1]))
    scale = np.sqrt(abs(np.linalg.det(fit.A)))

    def to_photo(Vx):
        Qx = side_view(Vx, facing)
        return np.c_[fit(Qx[:, :2]), Qx[:, 2] * scale]

    P = to_photo(V)

    # Normal orientation: decided once, on the camera-side half of the undeformed template (a
    # side view has mean n_z ~ 0, so vertex_normals' automatic flip is unstable between meshes).
    def raw_normals(Pu):
        fn = np.cross(Pu[T[:, 1]] - Pu[T[:, 0]], Pu[T[:, 2]] - Pu[T[:, 0]])
        vn = np.zeros_like(Pu)
        for k in range(3):
            np.add.at(vn, T[:, k], fn)
        return vn / np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-12)

    n0 = raw_normals(P)
    flip = -1.0 if n0[P[:, 2] > np.median(P[:, 2]), 2].mean() < 0 else 1.0

    def normals(Pu):
        return raw_normals(Pu) * flip

    def render(Pu):
        N = normals(Pu)
        nz = np.clip(N[:, 2], 0.05, 1)
        tol = np.clip(2.0 + 2.5 * np.sqrt(1 - nz ** 2) / nz, 2, 15)
        nm, cov = R3.splat(Pu, N, (hgt, wid), N[:, 2] > 0.05, tol)
        n = cv2.GaussianBlur(nm.astype(np.float32), (0, 0), 1.2)
        n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6)
        return n.astype(np.float32), cov

    n_cur, cov = render(P)
    # 5. light on the visible template skin (inside the person, not too dark)
    blur = cv2.GaussianBlur(lin, (0, 0), 2.0)
    sel = cov & (inside > 0) & (lin.mean(2) > 0.02) & (n_cur[..., 2] > 0.2)
    B = R.sh_basis(n_cur)
    coef = []
    for ch in range(3):
        A_, b_ = B[sel], blur[..., ch][sel]
        x = np.linalg.lstsq(A_, b_, rcond=None)[0]
        r = np.abs(A_ @ x - b_)
        keep = r < np.percentile(r, 85)
        coef.append(np.linalg.lstsq(A_[keep], b_[keep], rcond=None)[0])
    coef = np.array(coef).T

    def shade(n):
        return np.clip(R.sh_basis(n) @ coef, 1e-3, None)

    S_cur = shade(n_cur)
    albedo = lin / S_cur.mean(2)[..., None]  # brightness-only shading: the colour stays in the albedo
    valid = cov & (inside > 0) & (lin.mean(2) > 0.02) & (n_cur[..., 2] > 0.2)
    detail = np.clip(lin / np.maximum(cv2.GaussianBlur(lin, (0, 0), L * 0.025), 1e-4), 0.8, 1.25)
    ext_r = 0.25 * L
    rows = {}
    styles = NS.styles_from_procedure(os.environ["NICE_PRESETS"]) if os.environ.get("NICE_PRESETS") else NS.STYLES
    # the alar ratio needs a front photo: the same person's front landmarks, if exported before
    flm = os.path.join(os.environ.get("NICE_EXPORT", ""), "front_landmarks.txt")
    ratio = NS.alar_ic_ratio(np.loadtxt(flm)) if os.path.exists(flm) else None
    styles = {k: NS.resolve(v, ratio, C) for k, v in styles.items()}
    print("alar / inner-canthal", ratio and round(ratio, 3), "| base share:", {k: round(v["base"], 3) for k, v in styles.items()})
    # profile targets (nasolabial angle, Simons ratio, dorsal line) -> rot / proj / hump per photo
    solved = {}
    graded = PT.grade(styles, pts, facing, to_photo, V, C, chain, img, inside)
    for k in list(styles):
        styles[k], info = graded[k]
        if info:
            solved[k] = {p: float(styles[k].get(p, 0.0)) for p in ("rot", "proj", "hump", "rim", "defn")}
            print(k, "measured", {a: round(b, 3) for a, b in info["measured"].items()},
                  "reached", {a: round(b, 3) for a, b in info["reached"].items()},
                  "| rot %.1f deg, proj %.2f mm, hump %.2f mm, rim %.2f mm, defn %.2f" % (styles[k]["rot"], styles[k]["proj"] * 1000, styles[k]["hump"] * 1000, styles[k].get("rim", 0) * 1000, styles[k].get("defn", 0)),
                  "| proj wanted %.2f mm, scale %.2f" % (info.get("proj_wanted", 0) * 1000, info.get("proj_scale", 1)),
                  "| limit hit:", info["limited"] or "none")
    if os.environ.get("NICE_EXPORT") and solved:  # the front view uses the same values
        import json
        with open(os.path.join(os.environ["NICE_EXPORT"], "profile_params.json"), "w") as f:
            json.dump(solved, f, indent=1)
    export = os.environ.get("NICE_EXPORT")  # port check: inputs and full results for the Kotlin lab
    if export:
        os.makedirs(export, exist_ok=True)
        np.savetxt(os.path.join(export, "profile_chain.txt"), chain)
        PC.write_argb(os.path.join(export, "profile.argb"), img)
        np.savetxt(os.path.join(export, "profile_contour.txt"), c)
        with open(os.path.join(export, "profile_meta.txt"), "w") as f:
            f.write(f"{iN} {iS} {facing}\n")
    for name, st in styles.items():
        Pt = to_photo(NS.deform(V, C, st))
        D = Pt - P
        fld, fcov = R3.splat(P, D[:, :2], (hgt, wid), normals(P)[:, 2] > -0.5)
        # 4. extend beyond the template outline, fading out
        f = fcov.astype(np.float32)
        num = cv2.GaussianBlur((fld * f[..., None]).astype(np.float32), (0, 0), ext_r * 0.5)
        den = cv2.GaussianBlur(f, (0, 0), ext_r * 0.5)[..., None]
        dist = cv2.distanceTransform((~fcov).astype(np.uint8), cv2.DIST_L2, 5)
        fade = np.exp(-(dist / ext_r) ** 2)[..., None]
        fld = np.where(fcov[..., None], fld, num / np.maximum(den, 1e-6) * fade).astype(np.float32)
        sx, sy = R.invert(np.ascontiguousarray(fld[..., 0]), np.ascontiguousarray(fld[..., 1]))
        E = None
        if "tip_r" in st:  # tip roundness on the 2D outline (tip2d.py), composed into the warp
            fpts = np.clip(np.round(chain).astype(int), 0, [wid - 1, hgt - 1])
            chain_t = chain + fld[fpts[:, 1], fpts[:, 0]]
            Nt, St_ = chain_t[iN], chain_t[iS]
            dn = St_ - Nt
            nn = np.array([dn[1], -dn[0]]) / np.linalg.norm(dn)
            lo_i, hi_i = sorted((iN, iS))
            prn_t = lo_i + int(np.argmax(np.abs((chain_t[lo_i:hi_i + 1] - Nt) @ nn)))
            r_before = TD.measured_radius(chain_t, prn_t, L)
            fil, r_after = TD.fillet_for(chain_t, prn_t, L, st["tip_r"] * L, iN)
            print(name, "tip radius / N-Prn: after main edit", r_before and round(r_before / L, 3),
                  "-> fillet", r_after and round(r_after / L, 3), "target", st["tip_r"], "" if fil is not None else "(no fillet: lines not found)")
            if fil is not None:
                E = TD.displacement_field((hgt, wid), *fil, L)
                sx, sy = TD.apply(sx, E), TD.apply(sy, E)
        rm = lambda a: cv2.remap(a.astype(np.float32), sx, sy, cv2.INTER_LINEAR)  # noqa: E731
        warp = rm(lin)
        n_tgt, tcv = render(Pt)
        if E is not None:
            n_tgt = TD.apply(n_tgt, E)
            n_tgt /= np.maximum(np.linalg.norm(n_tgt, axis=2, keepdims=True), 1e-6)
            tcv = TD.apply(tcv.astype(np.float32), E) > 0.5
        # background pulled into the new nose (the notch between columella and lip): pixels on the
        # target surface that came from outside the person are filled from the skin around them
        bg = (tcv & (rm(inside) < 0.5)).astype(np.uint8)
        if bg.any():
            bg = cv2.dilate(bg, np.ones((3, 3), np.uint8), iterations=2)
            g8 = (np.clip(warp, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)
            warp = (cv2.inpaint(g8, bg, max(3.0, 0.03 * L), cv2.INPAINT_TELEA).astype(np.float32) / 255) ** 2.2
        # brightness-only ratio (per-channel ratios tint the surface)
        # guides (phase D): a tighter ratio — up to 1.7x brightened orange skin into a saturated
        # stripe where several mm of hump came off (Dec 8); the app's port check keeps 0.6-1.7
        q_lim = (0.8, 1.25) if G.enabled() else (0.6, 1.7)
        q = np.clip(shade(n_tgt).mean(2) / rm(S_cur).mean(2), *q_lim)
        trust = (tcv & (rm(cov.astype(np.float32)) > 0.5)).astype(np.float32)
        trust *= R.smoothstep(0.15, 0.45, n_tgt[..., 2])
        trust = cv2.GaussianBlur(trust, (0, 0), 2.0)
        # never re-shade the background: the blurred ratio would leave a light fringe in front
        # of the moved outline
        trust *= R.smoothstep(0.6, 1.0, rm(inside))
        trust = trust[..., None]
        q = cv2.GaussianBlur(q.astype(np.float32), (0, 0), 2.0)[..., None]
        ratio = warp * (1 + trust * (q - 1))
        if G.enabled():  # phase D guides: the nose with its own light (guides.py)
            mv = np.linalg.norm(NS.deform(V, C, st) - V, axis=1)
            moved = mv > 0.02 * mv.max()  # only where the nose really moves
            reg, _ = R3.splat(Pt, moved[:, None].astype(np.float64), (hgt, wid), np.ones(len(V), bool))
            region = cv2.GaussianBlur(cv2.dilate((reg[..., 0] > 0.02).astype(np.float32), np.ones((5, 5))),
                                      (0, 0), L * 0.05)
            # nostril / dark folds of the warped photo stay as they are (the template has no hole)
            wl = warp.mean(2)
            dark = (wl < 0.5 * cv2.GaussianBlur(wl, (0, 0), L * 0.15)).astype(np.float32)
            dark = cv2.GaussianBlur(cv2.dilate(dark, np.ones((3, 3))), (0, 0), 1.5)
            tcf = cv2.GaussianBlur(cv2.erode(tcv.astype(np.float32), np.ones((5, 5), np.uint8)), (0, 0), 1.5)
            # the whole visible target surface, also the lobule seen at a grazing angle (the ratio
            # method skipped it, so the old fleshy tip's light stayed); never where it has no normal
            graze = cv2.GaussianBlur(R.smoothstep(0.0, 0.12, n_tgt[..., 2]).astype(np.float32), (0, 0), 2.0)
            w2 = graze * R.smoothstep(0.6, 1.0, rm(inside)) * region * (1 - dark) * tcf
            cbase = rm(G.smooth_colour(albedo, valid, L * 0.3 * G.BASE_SIGMA))
            sw, _ = R3.splat(Pt, NS.specular_weight(V, C)[:, None], (hgt, wid), normals(Pt)[:, 2] > 0.05)
            lit = G.relit(cbase, shade(n_tgt).mean(2)[..., None], rm(detail), n_tgt, coef, w2, sw[..., 0])
            G.save(os.path.join(export, f"lit_profile_{name}.png"), w2[..., None] * lit + (1 - w2[..., None]) * warp)
            if os.environ.get("NICE_DEBUG"):
                sh = shade(n_tgt).mean(2)
                for k, a in {"shade": sh / np.percentile(sh[w2 > 0.5], 99), "w2": w2, "dark": dark,
                             "spec": G.specular(n_tgt, coef), "region": region, "graze": graze, "tcf": tcf,
                             "inside": R.smoothstep(0.6, 1.0, rm(inside))}.items():
                    Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).save(
                        os.path.join(export, f"dbg_profile_{name}_{k}.png"))
            nwt = NS.nose_weight(V, C)[:, None]
            m1, _ = R3.splat(Pt, nwt, (hgt, wid), normals(Pt)[:, 2] > -1)
            if E is not None:
                m1 = TD.apply(m1[..., 0], E)[..., None]
            m0, _ = R3.splat(P, nwt, (hgt, wid), normals(P)[:, 2] > -1)
            G.save_mask(os.path.join(export, f"msk_profile_{name}.png"), m1[..., 0], m0[..., 0])
            G.save_normals(os.path.join(export, f"nrm_profile_{name}.png"), n_tgt,
                           tcv * region * R.smoothstep(0.6, 1.0, rm(inside)) * np.clip(m1[..., 0], 0, 1))
        rows[name] = (warp, ratio)
        if export:
            Image.fromarray((np.clip(ratio, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8)).save(
                os.path.join(export, f"py_profile_{name}.png"))

    # outputs
    nN, nS = chain[iN], chain[iS]
    cx, cy = (nN + nS + ph_prn) / 3
    half = int(L * 0.95)
    x0, x1 = int(cx - half), int(cx + half)
    y0, y1 = int(cy - half), int(cy + half)

    def crop(a):
        a = np.clip(a[max(y0, 0):y1, max(x0, 0):x1], 0, 1) ** (1 / 2.2)
        return cv2.resize((a * 255).astype(np.uint8), None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)

    def label(a, text):
        a = a.copy()
        cv2.putText(a, text, (8, 26), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (255, 255, 0), 2, cv2.LINE_AA)
        return a

    clean = [label(crop(lin), "original"), label(crop(rows["fancy"][0]), "fancy: warp only")]
    clean += [label(crop(rows[n][1]), n) for n in ("natural", "semi", "fancy")]
    Image.fromarray(np.hstack(clean)).save(os.path.join(out_dir, "profile_clean.jpg"), quality=92)
    # fit check: photo outline (green), fitted template outline (red), template normals
    chk = (np.clip(lin, 0, 1) ** (1 / 2.2) * 0.6 + 0.4 * (n_cur * 0.5 + 0.5))
    chk = (np.clip(chk, 0, 1) * 255).astype(np.uint8).copy()
    cv2.polylines(chk, [chain.astype(np.int32)], False, (0, 255, 0), 1)
    cv2.polylines(chk, [fit(src).astype(np.int32)], False, (255, 0, 0), 1)
    for p in np.vstack([ph_up, ph_dn]):
        cv2.circle(chk, tuple(int(v) for v in p), 2, (255, 255, 0), -1)
    a = chk[max(y0, 0):y1, max(x0, 0):x1]
    Image.fromarray(cv2.resize(a, None, fx=2, fy=2)).save(os.path.join(out_dir, "profile_fit.jpg"), quality=92)
    print("facing", facing, "nose px", round(L, 1), "scale px/m", round(scale, 1),
          "fit residual px", round(float(np.abs(fit(src) - dst).max()), 2))


if __name__ == "__main__":
    main(*sys.argv[1:4])

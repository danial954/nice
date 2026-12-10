"""Re-light the library nose in a warped photo (no generative image model).

The photo has already been warped to the library nose's outline (apply_profile / apply_front), but
the shading inside the nose is still the old nose's. Here:

  1. The library head mesh is projected into the photo with the same transform as the warp; its
     normals are splatted into a normal map (z-buffered).
  2. A second-order spherical-harmonics light is fitted on the photo's skin around the nose
     (mesh normals vs. the photo's brightness), nose excluded, robust to outliers.
  3. Skin colour = photo / shading, blurred over the skin (so the nose gets its neighbours' colour).
  4. In the nose region: smooth colour x new diffuse shading x the photo's own fine detail
     (+ a weak specular), blended in with a feathered mask that keeps the photo's dark parts
     (nostrils, folds) and its silhouette.
"""
import os
import sys

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "nose_relight"))
import guides as G  # noqa: E402
import relight as R  # noqa: E402
import relight3d as R3  # noqa: E402


def render(P, N, box, keep, tol=2.5):
    """Normal map and coverage of the mesh in the crop box (x0, y0, x1, y1)."""
    x0, y0, x1, y1 = box
    Pc = P - np.array([x0, y0, 0.0])
    inbox = (Pc[:, 0] > 1) & (Pc[:, 1] > 1) & (Pc[:, 0] < x1 - x0 - 2) & (Pc[:, 1] < y1 - y0 - 2)
    n, cov = R3.splat(Pc, N, (y1 - y0, x1 - x0), keep & inbox, tol)
    n = cv2.GaussianBlur(n.astype(np.float32), (0, 0), 1.0)
    n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6)
    return n, cov


CONTRASTS = (1.0, 0.6, 0.3, 0.0)


def relight(warped, P, N, nose_w, box, L, inside=None, contrasts=CONTRASTS, ramp=None):
    """Intrinsic repaint of the nose. warped: linear RGB photo; P (x, y, depth towards the camera)
    and N (image-frame normals, z towards the camera) per mesh vertex; nose_w: per-vertex nose
    weight; L: nose length px.

    The old nose's light and dark are discarded: colour = smooth skin colour of the surroundings
    (photo / shading, nose excluded, blurred over it); shading = the NEW shape's diffuse term
    (ambient + one directional light, fitted on the skin around the nose), pulled towards its own
    median by `contrast` (1 = full, 0 = flat); only the photo's fine grain (sigma ~ 0.012 L) is put
    back, as a brightness factor. Returns {contrast: image} and a debug dict (incl. grey shading)."""
    x0, y0, x1, y1 = box
    crop = warped[y0:y1, x0:x1]
    keep = N[:, 2] > -0.05
    n_map, cov = render(P, N, box, keep)
    nw, _ = R3.splat(P - np.array([x0, y0, 0.0]), nose_w[:, None], (y1 - y0, x1 - x0), keep & (N[:, 2] > -1))
    nose = np.clip(nw[..., 0], 0, 1) * cov
    nose = cv2.GaussianBlur(cv2.dilate((nose > 0.3).astype(np.float32), np.ones((5, 5), np.uint8)), (0, 0), 0.03 * L)

    lum = crop.mean(2)
    chroma = crop / np.maximum(crop.sum(2, keepdims=True), 1e-4)
    ring = cov & (nose < 0.05) & (lum > 0.03)
    med = np.median(chroma[ring], axis=0)
    skin = np.linalg.norm(chroma - med, axis=2) < 0.035
    blur = cv2.GaussianBlur(lum, (0, 0), 2.0)
    sel = cov & skin & (nose < 0.05) & (n_map[..., 2] > 0.2) & (lum > 0.03)
    # first order only (ambient + one light): the second-order fit blotched on a foreign head
    B = np.concatenate([np.ones_like(n_map[..., :1]), n_map], -1)
    x = np.linalg.lstsq(B[sel], blur[sel], rcond=None)[0]
    keepm = np.abs(B[sel] @ x - blur[sel]) < np.percentile(np.abs(B[sel] @ x - blur[sel]), 80)
    x = np.linalg.lstsq(B[sel][keepm], blur[sel][keepm], rcond=None)[0]

    def shade(n):
        return np.clip(x[0] + n @ x[1:], 0.05 * x[0], None)

    s_cur = shade(n_map)
    albedo = crop / np.maximum(s_cur[..., None], 1e-3)
    base = G.smooth_colour(albedo, sel & (nose < 0.05), L * 0.2)
    dark = (lum < 0.55 * cv2.GaussianBlur(lum, (0, 0), L * 0.15)).astype(np.float32)
    dark = cv2.GaussianBlur(cv2.dilate(dark, np.ones((3, 3))), (0, 0), 1.5)
    face = R.smoothstep(0.05, 0.25, n_map[..., 2]) * cov
    w = nose * (1 - dark) * face
    if inside is not None:  # never touch the silhouette / background
        ins = cv2.erode((inside[y0:y1, x0:x1] > 0.5).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=max(2, int(0.04 * L)))
        w = w * cv2.GaussianBlur(ins.astype(np.float32), (0, 0), 1.5)
    core = w > 0.4
    s_t = shade(n_map)
    m = np.median(s_t[core]) if core.any() else 1.0
    grain = np.clip(lum / np.maximum(cv2.GaussianBlur(lum, (0, 0), 0.012 * L), 1e-4), 0.85, 1.18)[..., None]
    outs = {}
    for c in contrasts:
        s_c = (m + c * (s_t - m))[..., None]
        paint = base * s_c * grain
        # keep the photo's overall nose brightness / colour: only the pattern of light changes
        if core.sum() > 50:
            paint = paint * (np.median(crop[core], axis=0) / np.maximum(np.median(paint[core], axis=0), 1e-4))
        o = warped.copy()
        o[y0:y1, x0:x1] = w[..., None] * paint + (1 - w[..., None]) * crop
        outs[c] = o
    prev = warped.copy()
    g = np.clip(0.2 * s_t / m, 0, 1)[..., None] * np.ones(3)
    prev[y0:y1, x0:x1] = w[..., None] * g + (1 - w[..., None]) * crop * 0.6
    # the model's own silhouette from the vertices themselves (the splat's hole fill grows it by ~10 px)
    ok = keep & (nose_w > 0.5) & (P[:, 0] - x0 > 1) & (P[:, 1] - y0 > 1) & (P[:, 0] - x0 < x1 - x0 - 2) & (P[:, 1] - y0 < y1 - y0 - 2)
    hit = np.zeros((y1 - y0, x1 - x0), np.uint8)
    hit[np.round(P[ok, 1] - y0).astype(int), np.round(P[ok, 0] - x0).astype(int)] = 1
    hit = cv2.morphologyEx(hit, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    ff = hit.copy()
    cv2.floodFill(ff, np.zeros((hit.shape[0] + 2, hit.shape[1] + 2), np.uint8), (0, 0), 2)
    hit = (ff != 2).astype(np.uint8)  # fill the holes (nostrils)
    crisp = cv2.GaussianBlur(hit.astype(np.float32), (0, 0), 0.8)
    if ramp is not None:  # soft top end at the nasion: the skin above is not part of the nose
        rp, _ = R3.splat(P - np.array([x0, y0, 0.0]), ramp[:, None], (y1 - y0, x1 - x0), keep & (N[:, 2] > -1))
        crisp = crisp * np.clip(rp[..., 0], 0, 1)
    outs.update(flat_paint(crop, warped, box, P, N, keep, n_map, cov, x, sel, crisp, L))
    return outs, dict(n_map=n_map, nose=nose, w=w, preview=prev, crisp=crisp)


def _shift_max(H, d, slope, L):
    """Highest occluder above the ray from each pixel towards the light (height-field shadow march)."""
    hgt, wid = H.shape
    ys, xs = np.mgrid[0:hgt, 0:wid].astype(np.float32)
    best = np.full(H.shape, -1e9, np.float32)
    for sdist in np.arange(1.5, 0.45 * L, 1.5):
        hh = cv2.remap(H, (xs + d[0] * sdist).astype(np.float32), (ys + d[1] * sdist).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        best = np.maximum(best, hh - slope * sdist)
    return best


def flat_paint(crop, warped, box, P, N, keep, n_map, cov, xfit, sel, crisp, L):
    """Flat-colour method, fully opaque: inside the model's nose silhouette (`crisp`) NOTHING of the
    old nose survives (no texture, colour, nostril darkness). ONE skin colour, sampled on the skin
    well away from the nose, x a lighting layer rendered from the 3D model with the photo's light
    (Lambert + ambient occlusion + cast shadow + nostril cavity + weak specular) + synthetic grain."""
    x0, y0, x1, y1 = box
    Pc = P - np.array([x0, y0, 0.0])
    dep, _ = R3.splat(Pc, P[:, 2:3], crop.shape[:2], keep & (Pc[:, 0] > 1) & (Pc[:, 1] > 1) & (Pc[:, 0] < x1 - x0 - 2) & (Pc[:, 1] < y1 - y0 - 2), 2.5)
    H = np.where(cov, dep[..., 0], dep[..., 0][cov].min() if cov.any() else 0).astype(np.float32)
    H = cv2.GaussianBlur(H, (0, 0), 1.0)
    lv = xfit[1:4].copy()
    k = np.linalg.norm(lv)
    ldir = lv / max(k, 1e-6)
    if ldir[2] < 0.25:
        ldir = ldir + np.array([0, 0, 0.25 - ldir[2]])
        ldir /= np.linalg.norm(ldir)
    lxy = np.hypot(ldir[0], ldir[1])
    d = np.array([ldir[0], ldir[1]]) / max(lxy, 1e-6)
    occl = _shift_max(H, d, ldir[2] / max(lxy, 1e-6), L)
    sh = R.smoothstep(0.0, 0.04 * L, occl - H)
    mk = cv2.erode((crisp > 0.5).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=max(3, int(0.05 * L))).astype(np.float32)  # nose interior only

    def nblur(sig):  # blur over the nose only, so the silhouette is not an 'occluder'
        return cv2.GaussianBlur(H * mk, (0, 0), sig) / np.maximum(cv2.GaussianBlur(mk, (0, 0), sig), 1e-3)

    sig = 0.08 * L
    ao = 1 - np.clip(0.5 * np.maximum(nblur(sig) - H, 0) / sig, 0, 0.4) * R.smoothstep(0.3, 0.7, n_map[..., 2])
    sg = 0.025 * L  # nostril cavities: deep, narrow dents of the height field
    cav = R.smoothstep(0.15, 0.6, np.clip(np.maximum(nblur(sg) - H, 0) / sg, 0, 1)) * mk * R.smoothstep(0.3, 0.7, n_map[..., 2])  # not on the steep silhouette fall-off
    dirl = n_map @ lv
    S = ao * (xfit[0] + np.minimum(dirl, 0)) + (1 - sh) * np.maximum(dirl, 0)
    S = np.maximum(S, 0.6 * np.median(S[sel]))
    # the outermost px ring is not trusted (height-field edge effects): copy the interior's shading outwards
    fill = cv2.GaussianBlur(np.where(mk > 0.5, S, 0).astype(np.float32), (0, 0), 3.0) / np.maximum(cv2.GaussianBlur(mk, (0, 0), 3.0), 1e-3)
    near = cv2.GaussianBlur(mk, (0, 0), 3.0) > 0.02
    S = np.where(mk > 0.5, S, np.where(near, fill, S))
    S = S * (1 - 0.85 * cav)
    hv = ldir + np.array([0, 0, 1.0])
    hv /= np.linalg.norm(hv)
    spec = 0.12 * (xfit[0] + k) * np.clip(n_map @ hv, 0, 1) ** 30 * (1 - sh) * (1 - cav)
    # skin colour from the skin well away from the nose (not the old nose, not its stretched rim)
    far = cv2.distanceTransform((crisp < 0.05).astype(np.uint8), cv2.DIST_L2, 5) > 0.2 * L
    pick = sel & far
    if pick.sum() < 200:
        pick = sel
    Smask = np.maximum(S, 1e-3)
    alb = np.median(crop[pick] / Smask[pick][:, None], axis=0)
    rng = np.random.default_rng(1)
    noise = cv2.GaussianBlur(rng.normal(0, 1, S.shape).astype(np.float32), (0, 0), 0.7)
    noise = 1 + 0.03 * noise / max(noise.std(), 1e-6)  # synthetic grain, not the photo's
    shaded = alb * S[..., None] * noise[..., None] + spec[..., None]
    flat = np.ones_like(crop) * alb * np.median(S[crisp > 0.5])
    w = crisp[..., None]
    out = {}
    for name, layer in (("flat", shaded), ("flat_colour", flat)):
        o = warped.copy()
        o[y0:y1, x0:x1] = w * layer + (1 - w) * crop
        out[name] = o
    lay = warped.copy()
    g = np.clip(0.3 * (S + spec) / max(np.median(S[crisp > 0.5]), 1e-3), 0, 1)[..., None] * np.ones(3)
    lay[y0:y1, x0:x1] = w * g + (1 - w) * crop * 0.6
    out["flat_shading"] = lay
    print("   light (x right, y down, z to camera): %s | ambient %.3f directional %.3f" % (np.round(ldir, 2), xfit[0], k))
    return out


def nose_vertex_weight(V, res=0.002):
    """1 for mesh vertices on the nose (height field minus its blur, component around the dorsum)."""
    sel = (np.abs(V[:, 0]) < 0.3) & (V[:, 1] > -0.2) & (V[:, 1] < 0.6) & (V[:, 2] > 0.2)
    P = V[sel]
    nx, ny = int(0.6 / res), int(0.8 / res)
    ix = ((P[:, 0] + 0.3) / res).astype(int)
    iy = ((0.6 - P[:, 1]) / res).astype(int)
    Z = np.full(ny * nx, -1.0, np.float32)
    np.maximum.at(Z, iy * nx + ix, P[:, 2].astype(np.float32))
    Z = Z.reshape(ny, nx)
    Zf = cv2.inpaint(np.where(Z < 0, 0, Z).astype(np.float32), (Z < 0).astype(np.uint8), 3, cv2.INPAINT_NS)
    h = Zf - cv2.GaussianBlur(Zf, (0, 0), 0.07 / res)
    mask = cv2.morphologyEx((h > 0.015).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    _, lab = cv2.connectedComponents(mask)
    comp = (lab == lab[int((0.6 - 0.2) / res), nx // 2]).astype(np.float32)
    comp = cv2.GaussianBlur(cv2.dilate(comp, np.ones((5, 5), np.uint8)), (0, 0), 2.0)
    w = np.zeros(len(V))
    comp[int((0.6 - 0.03) / res):] = 0  # nothing below the subnasale (lips)
    inb = (np.abs(V[:, 0]) < 0.3) & (V[:, 1] > -0.2) & (V[:, 1] < 0.6) & (V[:, 2] > 0.2)
    ix = ((V[inb, 0] + 0.3) / res).astype(int)
    iy = ((0.6 - V[inb, 1]) / res).astype(int)
    w[inb] = comp[np.clip(iy, 0, ny - 1), np.clip(ix, 0, nx - 1)]
    return w


def export_ai(out_dir, view, name, warp_lin, box, dbg, L, cover=None, grow=0.015, inside=None, guide_lin=None):
    """Inputs for the hosted image model (tools/lab/realism/ai_probe.py, mode M) in `out_dir/ai_<name>/`:
    <view>.jpg = the geometry-warped photo (what the result is composited onto), kt_<view>_guide.png = the
    same, msk_<view>.png = where the model may draw (the library nose, grown a little, plus the old
    nostril / lobule area under it when `cover` is given), nrm_<view>.png = target normals as colours."""
    from PIL import Image
    x0, y0, x1, y1 = box
    hgt, wid = warp_lin.shape[:2]
    m = (dbg["crisp"] > 0.3).astype(np.uint8)
    if cover is not None and len(cover) >= 3:
        poly = np.round(np.asarray(cover) - [x0, y0]).astype(np.int32)
        cv2.fillConvexPoly(m, cv2.convexHull(poly), 1)
    k = max(3, int(grow * L)) | 1
    m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    if inside is not None:  # never beyond the warped photo's own silhouette (+2 px)
        ins = cv2.dilate((inside[y0:y1, x0:x1] > 0.5).astype(np.uint8), np.ones((5, 5), np.uint8))
        m = m * ins
    full = np.zeros((hgt, wid), np.uint8)
    full[y0:y1, x0:x1] = m
    nrm = np.full((hgt, wid, 3), 0.5, np.float32)
    n = dbg["n_map"] * 0.5 + 0.5
    nrm[y0:y1, x0:x1] = np.where(m[..., None] > 0, n, 0.5)
    od = os.path.join(out_dir, "ai_" + name)
    os.makedirs(od, exist_ok=True)
    img8 = (np.clip(warp_lin, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8)
    Image.fromarray(img8).save(os.path.join(od, f"{view}.jpg"), quality=97)
    g8 = img8 if guide_lin is None else (np.clip(guide_lin, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8)
    Image.fromarray(g8).save(os.path.join(od, f"kt_{view}_guide.png"))
    Image.fromarray(full * 255).save(os.path.join(od, f"msk_{view}.png"))
    Image.fromarray((nrm * 255 + 0.5).astype(np.uint8)).save(os.path.join(od, f"nrm_{view}.png"))
    return od

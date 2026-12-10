"""Exports the library noses (GLB heads) as the app's small assets.

Usage (repo root, lab venv):
  python -I tools/lab/nose_library/export_app_assets.py <nose_library_dir> face/engine/src/main/assets/noselib

Per nose <id>:
  <id>.json        midline outline nasion -> subnasale (z forward, y up; mesh units) with the tip
                   index, the front half-width per height (both in the same units), and where the
                   mesh origin sits in the two normal maps
  <id>_front.png   front view of the nose: RGB = surface normal (x right, y down, z to the viewer),
                   alpha = the nose's silhouette
  <id>_side.png    side view, nose pointing right (z -> right), same encoding
"""
import json
import os
import sys

import cv2
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "nose_relight"))
import relight3d as R3  # noqa: E402
import relight_nose as RN  # noqa: E402
from glbio import load_glb  # noqa: E402

NOSES = {
    "man_natural": "ref_man_natural.glb",
    "man_fancy": "ref_man_fancy.glb",
    "woman_natural": "ref_woman_natural.glb",
    "woman_fancy": "ref_woman_fancy.glb",
}
PPU = 900.0  # pixels per mesh unit in the normal maps


def midline(V):
    """Front-most z per height on the midline; returns (ys, z), y ascending."""
    P = V[np.abs(V[:, 0]) < 0.01]
    ys = np.arange(-0.08, 0.50, 0.002)
    z = np.full(len(ys), np.nan)
    for i, y in enumerate(ys):
        band = P[(P[:, 1] >= y - 0.002) & (P[:, 1] < y + 0.004), 2]
        if len(band):
            z[i] = band.max()
    ok = ~np.isnan(z)
    z = np.interp(ys, ys[ok], z[ok])
    z = np.convolve(np.pad(z, 2, mode="edge"), np.ones(5) / 5, mode="valid")
    return ys, z


def landmarks(ys, z):
    """Tip = the most forward point; nasion = deepest point above it; subnasale = first deep point below."""
    band = (ys > 0.02) & (ys < 0.28)
    tip = np.flatnonzero(band)[np.argmax(z[band])]
    above = (ys > ys[tip] + 0.12) & (ys < ys[tip] + 0.30)
    nas = np.flatnonzero(above)[np.argmin(z[above])]
    below = (ys < ys[tip] - 0.06) & (ys > ys[tip] - 0.14)
    sn = np.flatnonzero(below)[np.argmin(z[below])]
    return int(nas), int(tip), int(sn)


def nose_mask_grid(V, y_tip, y_sn, res=0.002):
    """Front half-width per height from the height field (same method as apply_front.py)."""
    w = RN.nose_vertex_weight(V)
    w = np.where((V[:, 1] < y_sn) | (np.abs(V[:, 0]) > 0.13), 0.0, w)
    return w


def half_widths(V, w, y_sn, y_n):
    ys = np.arange(y_sn, y_n + 1e-9, 0.01)
    out = []
    sel = w > 0.5
    P = V[sel]
    for y in ys:
        band = P[np.abs(P[:, 1] - y) < 0.006, 0]
        out.append(float(np.abs(band).max()) if len(band) else 0.0)
    a = np.array(out)
    return ys, np.array([a[max(i - 2, 0):i + 3].max() for i in range(len(a))])


def render(V, N, w, side, y_n, y_sn):
    keep = (w > 0.5) & (V[:, 1] > y_sn + 0.012) & (V[:, 1] < y_n + 0.02)
    if side:
        u, v, d = V[:, 2], -V[:, 1], -V[:, 0]
        Ni = np.stack([N[:, 2], -N[:, 1], -N[:, 0]], 1)
        vis = keep & (Ni[:, 2] > -0.05)
    else:
        u, v, d = V[:, 0], -V[:, 1], V[:, 2]
        Ni = np.stack([N[:, 0], -N[:, 1], N[:, 2]], 1)
        vis = keep & (Ni[:, 2] > -0.05)
    pad = 12
    u0, v0 = u[vis].min() * PPU - pad, v[vis].min() * PPU - pad
    P = np.stack([u * PPU - u0, v * PPU - v0, d * PPU], 1)
    wid = int(P[vis, 0].max()) + pad
    hgt = int(P[vis, 1].max()) + pad
    inb = (P[:, 0] > 1) & (P[:, 1] > 1) & (P[:, 0] < wid - 2) & (P[:, 1] < hgt - 2)
    nm, _ = R3.splat(P, Ni, (hgt, wid), vis & inb, 2.5)
    n = cv2.GaussianBlur(nm.astype(np.float32), (0, 0), 1.0)
    n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6)
    hit = np.zeros((hgt, wid), np.uint8)
    q = vis & inb
    hit[np.round(P[q, 1]).astype(int), np.round(P[q, 0]).astype(int)] = 1
    hit = cv2.morphologyEx(hit, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
    ff = hit.copy()
    cv2.floodFill(ff, np.zeros((hgt + 2, wid + 2), np.uint8), (0, 0), 2)
    solid = (ff != 2).astype(np.uint8)
    cnt, lab, stats, _ = cv2.connectedComponentsWithStats(solid)
    if cnt > 2:  # keep only the nose, drop stray patches of the mask
        solid = (lab == 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])).astype(np.uint8)
    alpha = (solid * 255).astype(np.uint8)
    rgb = ((n * 0.5 + 0.5) * 255 + 0.5).clip(0, 255).astype(np.uint8)
    rgb[alpha == 0] = 128
    return np.dstack([rgb, alpha]), float(-u0), float(-v0)  # origin of the mesh (u = 0, y = 0)


def main(src, out):
    os.makedirs(out, exist_ok=True)
    for nid, fname in NOSES.items():
        V, N, _ = load_glb(os.path.join(src, fname))
        ys, z = midline(V)
        nas, tip, sn = landmarks(ys, z)
        y_n, y_t, y_sn = float(ys[nas]), float(ys[tip]), float(ys[sn])
        w = nose_mask_grid(V, y_t, y_sn)
        wy, hw = half_widths(V, w, y_sn, y_n)
        idx = np.arange(nas, sn - 1, -1)
        step = max(1, len(idx) // 90)
        keep_i = sorted(set(range(0, len(idx), step)) | {len(idx) - 1, int(np.flatnonzero(idx == tip)[0])})
        outline = [[round(float(z[idx[i]]), 5), round(float(ys[idx[i]]), 5)] for i in keep_i]
        tip_index = keep_i.index(int(np.flatnonzero(idx == tip)[0]))
        meta = {
            "id": nid,
            "nasionY": round(y_n, 4),
            "subnasaleY": round(y_sn, 4),
            "tipIndex": tip_index,
            "outline": outline,
            "halfWidthT": [round(float((y - y_sn) / (y_n - y_sn)), 4) for y in wy],
            "halfWidth": [round(float(h), 5) for h in hw],
            "pixelsPerUnit": PPU,
        }
        for key, side in (("front", False), ("side", True)):
            img, ox, oy = render(V, N, w, side, y_n, y_sn)
            Image.fromarray(img, "RGBA").save(os.path.join(out, f"{nid}_{key}.png"), optimize=True)
            meta[key] = {"image": f"{nid}_{key}.png", "originX": round(ox, 2), "originY": round(oy, 2)}
        with open(os.path.join(out, f"{nid}.json"), "w", encoding="utf-8") as f:
            json.dump(meta, f, separators=(",", ":"))
        print(nid, "nasion %.3f tip %.3f subnasale %.3f" % (y_n, y_t, y_sn), "max half-width %.3f" % hw.max())


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])

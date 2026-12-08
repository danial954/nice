"""Measures before/after profile pairs in published rhinoplasty figures (design reference for
the nose styles). Panels are found from the white gutters of the figure; each chosen profile
panel goes through the lab's silhouette analyzer (accuracy/silhouette.py).

Usage (lab venv):
  python -I measure_refs.py grid <figure.jpg>             # print the panel grid
  python -I measure_refs.py run <pairs.tsv> <out_dir>     # measure, write table + overlays
pairs.tsv: case  figure  pre_panel  post_panel   (panel = "row,col", 0-based)

Metrics per panel (unitless or degrees, from the outline points N, K, Prn, Cm, Sn, Ls):
  nla    nasolabial angle (Cm-Sn-Ls)
  goode  tip projection: distance Prn to the N-Sn... approximated as |Prn - Sn| horizontal / |N - Prn|
  hump   max dorsal deviation from the N-Prn line / |N - Prn|   (+ convex)
  len    |N - Prn| / |N - Sn|
"""
import os
import sys

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks.python import BaseOptions, vision
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "accuracy"))
import silhouette as S  # noqa: E402

SEG = os.path.join(HERE, "..", "..", "..", "face", "engine", "src", "main", "assets", "selfie_segmenter.tflite")


def panels(img):
    g = img.mean(2)
    def runs(prof):
        gut = prof > 235
        edges, inside, start = [], False, 0
        for i, v in enumerate(list(~gut) + [False]):
            if v and not inside:
                inside, start = True, i
            elif not v and inside:
                inside = False
                if i - start > 20:
                    edges.append((start, i))
        return edges
    rows = runs(np.percentile(g, 10, axis=1))
    out = []
    for r0, r1 in rows:
        cols = runs(np.percentile(g[r0:r1], 10, axis=0))
        out.append([(c0, r0, c1, r1) for c0, c1 in cols])
    return out


def segment(seg, rgb):
    res = seg.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
    m = np.squeeze(res.confidence_masks[0].numpy_view())
    return (m > 0.5).astype(np.uint8)


def angle(a, b, c):
    u, v = a - b, c - b
    return np.degrees(np.arccos(np.clip(u @ v / (np.linalg.norm(u) * np.linalg.norm(v)), -1, 1)))


def measure(seg, crop):
    up = cv2.resize(crop, None, fx=4, fy=4, interpolation=cv2.INTER_CUBIC)
    mask = segment(seg, up)
    c, border = S.refined_contour(up, mask, edge_radius=6.0)
    chains = S.face_chains(c, border)
    best = None
    for ch in chains:
        d = np.sign(ch[:, 0].mean() - ch[0, 0]) or 1.0
        p = S._pointiness(ch, d, up.shape[1])
        if best is None or p > best[0]:
            best = (p, d, ch)
    _, facing, chain = best
    pts = S.profile_points(chain, facing)
    m = {}
    P = {k: np.asarray(v, float) for k, v in pts.items()}
    if all(k in P for k in ("N", "Prn", "Sn")):
        L = np.linalg.norm(P["Prn"] - P["N"])
        m["len"] = L / np.linalg.norm(P["Sn"] - P["N"])
        m["goode"] = abs(P["Prn"][0] - P["Sn"][0]) / L
        # dorsal deviation along the chain between N and Prn
        i0 = np.argmin(np.linalg.norm(chain - P["N"], axis=1))
        i1 = np.argmin(np.linalg.norm(chain - P["Prn"], axis=1))
        seg_pts = chain[min(i0, i1):max(i0, i1) + 1]
        d = P["Prn"] - P["N"]
        nrm = np.array([d[1], -d[0]]) / L
        dev = (seg_pts - P["N"]) @ nrm
        dev *= np.sign(facing) * (1 if (P["Prn"][1] > P["N"][1]) else -1)
        m["hump"] = dev.max() / L
        m["dip"] = dev.min() / L
    if all(k in P for k in ("Cm", "Sn", "Ls")):
        m["nla"] = angle(P["Cm"], P["Sn"], P["Ls"])
    return m, up, chain, P


def main():
    mode = sys.argv[1]
    if mode == "grid":
        img = np.asarray(Image.open(sys.argv[2]).convert("RGB"))
        for r, row in enumerate(panels(img)):
            print(r, [f"{c}:{b}" for c, b in enumerate(row)])
        return
    pairs, out = sys.argv[2], sys.argv[3]
    os.makedirs(out, exist_ok=True)
    opts = vision.ImageSegmenterOptions(base_options=BaseOptions(model_asset_path=SEG), output_confidence_masks=True)
    rows = []
    with vision.ImageSegmenter.create_from_options(opts) as seg:
        for line in open(pairs, encoding="utf-8"):
            if not line.strip() or line.startswith("#"):
                continue
            case, fig, pre, post = line.split("\t")[:4]
            img = np.asarray(Image.open(fig).convert("RGB"))
            grid = panels(img)
            res, vis = {}, []
            for tag, pid in (("pre", pre), ("post", post)):
                pid = pid.strip()
                if pid.startswith("box:"):
                    x0, y0, x1, y1 = map(int, pid[4:].split(","))
                else:
                    r, c = map(int, pid.split(","))
                    x0, y0, x1, y1 = grid[r][c]
                try:
                    m, up, chain, P = measure(seg, img[y0:y1, x0:x1])
                except Exception as e:  # noqa: BLE001
                    m, up, chain, P = {"err": str(e)[:40]}, cv2.resize(img[y0:y1, x0:x1], None, fx=4, fy=4), None, {}
                res[tag] = m
                o = up.copy()
                if chain is not None:
                    cv2.polylines(o, [chain.astype(np.int32)], False, (0, 255, 0), 2)
                for k, p in P.items():
                    cv2.circle(o, tuple(int(v) for v in p), 6, (255, 0, 0), -1)
                    cv2.putText(o, k, (int(p[0]) + 8, int(p[1])), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (255, 255, 0), 2)
                cv2.putText(o, f"{case} {tag}", (10, 40), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (255, 255, 0), 3)
                vis.append(o)
            h = min(v.shape[0] for v in vis)
            Image.fromarray(np.hstack([cv2.resize(v, (int(v.shape[1] * h / v.shape[0]), h)) for v in vis])).save(
                os.path.join(out, f"{case}.jpg"), quality=85)
            keys = ("nla", "goode", "hump", "dip", "len")
            fmt = lambda m: " ".join(f"{k}={m[k]:.3f}" if k in m and k != "nla" else (f"nla={m['nla']:.1f}" if k in m else f"{k}=-") for k in keys)  # noqa: E731
            rows.append(f"{case}\tPRE {fmt(res['pre'])}\tPOST {fmt(res['post'])}")
            print(rows[-1])
    with open(os.path.join(out, "measurements.tsv"), "w", encoding="utf-8") as f:
        f.write("\n".join(rows) + "\n")


if __name__ == "__main__":
    main()

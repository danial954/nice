"""Runs every landmark method on the phase-C sample photos and writes predictions + overlays.

Usage (from the repository root):
  python -I tools/lab/accuracy/detect.py <phase-c folder> [--models <dir>]

Reads   <phase-c>/<set>/<view>*.jpg   (front / oblique / profile)
Writes  <phase-c>/_lab/predictions.json   {"<set>/<file>": {size, view, facing, methods:{M:{P:[x,y]}}}}
        <phase-c>/_lab/overlays/<set>__<file>.jpg   (faces: never commit these)

Methods
  MP   Face Landmarker on the full still (indices as in the app).
  MPC  Face Landmarker on a padded head crop (box from MP, else from the person mask).
  SIL  profile: silhouette points from the refined person-mask outline; Ac taken from MPC/MP.
       oblique: MP/MPC with the dorsal line snapped to the strongest image edge.
       front: same as MPC (no silhouette information).
"""
import argparse
import json
import os
import sys
import time
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import cv2  # noqa: E402
import mediapipe as mp  # noqa: E402
import numpy as np  # noqa: E402
from mediapipe.tasks.python import BaseOptions, vision  # noqa: E402
from PIL import Image, ImageOps  # noqa: E402

import points as P  # noqa: E402
import silhouette as S  # noqa: E402

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
LANDMARKER = os.path.join(REPO, "face", "engine", "src", "main", "assets", "face_landmarker.task")
SEGMENTER_URL = (
    "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/"
    "float16/latest/selfie_segmenter.tflite"
)

COLORS = {"MARK": (60, 200, 90), "MP": (70, 120, 255), "MPC": (40, 220, 230), "SIL": (255, 140, 40)}


def load_upright(path):
    return np.ascontiguousarray(np.asarray(ImageOps.exif_transpose(Image.open(path)).convert("RGB")))


def landmarks(det, rgb):
    res = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
    if not res.face_landmarks:
        return None
    h, w = rgb.shape[:2]
    return np.array([[p.x * w, p.y * h, p.z * w] for p in res.face_landmarks[0]])


def segment(seg, rgb):
    res = seg.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
    m = res.confidence_masks[0].numpy_view().astype(np.float32)
    if m.ndim == 3:
        m = m[..., 0]
    if m.shape != rgb.shape[:2]:
        m = cv2.resize(m, (rgb.shape[1], rgb.shape[0]), interpolation=cv2.INTER_LINEAR)
    return m


def box_from_landmarks(lm, shape, pad=0.45):
    x0, y0 = lm[:, 0].min(), lm[:, 1].min()
    x1, y1 = lm[:, 0].max(), lm[:, 1].max()
    side = max(x1 - x0, y1 - y0) * (1 + 2 * pad)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    return _clip_box(cx - side / 2, cy - side / 2, cx + side / 2, cy + side / 2, shape)


def box_from_mask(mask, shape):
    """Head box from the person mask: width of the top of the head, square below it."""
    rows = np.where((mask > 0.5).any(axis=1))[0]
    if len(rows) == 0:
        return None
    top = rows[0]
    h = shape[0]
    band = mask[top : top + max(10, int(0.18 * (h - top)))] > 0.5
    cols = np.where(band.any(axis=0))[0]
    wh = cols[-1] - cols[0]
    cx = (cols[0] + cols[-1]) / 2
    side = 1.9 * wh
    return _clip_box(cx - side / 2, top - 0.1 * wh, cx + side / 2, top - 0.1 * wh + side, shape)


def _clip_box(x0, y0, x1, y1, shape):
    h, w = shape[:2]
    return [int(max(0, x0)), int(max(0, y0)), int(min(w, x1)), int(min(h, y1))]


def facing_from_landmarks(lm):
    return 1.0 if lm[4, 0] > lm[:468, 0].mean() else -1.0


def draw_overlay(rgb, box, contour, methods, marks, path):
    x0, y0, x1, y1 = box
    img = cv2.cvtColor(rgb[y0:y1, x0:x1], cv2.COLOR_RGB2BGR).copy()
    scale = 900 / max(img.shape[:2])
    img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)

    def tp(p):
        return (int(round((p[0] - x0) * scale)), int(round((p[1] - y0) * scale)))

    if contour is not None:
        cv2.polylines(img, [np.array([tp(p) for p in contour], np.int32)], True, (0, 230, 255), 1)
    layers = dict(methods)
    if marks:
        layers["MARK"] = {k: v for k, v in marks.items() if v}
    for name, pts in layers.items():
        col = COLORS.get(name, (255, 255, 255))[::-1]
        for code, p in pts.items():
            q = tp(p)
            cv2.drawMarker(img, q, col, cv2.MARKER_CROSS if name != "MARK" else cv2.MARKER_TILTED_CROSS, 12, 2)
            if name in ("SIL", "MARK"):
                cv2.putText(img, code, (q[0] + 6, q[1] - 6), cv2.FONT_HERSHEY_SIMPLEX, 0.4, col, 1, cv2.LINE_AA)
    y = 18
    for name in layers:
        cv2.putText(img, name, (8, y), cv2.FONT_HERSHEY_SIMPLEX, 0.55, COLORS.get(name, (255, 255, 255))[::-1], 2)
        y += 20
    cv2.imwrite(path, img, [cv2.IMWRITE_JPEG_QUALITY, 88])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("root")
    ap.add_argument("--models", default=os.path.join(os.path.expanduser("~"), "nice-lab-models"))
    args = ap.parse_args()

    os.makedirs(args.models, exist_ok=True)
    seg_path = os.path.join(args.models, "selfie_segmenter.tflite")
    if not os.path.exists(seg_path):
        urllib.request.urlretrieve(SEGMENTER_URL, seg_path)

    lab = os.path.join(args.root, "_lab")
    os.makedirs(os.path.join(lab, "overlays"), exist_ok=True)
    marks_path = os.path.join(lab, "marks.json")
    marks = json.load(open(marks_path, encoding="utf-8"))["marks"] if os.path.exists(marks_path) else {}

    det = vision.FaceLandmarker.create_from_options(
        vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=LANDMARKER), num_faces=1)
    )
    seg = vision.ImageSegmenter.create_from_options(
        vision.ImageSegmenterOptions(base_options=BaseOptions(model_asset_path=seg_path), output_confidence_masks=True)
    )

    out = {}
    for set_name in sorted(os.listdir(args.root)):
        d = os.path.join(args.root, set_name)
        if set_name.startswith("_") or not os.path.isdir(d):
            continue
        for fname in sorted(os.listdir(d)):
            view = P.view_of(fname)
            if view is None or not fname.lower().endswith((".jpg", ".jpeg")):
                continue
            key = f"{set_name}/{fname}"
            t0 = time.time()
            rgb = load_upright(os.path.join(d, fname))
            rec = {"size": [rgb.shape[1], rgb.shape[0]], "view": view, "methods": {}}

            lm = landmarks(det, rgb)
            if lm is not None:
                rec["methods"]["MP"] = P.mp_points(lm, view)
            box = box_from_landmarks(lm, rgb.shape) if lm is not None else box_from_mask(segment(seg, rgb), rgb.shape)
            rec["box"] = box
            x0, y0, x1, y1 = box
            crop = rgb[y0:y1, x0:x1]
            lmc = landmarks(det, crop)
            if lmc is not None:
                lmc[:, 0] += x0
                lmc[:, 1] += y0
                rec["methods"]["MPC"] = P.mp_points(lmc, view)
            best = lmc if lmc is not None else lm
            contour = None
            if view == "front":
                if best is not None:
                    rec["methods"]["SIL"] = P.mp_points(best, view)
            elif view == "oblique":
                if best is not None:
                    snapped = S.snap_dorsum(rgb, best, radius=max(4.0, 0.012 * (x1 - x0)))
                    lm2 = best.copy()
                    for idx, p in snapped.items():
                        lm2[idx, :2] = p
                    rec["methods"]["SIL"] = P.mp_points(lm2, view)
            else:
                # The whole head must be inside the silhouette crop: box from the person mask.
                hb = box_from_mask(segment(seg, rgb), rgb.shape)
                rec["head_box"] = hb
                x0, y0, x1, y1 = hb
                crop = rgb[y0:y1, x0:x1]
                mask = segment(seg, crop)
                c, border = S.refined_contour(crop, mask, edge_radius=max(4.0, 0.012 * (x1 - x0)))
                if c is not None and (~border).sum() > 50:
                    contour = c + [x0, y0]
                    chains = S.face_chains(c, border)
                    facing = facing_from_landmarks(best) if best is not None else S.facing_from_contour(chains, x1 - x0)
                    rec["facing"] = facing
                    chain = max(chains, key=lambda ch: (np.sign(ch[:, 0].mean() - ch[0, 0]) == facing, len(ch)))
                    pts = {k: (np.asarray(v) + [x0, y0]).tolist() for k, v in S.profile_points(chain, facing).items()}
                    if best is not None:
                        pts["Ac"] = P.mp_points(best, view)["Ac"]
                    rec["methods"]["SIL"] = pts
            rec["seconds"] = round(time.time() - t0, 2)
            out[key] = rec
            safe = key.replace("/", "__").replace(" ", "_")
            draw_overlay(rgb, rec.get("head_box", box), contour, rec["methods"], marks.get(key), os.path.join(lab, "overlays", safe))
            found = {m: len(v) for m, v in rec["methods"].items()}
            print(f"{key:40s} {view:8s} {found} {rec['seconds']} s")

    with open(os.path.join(lab, "predictions.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1)
    print("wrote", os.path.join(lab, "predictions.json"))


if __name__ == "__main__":
    main()

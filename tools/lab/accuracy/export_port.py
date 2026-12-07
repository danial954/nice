"""Exports head crops + masks of the profile photos for checking the Kotlin port
(`ProfilePortLab` in :face:geometry) against this lab's silhouette method.

Usage: python -I tools/lab/accuracy/export_port.py <phase-c folder>
Writes <phase-c>/_lab/port/<n>.rgb (uint8 RGB), <n>.mask (float32 little-endian) and
<n>.txt (line 1: width height facing key; then "CODE x y" per point of this lab, crop pixels).
Faces: never commit.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import numpy as np  # noqa: E402
from mediapipe.tasks.python import BaseOptions, vision  # noqa: E402

import detect as D  # noqa: E402
import silhouette as S  # noqa: E402

root = sys.argv[1]
out_dir = os.path.join(root, "_lab", "port")
os.makedirs(out_dir, exist_ok=True)
seg_path = os.path.join(os.path.expanduser("~"), "nice-lab-models", "selfie_segmenter.tflite")
seg = vision.ImageSegmenter.create_from_options(
    vision.ImageSegmenterOptions(base_options=BaseOptions(model_asset_path=seg_path), output_confidence_masks=True)
)
pred = json.load(open(os.path.join(root, "_lab", "predictions.json"), encoding="utf-8"))
n = 0
for key, rec in pred.items():
    if rec["view"] != "profile" or "facing" not in rec:
        continue
    rgb = D.load_upright(os.path.join(root, key))
    x0, y0, x1, y1 = D.box_from_mask(D.segment(seg, rgb), rgb.shape)
    crop = np.ascontiguousarray(rgb[y0:y1, x0:x1])
    mask = D.segment(seg, crop).astype("<f4")
    facing = rec["facing"]
    c, border = S.refined_contour(crop, mask, edge_radius=max(4.0, 0.012 * (x1 - x0)))
    chains = S.face_chains(c, border)
    chain = max(chains, key=lambda ch: (np.sign(ch[:, 0].mean() - ch[0, 0]) == facing, len(ch)))
    pts = {k: np.asarray(v).tolist() for k, v in S.profile_points(chain, facing).items()}
    crop.tofile(os.path.join(out_dir, f"{n}.rgb"))
    mask.tofile(os.path.join(out_dir, f"{n}.mask"))
    with open(os.path.join(out_dir, f"{n}.txt"), "w", encoding="utf-8") as f:
        f.write(f"{crop.shape[1]} {crop.shape[0]} {facing} {key}\n")
        for code, (px, py) in pts.items():
            f.write(f"{code} {px} {py}\n")
    n += 1
print("exported", n)

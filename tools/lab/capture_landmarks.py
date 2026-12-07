"""Face Landmarker points of camera stills (un-mirrored, EXIF-rotated), for the capture lab.

Usage: python -I capture_landmarks.py <face_landmarker.task> <out_dir> <image> ...
Writes <out_dir>/<name>.txt: "width height" on the first line, then x y z per landmark in
pixels of the upright image (z on the x scale) — the convention of FaceMeasurer with
mirrored = false. Also writes blendshapes to <name>.blend.txt. Images are only read.
"""
import os
import sys

import mediapipe as mp
import numpy as np
from mediapipe.tasks.python import BaseOptions, vision
from PIL import Image, ImageOps

model, out_dir, *images = sys.argv[1:]
opts = vision.FaceLandmarkerOptions(
    base_options=BaseOptions(model_asset_path=model),
    num_faces=1,
    output_face_blendshapes=True,
)
os.makedirs(out_dir, exist_ok=True)
with vision.FaceLandmarker.create_from_options(opts) as det:
    for path in images:
        name = os.path.splitext(os.path.basename(path))[0]
        upright = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
        raw = np.ascontiguousarray(np.asarray(upright))
        res = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=raw))
        if not res.face_landmarks:
            print("no face", name)
            continue
        w, h = upright.size
        with open(os.path.join(out_dir, f"{name}.txt"), "w") as f:
            f.write(f"{w} {h}\n")
            for lm in res.face_landmarks[0]:
                f.write(f"{lm.x * w} {lm.y * h} {lm.z * w}\n")
        with open(os.path.join(out_dir, f"{name}.blend.txt"), "w") as f:
            for c in res.face_blendshapes[0]:
                f.write(f"{c.category_name} {c.score}\n")
        print(name, len(res.face_landmarks[0]))

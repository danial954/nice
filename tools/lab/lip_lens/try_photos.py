"""The simple lip lens with fixed settings on any photos: rows of original | +8 % | +20 %.

Usage:  python -I tools/lab/lip_lens/try_photos.py <out jpg> <photo> [<photo> ...]
Faces: never commit the output.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import cv2  # noqa: E402
import numpy as np  # noqa: E402
from mediapipe.tasks.python import BaseOptions, vision  # noqa: E402
from PIL import Image, ImageOps  # noqa: E402

import simple_lens as L  # noqa: E402


def main():
    out, *photos = sys.argv[1:]
    det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=L.F.MODEL)))
    rows = []
    for f in photos:
        im = ImageOps.exif_transpose(Image.open(f)).convert("RGB")
        im.thumbnail((1200, 1200))
        im = np.ascontiguousarray(np.asarray(im))
        p = L.F.detect(det, im)
        if p is None:
            print(os.path.basename(f), "no face")
            continue
        c, r = p[[61, 291, 0, 17]].mean(0), max(np.linalg.norm(p[61] - p[291]), 0.45 * np.linalg.norm(p[1] - p[152])) * 0.85
        m = cv2.getAffineTransform(np.float32([c + [-r, -0.72 * r], c + [r, -0.72 * r], c + [-r, 0.72 * r]]), np.float32([[0, 0], [560, 0], [0, 403]]))
        cut = lambda a: cv2.warpAffine(a, m, (560, 403), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        rows.append(np.hstack([cut(im), cut(L.lens(im, p, 0.08, 0.08)), cut(L.lens(im, p, 0.22, 0.2))]))
        print(os.path.basename(f), im.shape, "mouth width %.0f px" % np.linalg.norm(p[61] - p[291]))
    Image.fromarray(np.vstack(rows)).save(out, quality=90)


if __name__ == "__main__":
    main()

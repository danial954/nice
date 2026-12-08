"""Port check of the template method: the lab vs the app's Kotlin (TemplateRelightLab).

1. Lab, with the app's presets, exporting inputs and results (repo root, lab venv):
     set NICE_PRESETS=procedures/rhinoplasty/src/main/assets/procedures/rhinoplasty.json
     set NICE_EXPORT=<dir>
     python -I tools/lab/nose_relight/relight3d.py <asset> <front.jpg> <out_dir>
     python -I tools/lab/nose_relight/relight_profile.py <asset> <profile.jpg> <out_dir>
2. Kotlin on the same inputs (writes kt_*.argb):
     gradlew :procedures:rhinoplasty:testDebugUnitTest --tests '*TemplateRelightLab*' -PniceLab=<dir>
3. Compare (prints the difference inside the edited pixels, writes kt_*.png and cmp_*.png):
     python -I tools/lab/nose_relight/port_check.py <dir>

Images cross over as .argb: little-endian u32 width, u32 height, then u32 ARGB per pixel (the
Android unit tests have no image codecs). Photos and results stay out of git.
"""
import os
import struct
import sys

import numpy as np
from PIL import Image


def write_argb(path, rgb):
    h, w = rgb.shape[:2]
    a = rgb.astype(np.uint32)
    px = (0xFF << 24) | (a[..., 0] << 16) | (a[..., 1] << 8) | a[..., 2]
    with open(path, "wb") as f:
        f.write(struct.pack("<2I", w, h))
        f.write(px.astype("<u4").tobytes())


def read_argb(path):
    b = open(path, "rb").read()
    w, h = struct.unpack_from("<2I", b, 0)
    px = np.frombuffer(b, "<u4", w * h, 8).reshape(h, w)
    return np.stack([(px >> 16) & 0xFF, (px >> 8) & 0xFF, px & 0xFF], -1).astype(np.uint8)


def compare(d):
    for view in ("front", "profile"):
        src = os.path.join(d, f"{view}.argb")
        if not os.path.exists(src):
            continue
        orig = read_argb(src).astype(float)
        for s in ("natural", "semi", "fancy"):
            kp = os.path.join(d, f"kt_{view}_{s}.argb")
            pp = os.path.join(d, f"py_{view}_{s}.png")
            if not (os.path.exists(kp) and os.path.exists(pp)):
                continue
            k = read_argb(kp)
            Image.fromarray(k).save(os.path.join(d, f"kt_{view}_{s}.png"))
            k = k.astype(float)
            p = np.asarray(Image.open(pp).convert("RGB")).astype(float)
            changed = (np.abs(p - orig).max(2) > 3) | (np.abs(k - orig).max(2) > 3)
            diff = np.abs(p - k).max(2)
            print(f"{view} {s}: changed px {changed.sum()}, lab vs app: mean {diff[changed].mean():.2f}, "
                  f"p95 {np.percentile(diff[changed], 95):.1f}, p99.9 {np.percentile(diff[changed], 99.9):.0f}")
            ys, xs = np.where(changed)
            crop = (slice(ys.min(), ys.max() + 1), slice(xs.min(), xs.max() + 1))
            sheet = np.hstack([orig[crop], p[crop], k[crop], np.dstack([np.clip(diff[crop] * 8, 0, 255)] * 3)])
            Image.fromarray(sheet.astype(np.uint8)).save(os.path.join(d, f"cmp_{view}_{s}.png"))


if __name__ == "__main__":
    compare(sys.argv[1])

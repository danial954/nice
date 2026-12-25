"""What the network has to give, made from a pair of pair.py, and what the lens would then show.

The output has 8 values for every second pixel: shift x, y; light; its share; paint r, g, b; its share. `targets` works
them out from the exact place of every piece of skin; `apply` is what the shader does with them. python -I answer.py
<pairs dir> <sheet.png> compares the result with the true "after" picture: the best any training can reach."""
import json
import pathlib
import sys

import cv2
import numpy as np

SOFT = 2.0  # pixels (of the half-size grid) the light is smoothed by: skin detail must not end up in it
MOST = 2.2  # the light is at most this times brighter or darker


def _blur(v, s, w=None):
    if w is None:
        return cv2.GaussianBlur(v, (0, 0), s)
    a = cv2.GaussianBlur(w, (0, 0), s)
    return cv2.GaussianBlur(v * (w[..., None] if v.ndim == 3 else w), (0, 0), s) / np.maximum(a[..., None] if v.ndim == 3 else a, 1e-4)


def _pixels(side):
    y, x = np.mgrid[0:side, 0:side].astype(np.float32)
    return np.stack([x, y], -1)


def shifted(before, shift):
    """`before` seen through a shift given for every second pixel (pixels of the full picture)."""
    side = before.shape[0]
    p = _pixels(side) + cv2.resize(shift, (side, side), interpolation=cv2.INTER_LINEAR)
    return cv2.remap(before, p[..., 0], p[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def targets(before, after, at, seen):
    side = before.shape[0]
    half = lambda v: cv2.resize(v, (side // 2, side // 2), interpolation=cv2.INTER_AREA)
    own = np.stack(np.meshgrid(*[np.arange(side // 2, dtype=np.float32) * 2 + 1] * 2), -1)
    seen = seen.astype(np.float32)
    # hidden skin has no place of its own: its shift is filled in from the skin around it
    shift = at - own
    hole = seen < 0.5
    for s in (2, 4, 8, 16):
        near = _blur(seen, s)
        fill = _blur(shift, s, seen)
        use = hole & (near > 0.08)
        shift[use] = fill[use]
        hole &= ~use
    warped = shifted(before, shift)
    grey = lambda v: half(v).mean(-1) + 0.012
    light = np.clip(_blur(np.log(grey(after)) - np.log(grey(warped)), SOFT, np.maximum(seen, 0.02)), -np.log(MOST), np.log(MOST))
    lit = warped * np.exp(cv2.resize(light, (side, side)))[..., None]
    # paint only where shift and light leave something over: skin that was hidden, nostrils that open or close
    # (measured against the brightness of the skin, or nostrils on dark skin would be missed)
    skin = np.median(grey(after)[seen > 0.5])
    off = np.abs(_blur(half(after) - half(lit), 0.7)).max(-1) / skin
    share = np.clip(_blur(np.clip((off - 0.07) / 0.1, 0, 1), 0.8) * 1.4, 0, 1)
    return dict(shift=shift, light=light, paint=half(after), share=share)


def apply(before, t):
    side = before.shape[0]
    up = lambda v: cv2.resize(v, (side, side), interpolation=cv2.INTER_LINEAR)
    lit = shifted(before, t["shift"]) * np.exp(up(t["light"]))[..., None]
    k = up(t["share"])[..., None]
    return np.clip(lit * (1 - k) + up(t["paint"]) * k, 0, 1)


def main():
    folder, sheet = pathlib.Path(sys.argv[1]), sys.argv[2]
    rows = []
    for f in sorted(folder.glob("*.npz"), key=lambda f: int(f.stem)):
        z = np.load(f)
        info = json.loads(str(z["info"]))
        a, b = (cv2.imread(str(folder / f"{f.stem}_{k}.png")).astype(np.float32) / 255 for k in ("before", "after"))
        t = targets(a, b, z["at"].astype(np.float32), z["seen"])
        out = apply(a, t)
        moved = np.linalg.norm(t["shift"], axis=-1)
        nose = cv2.resize((moved > 0.5).astype(np.float32), a.shape[:2]) > 0.5
        err = lambda v: np.abs(v - b).mean(-1)[nose].mean() * 255
        only = apply(a, {**t, "share": t["share"] * 0})
        print(f"{f.stem:>5} {info['head']:13s} {info['style']:8s} yaw {info['yaw']:5.1f}  most shift {moved.max():5.1f} px  error of 255: before {err(a):5.1f}"
              f"  shift+light {err(only):4.1f}  with paint {err(out):4.1f}  painted {100 * (t['share'] > .5).mean():.1f} %")
        share = np.repeat(cv2.resize(t["share"], a.shape[:2])[..., None], 3, 2)
        rows.append(np.hstack([a, only, out, b, share]))
    cv2.imwrite(sheet, (np.vstack(rows) * 255).clip(0, 255).astype(np.uint8))


if __name__ == "__main__":
    main()

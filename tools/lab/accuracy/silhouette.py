"""Silhouette refinement for profile photos (and edge snapping for oblique ones).

Pipeline (all in pixels of the head crop):
  1. person mask from MediaPipe Selfie Segmenter (256×256 model, run on the head crop),
  2. outer contour of the mask, smoothed and resampled every pixel,
  3. each contour point moved along its normal to the strongest colour edge nearby
     (Gaussian prior around the mask edge, sub-pixel by a parabola fit),
  4. the face side of the outline (top of the head → down the face to the crop border),
  5. anatomical points by contour geometry: tip = most anterior point, nasion / subnasale =
     deepest points below the chords glabella–tip / tip–upper lip, etc.

Written to be ported to Kotlin: only array maths, no learned parts besides the segmenter.
"""
import cv2
import numpy as np

# ---------------------------------------------------------------- contour


def _smooth_closed(c, sigma):
    if sigma <= 0:
        return c
    r = int(3 * sigma) + 1
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    pad = np.concatenate([c[-r:], c, c[:r]])
    return np.stack([np.convolve(pad[:, i], k, mode="valid") for i in range(2)], axis=1)


def _smooth_open(c, sigma):
    r = int(3 * sigma) + 1
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    pad = np.concatenate([np.repeat(c[:1], r, 0), c, np.repeat(c[-1:], r, 0)])
    return np.stack([np.convolve(pad[:, i], k, mode="valid") for i in range(2)], axis=1)


def _resample_closed(c, step=1.0):
    d = np.hypot(*np.diff(np.vstack([c, c[:1]]), axis=0).T)
    s = np.concatenate([[0], np.cumsum(d)])
    n = max(8, int(s[-1] / step))
    t = np.linspace(0, s[-1], n, endpoint=False)
    cc = np.vstack([c, c[:1]])
    return np.stack([np.interp(t, s, cc[:, i]) for i in range(2)], axis=1)


def _normals(c, mask):
    t = np.roll(c, -2, axis=0) - np.roll(c, 2, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-9
    n = np.stack([t[:, 1], -t[:, 0]], axis=1)
    # Orient outward: the mask must be lower a few pixels along +n.
    probe = c + 3 * n
    h, w = mask.shape
    px = np.clip(probe[:, 0].round().astype(int), 0, w - 1)
    py = np.clip(probe[:, 1].round().astype(int), 0, h - 1)
    if (mask[py, px] > 0.5).mean() > 0.5:
        n = -n
    return n


def _bilinear(img, x, y):
    h, w = img.shape[:2]
    x = np.clip(x, 0, w - 1.001)
    y = np.clip(y, 0, h - 1.001)
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = (x - x0)[..., None], (y - y0)[..., None]
    a = img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx
    b = img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx
    return a * (1 - fy) + b * fy


def snap_to_edges(img, pts, normals, radius, prior_sigma=None, step=0.5):
    """Offsets along the normals to the strongest colour edge within ±radius (sub-pixel)."""
    prior_sigma = prior_sigma or radius / 2
    t = np.arange(-radius, radius + step, step)
    xs = pts[:, 0:1] + normals[:, 0:1] * t[None]
    ys = pts[:, 1:2] + normals[:, 1:2] * t[None]
    prof = _bilinear(img, xs, ys)  # N × T × 3
    der = np.linalg.norm(np.gradient(prof, step, axis=1), axis=2)  # N × T
    score = der * np.exp(-0.5 * (t / prior_sigma) ** 2)[None]
    i = np.clip(score.argmax(axis=1), 1, len(t) - 2)
    a, b, c = (score[np.arange(len(i)), i + k] for k in (-1, 0, 1))
    den = a - 2 * b + c
    with np.errstate(divide="ignore", invalid="ignore"):
        frac = np.where(np.abs(den) > 1e-9, 0.5 * (a - c) / den, 0.0)
    off = t[i] + np.clip(frac, -1, 1) * step
    strength = der[np.arange(len(i)), i]
    off = np.where(strength < 1.0, 0.0, off)  # no edge (e.g. the crop border): stay
    return off, strength


def refined_contour(rgb, mask, edge_radius):
    """Outer contour of the mask (crop pixels), snapped to image edges. Returns points and a
    flag per point telling whether it lies on the crop border (not a real outline)."""
    m = (mask >= 0.5).astype(np.uint8)
    cnts, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not cnts:
        return None, None
    c = max(cnts, key=cv2.contourArea)[:, 0, :].astype(float)
    c = _resample_closed(_smooth_closed(c, 2.0), 1.0)
    n = _normals(c, mask)
    blur = cv2.GaussianBlur(rgb.astype(np.float32), (0, 0), 1.0)
    off, _ = snap_to_edges(blur, c, n, edge_radius)
    # Robust smoothing of the offsets along the outline, then of the points.
    k = 7
    pad = np.concatenate([off[-k:], off, off[:k]])
    off = np.array([np.median(pad[i : i + 2 * k + 1]) for i in range(len(off))])
    c = _smooth_closed(c + off[:, None] * n, 1.0)
    h, w = mask.shape
    border = (c[:, 0] < 3) | (c[:, 1] < 3) | (c[:, 0] > w - 4) | (c[:, 1] > h - 4)
    return c, border


def face_chains(contour, border):
    """The two open chains from the top of the head down each side to the crop border."""
    ok = np.where(~border)[0]
    top = ok[np.argmin(contour[ok, 1])]
    n = len(contour)
    chains = []
    for step in (1, -1):
        idx = [top]
        i = top
        for _ in range(n - 1):
            i = (i + step) % n
            if border[i]:
                break
            idx.append(i)
        chains.append(contour[idx])
    return chains


def _pointiness(chain, direction, scale):
    a = chain[:, 0] * direction
    y = chain[:, 1]
    span = y.max() - y.min()
    band = (y > y.min() + 0.2 * span) & (y < y.min() + 0.75 * span)
    if band.sum() < 10:
        return 0.0
    i = np.where(band)[0][np.argmax(a[band])]
    w = int(0.06 * scale)
    lo, hi = max(0, i - w), min(len(a) - 1, i + w)
    return (a[i] - 0.5 * (a[lo] + a[hi])) / scale


def facing_from_contour(chains, scale):
    """+1 if the face looks towards +x in the image, -1 otherwise: the face side has the
    sharpest anterior extreme (the nose); the back of the head is round."""
    best = None
    for ch in chains:
        direction = np.sign(ch[:, 0].mean() - ch[0, 0]) or 1.0
        p = _pointiness(ch, direction, scale)
        if best is None or p > best[0]:
            best = (p, direction)
    return best[1]


# ---------------------------------------------------------------- profile points


def _depth(chain, i0, i1, inner_dir):
    """Index between i0 and i1 farthest from the chord i0–i1 on the side inner_dir (a unit
    vector), and that distance."""
    if i1 - i0 < 3:
        return (i0 + i1) // 2, 0.0
    a, b = chain[i0], chain[i1]
    d = b - a
    nrm = np.array([d[1], -d[0]]) / (np.hypot(*d) + 1e-9)
    if nrm @ inner_dir < 0:
        nrm = -nrm
    dist = (chain[i0 : i1 + 1] - a) @ nrm
    k = int(np.argmax(dist))
    return i0 + k, float(dist[k])


def _argmax_in(values, mask):
    idx = np.where(mask)[0]
    return None if len(idx) == 0 else int(idx[np.argmax(values[idx])])


def _argmin_in(values, mask):
    idx = np.where(mask)[0]
    return None if len(idx) == 0 else int(idx[np.argmin(values[idx])])


def profile_points(chain, facing):
    """Anatomical points on the face-side chain (ordered top of head → down). Returns
    {code: [x, y]} for the points it finds."""
    x, y = chain[:, 0], chain[:, 1]
    a = x * facing
    s = np.arange(len(chain))
    y0, span = y.min(), y.max() - y.min()
    back = np.array([-facing, 0.0])  # unit vector pointing into the face
    out = {}

    prn = _argmax_in(a, (y > y0 + 0.2 * span) & (y < y0 + 0.8 * span))
    if prn is None:
        return out
    out["Prn"] = chain[prn]
    d0 = y[prn] - y0

    n0 = _argmin_in(a, (s < prn) & (y > y[prn] - 0.5 * d0) & (y < y[prn] - 0.12 * d0))
    if n0 is not None:
        # Soft-tissue glabella lies ~1.5–2 cm above the nasion: search half a nose length up
        # (the nose length is first estimated from the deepest point n0).
        nose0 = np.hypot(*(chain[prn] - chain[n0]))
        # Lab finding (Dec 7): on a flat forehead the outline has no brow bulge, and the hand
        # marks put G at the eyebrows (a texture cue). This rule is kept as the baseline; G is not
        # solved by the outline (see the report).
        g = _argmax_in(a, (s < n0) & (y > y[n0] - 0.5 * nose0))
        if g is not None:
            out["G"] = chain[g]
            n, _ = _depth(chain, g, prn, back)
            out["N"] = chain[n]
            k, _ = _depth(chain, n, prn, -back)
            out["K"] = chain[k]
    if "N" not in out:
        return out
    nose = np.hypot(*(chain[prn] - out["N"]))

    sn0 = _argmin_in(a, (s > prn) & (y < y[prn] + 0.6 * nose))
    if sn0 is None:
        return out
    ls = _argmax_in(a, (s > sn0) & (y < y[sn0] + 0.5 * nose))
    if ls is None:
        return out
    out["Ls"] = chain[ls]
    sn, _ = _depth(chain, prn, ls, back)
    out["Sn"] = chain[sn]
    cm, _ = _depth(chain, prn, sn, -back + np.array([0.0, 1.0]))
    out["Cm"] = chain[cm]

    li = _argmax_in(a, (s > ls) & (y > y[ls] + 0.15 * nose) & (y < y[ls] + 0.6 * nose))
    if li is None:
        return out
    b = _argmin_in(a, (s > li) & (y < y[li] + 0.6 * nose))
    if b is None:
        return out
    pg = _argmax_in(a, (s > b) & (y < y[b] + 0.7 * nose))
    if pg is None:
        return out
    out["Pg"] = chain[pg]

    # Tip, by the same rule as the hand marks: the point of the nose farthest in front of the
    # glabella–pogonion line (not just the most forward image column, which moves on a round tip
    # when the head is tilted). Points whose chords used the tip are recomputed.
    if "G" in out:
        gp = out["Pg"] - out["G"]
        fwd = np.array([gp[1], -gp[0]]) / (np.hypot(*gp) + 1e-9)
        if fwd @ np.array([facing, 0.0]) < 0:
            fwd = -fwd
        nn = int(np.argmin(np.hypot(*(chain - out["N"]).T)))
        prn2 = nn + int(np.argmax((chain[nn:sn + 1] - out["G"]) @ fwd))
        if prn2 != prn:
            prn = prn2
            out["Prn"] = chain[prn]
            k, _ = _depth(chain, nn, prn, -back)
            out["K"] = chain[k]
            sn, _ = _depth(chain, prn, ls, back)
            out["Sn"] = chain[sn]
            cm, _ = _depth(chain, prn, sn, -back + np.array([0.0, 1.0]))
            out["Cm"] = chain[cm]

    # Menton: the chin's lower corner — first point after the pogonion where the outline has
    # turned from "down" by 60° towards the back of the head (the neck then turns down again).
    idx = np.arange(pg, min(len(chain), int(pg + 1.5 * nose)))
    if len(idx) > 8:
        seg = _smooth_open(chain[idx], max(1.0, 0.03 * nose))
        t = np.gradient(seg, axis=0)
        ang = np.degrees(np.arctan2(t[:, 0] * -facing, t[:, 1]))  # 0 = down, 90 = backwards
        turn = np.where(ang >= 60)[0]
        if len(turn):
            out["Me"] = chain[idx[turn[0]]]
    return plausible(out)


# Anatomical distance ranges in nose lengths (N–Prn), for rejecting a wrong outline (head bent
# down, chin on the collar, hair or hand in the outline). Generous: they exclude failures, not
# unusual faces. (a, b, min, max): |a–b| / nose must lie in [min, max].
PLAUSIBLE = [
    ("Prn", "Cm", 0.05, 0.6),
    ("Prn", "Sn", 0.2, 0.9),
    ("Sn", "Ls", 0.15, 0.9),
    ("Ls", "Pg", 0.5, 1.8),
    ("Pg", "Me", 0.1, 0.9),
    ("N", "G", 0.1, 0.9),
]
# Points that depend on each other along the outline, top to bottom from the tip.
_BELOW = ["Cm", "Sn", "Ls", "Pg", "Me"]


def plausible(out):
    """Drops points whose distances are anatomically impossible: the outline was not a face
    there. A lower point is dropped together with everything below it."""
    if "N" not in out or "Prn" not in out:
        return out
    nose = float(np.hypot(*(np.asarray(out["Prn"]) - np.asarray(out["N"]))))
    for a, b, lo, hi in PLAUSIBLE:
        if a in out and b in out:
            r = float(np.hypot(*(np.asarray(out[a]) - np.asarray(out[b])))) / nose
            if not lo <= r <= hi:
                if b in _BELOW:
                    for c in _BELOW[_BELOW.index(b):]:
                        out.pop(c, None)
                else:
                    out.pop(b, None)
    return out


# ---------------------------------------------------------------- oblique edge snap


def snap_dorsum(rgb, lm, radius):
    """Moves the MediaPipe dorsal line (nasion → tip) to the strongest edge along its normals.
    Returns refined positions for the landmark indices of the line."""
    line = [168, 6, 197, 195, 5, 4, 1]
    p = np.asarray(lm, float)[line, :2]
    t = np.gradient(p, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-9
    n = np.stack([t[:, 1], -t[:, 0]], axis=1)
    blur = cv2.GaussianBlur(rgb.astype(np.float32), (0, 0), 1.0)
    off, _ = snap_to_edges(blur, p, n, radius)
    return {idx: (p[i] + off[i] * n[i]).tolist() for i, idx in enumerate(line)}

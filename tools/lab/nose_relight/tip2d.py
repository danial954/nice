"""Tip roundness in profile, edited directly on the 2D outline (lab only).

Moving template vertices could not set the tip's roundness (the warp smooths it and the tip moves
with rotation; Dec 8). Here, after the main edit, the outline around the new tip is replaced by a
fillet: two lines are fitted to the outline (bridge side and underside of the lobule), and the arc
between them becomes the circle of the target radius tangent to both. Every outline point in the
window moves along the ray from the fillet centre onto that shape; the displacement spreads to
the pixels near the outline and fades out, and the image is resampled (inverse warp).

Radius is a share of the ORIGINAL N-Prn (the measure in the tests); target per style `tip_r`.
"""
import cv2
import numpy as np

UPPER = (0.10, 0.24)  # arc length from the tip, share of N-Prn: bridge-side line
LOWER = (0.05, 0.13)  # underside of the lobule
SPREAD = 0.06  # displacement spreads this far from the outline (share of N-Prn)


def _arc(chain, i0):
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(chain, axis=0), axis=1))]
    return s - s[i0]


def _fit(points):
    c = points.mean(0)
    d = np.linalg.svd(points - c, full_matrices=False)[2][0]
    return c, d / np.linalg.norm(d)


def _intersect(p1, d1, p2, d2):
    A = np.array([d1, -d2]).T
    t = np.linalg.solve(A, p2 - p1)
    return p1 + d1 * t[0]


def fillet(chain_t, prn_i, L, radius, n_i):
    """Outline points near the tip and where they go (same order), or None.
    `chain_t` is the outline after the main edit, `prn_i` the tip index on it, `n_i` the nasion's
    (it tells which side of the tip is the bridge)."""
    s = _arc(chain_t, prn_i)
    up = (np.abs(s) >= UPPER[0] * L) & (np.abs(s) <= UPPER[1] * L)
    lo = (np.abs(s) >= LOWER[0] * L) & (np.abs(s) <= LOWER[1] * L)
    side_up = s * s[n_i] > 0  # the bridge side: where the nasion is
    if s[n_i] > 0:  # orient so the bridge side is negative arc length
        s = -s
    up &= side_up
    lo &= ~side_up
    if up.sum() < 4 or lo.sum() < 3:
        return None
    p1, d1 = _fit(chain_t[up])
    p2, d2 = _fit(chain_t[lo])
    if abs(d1 @ d2) > 0.995:
        return None
    X = _intersect(p1, d1, p2, d2)
    # directions from the corner along each side, away from the tip
    u1 = d1 if (chain_t[up].mean(0) - X) @ d1 > 0 else -d1
    u2 = d2 if (chain_t[lo].mean(0) - X) @ d2 > 0 else -d2
    half = 0.5 * np.arccos(np.clip(u1 @ u2, -1, 1))
    if half < np.radians(10):
        return None
    b = (u1 + u2) / np.linalg.norm(u1 + u2)
    C = X + b * radius / np.sin(half)
    T1 = X + u1 * radius / np.tan(half)
    T2 = X + u2 * radius / np.tan(half)
    win = (s >= -UPPER[1] * L) & (s <= LOWER[1] * L)
    idx = np.flatnonzero(win)
    old = chain_t[idx]
    a1 = np.arctan2(*(T1 - C)[::-1])
    a2 = np.arctan2(*(T2 - C)[::-1])
    new = old.copy()
    for k, P in enumerate(old):
        v = P - C
        n = np.linalg.norm(v)
        if n < 1e-6:
            continue
        v /= n
        ang = np.arctan2(v[1], v[0])
        # inside the fillet sector (the short way from T1 to T2)
        span = (a2 - a1 + np.pi) % (2 * np.pi) - np.pi
        rel = (ang - a1 + np.pi) % (2 * np.pi) - np.pi
        if (0 <= rel <= span) if span >= 0 else (span <= rel <= 0):
            new[k] = C + v * radius
        else:  # onto the side line on that side
            on1 = abs(rel) < abs(rel - span)
            q, u = (T1, u1) if on1 else (T2, u2)
            try:
                new[k] = _intersect(C, v, q, u)
            except np.linalg.LinAlgError:
                pass
    # fade the change out towards both window ends (no step where the window ends)
    t = np.clip(np.minimum(s[idx] + UPPER[1] * L, LOWER[1] * L - s[idx]) / (0.05 * L), 0, 1)
    w = t * t * (3 - 2 * t)
    return old, old + (new - old) * w[:, None]


def displacement_field(shape, old, new, L):
    """Dense field E (target coords): E(x) ~ the outline change near x, zero away from it."""
    h, w_ = shape
    acc = np.zeros((h, w_, 3), np.float32)
    e = new - old
    for (x, y), (dx, dy) in zip(old, e):
        xi, yi = int(round(x)), int(round(y))
        if 0 <= xi < w_ and 0 <= yi < h:
            acc[yi, xi] += (dx, dy, 1.0)
    sig = max(1.5, SPREAD * L / 2.5)
    acc = cv2.GaussianBlur(acc, (0, 0), sig)
    E = acc[..., :2] / np.maximum(acc[..., 2:], 1e-6)
    near = cv2.GaussianBlur((acc[..., 2] > 1e-4).astype(np.float32), (0, 0), sig)
    return E * np.clip(near * 2, 0, 1)[..., None]


def apply(img, E):
    """Inverse warp: out(x) = img(x - E(x)) (E is small and smooth)."""
    h, w_ = E.shape[:2]
    ys, xs = np.mgrid[0:h, 0:w_].astype(np.float32)
    return cv2.remap(img.astype(np.float32), xs - E[..., 0], ys - E[..., 1], cv2.INTER_LINEAR,
                     borderMode=cv2.BORDER_REPLICATE)


def measured_radius(chain, prn_i, L, window=0.12):
    """The test's measure: radius of the circle fitted to the outline within `window` N-Prn of the tip."""
    q = chain[np.linalg.norm(chain - chain[prn_i], axis=1) < window * L]
    if len(q) < 5:
        return None
    A = np.c_[2 * q, np.ones(len(q))]
    cx, cy, k = np.linalg.lstsq(A, (q ** 2).sum(1), rcond=None)[0]
    return float(np.sqrt(max(k + cx ** 2 + cy ** 2, 0.0)))


def fillet_for(chain_t, prn_i, L, target, n_i):
    """Fillet whose result has the measured radius `target` (bisection on the fillet radius):
    the fillet radius itself is not the measure (the fit window also covers the side lines)."""
    def result(r):
        f = fillet(chain_t, prn_i, L, r, n_i)
        if f is None:
            return None, None
        old, new = f
        ch = chain_t.copy()
        idx = [int(np.argmin(np.linalg.norm(chain_t - o, axis=1))) for o in old]
        ch[idx] = new
        i2 = int(np.argmin(np.linalg.norm(ch - chain_t[prn_i], axis=1)))
        return f, measured_radius(ch, i2, L)

    lo, hi = 0.02 * L, 0.6 * L
    f_lo, m_lo = result(lo)
    f_hi, m_hi = result(hi)
    if m_lo is None or m_hi is None:
        return None, None
    if target <= m_lo:
        return f_lo, m_lo
    if target >= m_hi:
        return f_hi, m_hi
    f, m = f_lo, m_lo
    for _ in range(25):
        mid = (lo + hi) / 2
        f, m = result(mid)
        if m is None:
            return None, None
        lo, hi = (mid, hi) if m < target else (lo, mid)
    return f, m

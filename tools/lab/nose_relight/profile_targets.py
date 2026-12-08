"""Profile targets: tip rotation, tip projection and hump removal solved per photo (lab only).

Like the alar width in the front view (nose_styles.resolve), every profile style names a target
instead of a fixed amount, and the amount is solved on the person's own profile:

  nla      nasolabial angle Cm-Sn-Ls, degrees (norm: men 90-105, women 95-110).
  simons   tip projection Sn-Prn : Sn-Ls (Simons; norm about 1.0). Solved with the projection
           parameter (negative = the tip moves back towards the face).
  show     visible nostril height in profile (columellar show), share of N-Prn: a correctness range
           [SHOW_RANGE], the same for every style; inside it nothing changes. Solved with rim.
  line     dorsal line: height of the hump point K above the N-Prn line, share of N-Prn
           (0 = straight, negative = slightly concave).

The measured values come from the photo outline (accuracy/silhouette.profile_points); the change
each parameter makes comes from the template's canonical landmarks (and the template vertex at K)
deformed and mapped to the photo with the same fit as the edit, so measurement and edit agree.
Every target is two-sided (owner, Dec 8): a style is a target nose with aesthetic proportions and
each photo is moved towards it in whatever direction that takes (a tip can go forward, as in tip
augmentation, or back). The ranges below are technical limits of the template, not aesthetic
choices; solve() reports which were hit. Values are proposals for the consulting surgeon.
"""
import numpy as np

import nose_styles as NS

ROT_RANGE = (-10.0, 25.0)  # degrees (negative = tip down)
PROJ_RANGE = (-0.006, 0.004)  # metres (negative = tip back, positive = forward)
HUMP_RANGE = (-0.003, 0.008)  # metres (negative = the dorsum is raised)
RIM_RANGE = (-0.003, 0.003)  # metres (positive = alar rim down, less nostril shows)
# columellar show 2-4 mm on a nose of ~45 mm (N-Prn), as a share of N-Prn
SHOW_RANGE = (0.05, 0.09)
RIM_POINT, COLUMELLA_POINT = 305, 94  # template landmarks: alar rim (camera side), columella
NASION, PRONASALE, SUBNASALE = 168, 1, 2


def _angle(a, b, c):
    u, v = a - b, c - b
    return float(np.degrees(np.arccos(np.clip(u @ v / np.linalg.norm(u) / np.linalg.norm(v), -1, 1))))


def hump_point(chain, pts, facing):
    """K = the outline point farthest in front of the N-Prn line, searched only on the middle of
    the bridge (25-75 % of N-Prn): on a nose without a hump the outline's own K landed next to the
    tip (found on a second nose, Dec 8)."""
    N, Prn = pts["N"], pts["Prn"]
    d = Prn - N
    L = float(np.linalg.norm(d))
    along = (chain - N) @ (d / L) / L
    sel = (along > 0.25) & (along < 0.75)
    sel &= np.linalg.norm(chain - N, axis=1) < 1.2 * L  # the nose, not the chin
    if not sel.any():
        return pts["K"]
    h = np.array([_height(q, N, Prn, facing) for q in chain[sel]])
    return chain[sel][int(np.argmax(h))]


def nostril(img, pts, inside, facing):
    """The nostril seen in profile: dark area inside the face (never touching the outline: the
    shadow under the tip does) between the tip and a little behind the subnasale; threshold
    adapted to the darkest part (soft light gives shallow shadows). Returns (mask, visible height
    perpendicular to the columella line as a share of N-Prn) or (None, None)."""
    import cv2

    N, Prn, Sn, Cm = pts["N"], pts["Prn"], pts["Sn"], pts["Cm"]
    L = float(np.linalg.norm(Prn - N))
    H, W = img.shape[:2]
    lum = ((img.astype(np.float32) / 255) ** 2.2).mean(2)
    rel = cv2.GaussianBlur(lum / np.maximum(cv2.GaussianBlur(lum, (0, 0), L * 0.12), 1e-4), (0, 0), 1.0)
    core = cv2.erode((inside > 0).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=max(2, int(0.03 * L)))
    xs = [Prn[0], Sn[0] - facing * 0.45 * L]
    x0, x1 = int(max(min(xs), 0)), int(max(xs))
    y0, y1 = int(max(Prn[1] - 0.05 * L, 0)), int(Sn[1] + 0.05 * L)
    roi = np.zeros((H, W), np.uint8)
    roi[y0:y1, x0:x1] = 1
    roi &= core
    if roi.sum() < 10:
        return None, None
    r = rel[roi > 0]
    lo = np.percentile(r, 0.5)
    thr = min(0.55, lo + 0.4 * (np.median(r) - lo))
    n, lab, st, _ = cv2.connectedComponentsWithStats(((rel < thr) & (roi > 0)).astype(np.uint8))
    best, score = 0, 0.0
    for k in range(1, n):
        a = st[k, cv2.CC_STAT_AREA]
        if a < (0.02 * L) ** 2:
            continue
        sc = a * min(st[k, cv2.CC_STAT_WIDTH] / max(st[k, cv2.CC_STAT_HEIGHT], 1), 4)  # large, elongated
        if sc > score:
            best, score = k, sc
    if not best:
        return None, None
    m = lab == best
    ys, xs_ = np.where(m)
    cd = (Cm - Sn) / np.linalg.norm(Cm - Sn)
    nr = np.array([-cd[1], cd[0]])
    across = (np.stack([xs_, ys], 1) - Sn) @ nr
    return m, float((np.percentile(across, 95) - np.percentile(across, 5)) / L)


def measure(pts, facing):
    """The photo's own values: nasolabial angle, Simons ratio, hump height (share of N-Prn)."""
    N, Prn, Sn, Cm, Ls, K = (pts[k] for k in ("N", "Prn", "Sn", "Cm", "Ls", "K"))
    return dict(nla=_angle(Cm, Sn, Ls), simons=float(np.linalg.norm(Prn - Sn) / np.linalg.norm(Ls - Sn)),
                line=_height(K, N, Prn, facing) / float(np.linalg.norm(Prn - N)))


def _height(K, N, Prn, facing):
    """Signed distance of K from the line N-Prn, positive in front of it (a hump)."""
    d = Prn - N
    n = np.array([d[1], -d[0]]) / np.linalg.norm(d)
    if n[0] * facing < 0:
        n = -n
    return float((K - N) @ n)


def _bisect(f, lo, hi, want, increasing, n=40):
    """x in [lo, hi] with f(x) = want for a monotone f; clamped to the ends."""
    flo, fhi = f(lo), f(hi)
    if increasing:
        if want <= flo:
            return lo
        if want >= fhi:
            return hi
    else:
        if want >= flo:
            return lo
        if want <= fhi:
            return hi
    for _ in range(n):
        mid = (lo + hi) / 2
        above = f(mid) > want
        lo, hi = (lo, mid) if above == increasing else (mid, hi)
    return (lo + hi) / 2


def solve(style, pts, facing, to_photo, V, C, chain=None, img=None, inside=None):
    """style with rot / proj / hump solved for the targets nla / simons / line (when present)."""
    st = dict(style)
    if chain is not None:
        pts = dict(pts, K=hump_point(chain, pts, facing))
    if not all(k in st for k in ("nla", "simons", "line")):
        return st, None
    m = measure(pts, facing)
    Ls, Sn_ph = pts["Ls"], pts["Sn"]
    sn_ls = float(np.linalg.norm(Ls - Sn_ph))
    L = float(np.linalg.norm(pts["Prn"] - pts["N"]))
    # template vertex at the photo's hump point: nearest midline vertex in front of the cheeks
    P0 = to_photo(V)[:, :2]
    mid = np.abs(V[:, 0]) < 0.0015
    k_idx = np.flatnonzero(mid)[np.argmin(np.linalg.norm(P0[mid] - pts["K"], axis=1))]
    probe = np.vstack([C[[NASION, PRONASALE, SUBNASALE]], V[k_idx], C[[RIM_POINT, COLUMELLA_POINT]]])
    q0 = to_photo(probe)[:, :2]

    def moved(s):
        return to_photo(NS.deform(probe, C, s))[:, :2]

    def nla(s):
        q = moved(s)
        a0 = np.arctan2(*(q0[1] - q0[2])[::-1])
        a1 = np.arctan2(*(q[1] - q[2])[::-1])
        return (a1 - a0 + np.pi) % (2 * np.pi) - np.pi

    sign = np.sign(nla(dict(st, rot=10.0, proj=0.0, hump=0.0))) or 1.0

    def nla_of(rot):  # rotation only: moving the tip back must not count as rotation
        return m["nla"] + sign * np.degrees(nla(dict(st, rot=rot, proj=0.0, hump=0.0)))

    def simons_of(proj):
        q = moved(dict(st, proj=proj))
        return m["simons"] + (np.linalg.norm(q[1] - q[2]) - np.linalg.norm(q0[1] - q0[2])) / sn_ls

    def line_of(hump):
        q = moved(dict(st, hump=hump))
        h1 = _height(q[3], q[0], q[1], facing)
        h0 = _height(q0[3], q0[0], q0[1], facing)
        return m["line"] + (h1 - h0) / L

    show0 = nostril(img, pts, inside, facing)[1] if img is not None else None
    if show0 is not None:
        m["show"] = show0
        cd = (pts["Cm"] - pts["Sn"]) / np.linalg.norm(pts["Cm"] - pts["Sn"])
        nr = np.array([-cd[1], cd[0]])

        def show_of(rim):
            q = moved(dict(st, rim=rim))
            return show0 + (abs((q[4] - q[5]) @ nr) - abs((q0[4] - q0[5]) @ nr)) / L

    for _ in range(3):  # the three interact a little (rotation shortens Sn-Prn, ...)
        st["rot"] = _bisect(nla_of, *ROT_RANGE, st["nla"], True)
        st["proj"] = _bisect(simons_of, *PROJ_RANGE, st["simons"], True)
        st["hump"] = _bisect(line_of, *HUMP_RANGE, st["line"], False)
        if show0 is not None:  # a range, checked on the final shape: inside it the rim stays
            free = show_of(0.0)
            want = min(max(free, SHOW_RANGE[0]), SHOW_RANGE[1])
            st["rim"] = 0.0 if want == free else _bisect(show_of, *RIM_RANGE, want, False)
    got = dict(nla=nla_of(st["rot"]), simons=simons_of(st["proj"]), line=line_of(st["hump"]))
    if show0 is not None:
        got["show"] = show_of(st["rim"])
    limited = [k for k, r in (("rot", ROT_RANGE), ("proj", PROJ_RANGE), ("hump", HUMP_RANGE), ("rim", RIM_RANGE))
               if min(abs(st[k] - r[0]), abs(st[k] - r[1])) < 1e-6 * max(1.0, abs(r[1]))]
    return st, dict(measured=m, reached=got, limited=limited)

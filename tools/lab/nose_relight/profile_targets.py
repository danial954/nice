"""Profile targets: tip rotation, tip projection and hump removal solved per photo (lab only).

Like the alar width in the front view (nose_styles.resolve), every profile style names a target
instead of a fixed amount, and the amount is solved on the person's own profile:

  nla      nasolabial angle Cm-Sn-Ls, degrees (norm: men 90-105, women 95-110).
  simons   tip projection Sn-Prn : Sn-Ls (Simons; norm about 1.0). Solved with the projection
           parameter (negative = the tip moves back towards the face).
  show     visible nostril height in profile (columellar show), share of N-Prn: a correctness range
           [SHOW_RANGE], the same for every style; inside it nothing changes. Solved with rim.
  tip_r    tip roundness in profile: radius of the circle through the outline within 12 % of N-Prn
           around Prn, share of the original N-Prn (smaller = more defined). No literature norm
           (the related norms are the double break and the columella-lobular angle): proposal.
           Solved with defn on the outline predicted from the template's midline displacement.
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
PROJ_RANGE = (-0.008, 0.004)  # metres (negative = tip back, positive = forward); ~10 small side-view flips at -8 mm
PROJ_FREE = (-0.02, 0.012)  # unconstrained solve, for grading the styles (see grade)
HUMP_RANGE = (-0.003, 0.008)  # metres (negative = the dorsum is raised)
DEFN_RANGE = (-0.5, 3.0)  # tip definition (negative = rounder)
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


def circle_radius(q):
    A = np.c_[2 * q, np.ones(len(q))]
    cx, cy, k = np.linalg.lstsq(A, (q ** 2).sum(1), rcond=None)[0]
    return float(np.sqrt(max(k + cx ** 2 + cy ** 2, 0.0)))


def subnasale_point(chain, pts, facing):
    """Sn: the outline's own, unless it lies more than 35 % of N-Prn from Cm (an open mouth); then the
    sharpest concave corner of the outline within 30 % of N-Prn after Cm (where the
    columella turns into the upper lip). The outline's own Sn is the deepest point before the lip,
    which lands inside an open mouth (a smiling profile, Dec 8)."""
    N, Prn, Cm = pts["N"], pts["Prn"], pts["Cm"]
    L = float(np.linalg.norm(Prn - N))
    if np.linalg.norm(pts["Sn"] - Cm) <= 0.35 * L:  # the outline's own Sn is plausible: keep it
        return pts["Sn"]
    ic = int(np.argmin(np.linalg.norm(chain - Cm, axis=1)))
    ip = int(np.argmin(np.linalg.norm(chain - Prn, axis=1)))
    step = 1 if ic > ip else -1  # walk away from the tip
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(chain, axis=0), axis=1))]
    h = 0.04 * L
    best, score = None, 0.0
    i = ic
    while 0 < i < len(chain) - 1 and abs(s[i] - s[ic]) < 0.3 * L:
        a_ = int(np.argmin(np.abs(s - (s[i] - step * h))))
        b_ = int(np.argmin(np.abs(s - (s[i] + step * h))))
        u, v = chain[i] - chain[a_], chain[b_] - chain[i]
        if np.linalg.norm(u) > 0 and np.linalg.norm(v) > 0:
            turn = np.arctan2(u[0] * v[1] - u[1] * v[0], u @ v)
            # concave corner: the outline turns towards the face; sign depends on the walk direction
            sc = -turn * step * facing
            if sc > score:
                best, score = chain[i], sc
        i += step
    return best if best is not None else pts["Sn"]


def lip_point(chain, pts, facing):
    """Ls = the upper lip: the most forward outline point 8-38 % of N-Prn below Sn. The outline's own Ls is
    the most forward point within half a nose length, which lands on the lower lip when it sticks
    out as far (found on a third profile, Dec 8)."""
    N, Prn, Sn = pts["N"], pts["Prn"], pts["Sn"]
    L = float(np.linalg.norm(Prn - N))
    i0 = int(np.argmin(np.linalg.norm(chain - Sn, axis=1)))
    seg = chain[i0:]
    if len(seg) < 5:
        return pts["Ls"]
    down = seg[:, 1] - Sn[1]
    seg = seg[(down >= 0) & (down < 0.6 * L)]
    if len(seg) < 5:
        return pts["Ls"]
    # the upper lip lies 8-38 % of a nose length below Sn (upper lip ~30-40 % of N-Prn, the lower
    # lip further down); its most forward point there (local bumps of the philtrum are smaller)
    win = seg[(seg[:, 1] - Sn[1] > 0.08 * L) & (seg[:, 1] - Sn[1] < 0.38 * L)]
    if len(win) == 0:
        return pts["Ls"]
    return win[int(np.argmax(win[:, 0] * facing))]


def _seg_dir(chain, a, b, trim=0.15):
    """Direction (unit) of a line fitted to the outline between the points nearest a and b, from
    the a end towards b, leaving out `trim` at both ends (the corners)."""
    ia = int(np.argmin(np.linalg.norm(chain - a, axis=1)))
    ib = int(np.argmin(np.linalg.norm(chain - b, axis=1)))
    lo, hi = sorted((ia, ib))
    seg = chain[lo:hi + 1]
    if len(seg) >= 6:
        k = int(len(seg) * trim)
        seg = seg[k:len(seg) - k]
    if len(seg) < 2:
        d = b - a
    else:
        c = seg - seg.mean(0)
        d = np.linalg.svd(c, full_matrices=False)[2][0]
        if d @ (b - a) < 0:
            d = -d
    return d / np.linalg.norm(d)


def nla_lines(chain, pts):
    """Nasolabial angle between the columella (line fitted Sn->Cm) and the upper lip (chord Sn->Ls):
    single points made it unreliable (a short lip, Cm on a round lobule; Dec 8)."""
    u = _seg_dir(chain, pts["Sn"], pts["Cm"])
    # lip: the chord Sn->Ls (a fit followed the notch right under Sn on a fourth profile)
    v = (pts["Ls"] - pts["Sn"]) / np.linalg.norm(pts["Ls"] - pts["Sn"])
    return float(np.degrees(np.arccos(np.clip(u @ v, -1, 1))))


NLA_PLAUSIBLE = (70.0, 140.0)  # outside: the measurement is not trusted, the tip is not rotated


AC_POINT = 358  # template landmark on the alar crease (camera side in the side view)
# projection: Goode (Ac-based, lip-independent) is the target; Simons only checks the direction
# when it is plausible (a short upper lip inflated it to 3.3 on a third profile)
SIMONS_PLAUSIBLE = (0.6, 2.2)
# clinical cap on moving the tip back / forward, real millimetres (consulting surgeon to confirm),
# converted with an average N-Prn of 47 mm
PROJ_REAL_MM = (4.0, 3.0)
N_PRN_MM = 47.0


def alar_crease(img, pts, facing, to_photo, C):
    """Ac, the deepest point of the alar-facial groove in profile: the template's alar-crease
    landmark (placed by the outline fit) as the first guess, then the darkest valley of the photo
    near it (the crease is a shadow line behind the ala). Returns (point, refined?)."""
    import cv2

    L = float(np.linalg.norm(pts["Prn"] - pts["N"]))
    g = to_photo(C[[AC_POINT]])[0, :2]
    if img is None:
        return g, False
    lum = ((img.astype(np.float32) / 255) ** 2.2).mean(2)
    rel = lum / np.maximum(cv2.GaussianBlur(lum, (0, 0), 0.08 * L), 1e-4)
    rel = cv2.GaussianBlur(rel, (0, 0), max(1.0, 0.008 * L))
    H, W = lum.shape
    x0, x1 = int(max(g[0] - 0.10 * L, 0)), int(min(g[0] + 0.10 * L, W - 1))
    y0, y1 = int(max(g[1] - 0.06 * L, 0)), int(min(g[1] + 0.06 * L, H - 1))
    if x1 - x0 < 3 or y1 - y0 < 3:
        return g, False
    win = rel[y0:y1, x0:x1]
    # a valley must be clearly darker than its surroundings
    if win.min() > 0.9:
        return g, False
    yy, xx = np.unravel_index(int(np.argmin(win)), win.shape)
    return np.array([x0 + xx, y0 + yy], float), True


def goode(pts, Ac, facing):
    """Goode ratio: projection of the tip from the line N-Ac (perpendicular distance) / N-Prn.
    Norm 0.55-0.60."""
    N, Prn = pts["N"], pts["Prn"]
    d = Ac - N
    n = np.array([d[1], -d[0]]) / np.linalg.norm(d)
    return float(abs((Prn - N) @ n) / np.linalg.norm(Prn - N))


def measure(pts, facing, chain=None):
    """The photo's own values: nasolabial angle, Simons ratio, hump height (share of N-Prn)."""
    N, Prn, Sn, Cm, Ls, K = (pts[k] for k in ("N", "Prn", "Sn", "Cm", "Ls", "K"))
    nla = nla_lines(chain, pts) if chain is not None else _angle(Cm, Sn, Ls)
    return dict(nla=nla, simons=float(np.linalg.norm(Prn - Sn) / np.linalg.norm(Ls - Sn)),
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


def solve(style, pts, facing, to_photo, V, C, chain=None, img=None, inside=None, proj=None, proj_range=None):
    """style with rot / proj / hump solved for the targets nla / simons / line (when present)."""
    st = dict(style)
    if chain is not None:
        pts = dict(pts, K=hump_point(chain, pts, facing), Ls=lip_point(chain, pts, facing))
    if not all(k in st for k in ("nla", "simons", "line")):
        return st, None
    m = measure(pts, facing, chain)
    Ls, Sn_ph = pts["Ls"], pts["Sn"]
    sn_ls = float(np.linalg.norm(Ls - Sn_ph))
    L = float(np.linalg.norm(pts["Prn"] - pts["N"]))
    # template vertex at the photo's hump point: nearest midline vertex in front of the cheeks
    P0 = to_photo(V)[:, :2]
    mid = np.abs(V[:, 0]) < 0.0015
    k_idx = np.flatnonzero(mid)[np.argmin(np.linalg.norm(P0[mid] - pts["K"], axis=1))]
    probe = np.vstack([C[[NASION, PRONASALE, SUBNASALE]], V[k_idx], C[[RIM_POINT, COLUMELLA_POINT, AC_POINT]]])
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

    d0 = (q0[1] - q0[2]) / np.linalg.norm(q0[1] - q0[2])
    Ac, _ = alar_crease(img, pts, facing, to_photo, C)
    m["goode"] = goode(pts, Ac, facing)
    sim_ok = SIMONS_PLAUSIBLE[0] <= m["simons"] <= SIMONS_PLAUSIBLE[1]

    def proj_perp(q, ac):
        d = ac - q[0]
        n = np.array([d[1], -d[0]]) / np.linalg.norm(d)
        if n[0] * facing < 0:
            n = -n
        return float((q[1] - q[0]) @ n)

    def goode_of(proj):  # the photo's Goode + the template tip's change across the N-Ac line
        q = moved(dict(st, proj=proj))
        return m["goode"] + (proj_perp(q, Ac + q[6] - q0[6]) - proj_perp(q0, Ac)) / L

    def simons_of(proj):  # signed change along the original Sn->Prn direction: monotone in proj
        q = moved(dict(st, proj=proj))
        return m["simons"] + ((q[1] - q[2]) @ d0 - np.linalg.norm(q0[1] - q0[2])) / sn_ls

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

    tip_on = False  # tip radius is set on the 2D outline (tip2d.py); solving defn for it failed (Dec 8)
    if tip_on:
        near = chain[np.linalg.norm(chain - pts["Prn"], axis=1) < 0.12 * L]
        m["tip_r"] = circle_radius(near) / L
        # prediction: along rays from the tip circle's centre, the photo outline moves by as much
        # as the template's own outline (its farthest vertex in that direction) moves
        A = np.c_[2 * near, np.ones(len(near))]
        cen = np.linalg.lstsq(A, (near ** 2).sum(1), rcond=None)[0][:2]
        ang = np.arctan2(*(near - cen).T[::-1])
        lo_a, hi_a = ang.min() - 0.15, ang.max() + 0.15
        cand = np.flatnonzero(np.linalg.norm(P0 - pts["Prn"], axis=1) < 0.35 * L)
        Vc = V[cand]
        nb = 48
        edges = np.linspace(lo_a, hi_a, nb + 1)

        def tpl_radius(Pc):
            d = Pc - cen
            a_ = np.arctan2(d[:, 1], d[:, 0])
            r_ = np.linalg.norm(d, axis=1)
            idx = np.clip(np.digitize(a_, edges) - 1, -1, nb)
            out = np.full(nb, np.nan)
            for k in range(nb):
                sel = idx == k
                if sel.any():
                    out[k] = r_[sel].max()
            return out

        r_old = tpl_radius(P0[cand])
        bin_of = np.clip(np.digitize(ang, edges) - 1, 0, nb - 1)
        dirs = (near - cen) / np.linalg.norm(near - cen, axis=1, keepdims=True)

        def tip_of(defn):
            r_new = tpl_radius(to_photo(NS.deform(Vc, C, dict(st, defn=defn)))[:, :2])
            dr = np.nan_to_num(r_new - r_old)[bin_of]
            return circle_radius(near + dirs * dr[:, None]) / L
    for _ in range(3):  # the three interact a little (rotation shortens Sn-Prn, ...)
        nla_ok = NLA_PLAUSIBLE[0] <= m["nla"] <= NLA_PLAUSIBLE[1]
        # a style may give a range (owner, Dec 8: natural 95-110): inside it the tip is not rotated
        want_nla = min(max(m["nla"], st["nla_range"][0]), st["nla_range"][1]) if "nla_range" in st else st["nla"]
        st["rot"] = _bisect(nla_of, *ROT_RANGE, want_nla, True) if nla_ok else 0.0
        if proj is not None:
            st["proj"] = proj
        else:
            pr = proj_range or PROJ_RANGE
            if "goode" in st:
                st["proj"] = _bisect(goode_of, *pr, st["goode"], True)
                # Simons, when plausible, must agree on the direction
                if sim_ok and (st["proj"] < 0) != (m["simons"] > 1.0):
                    st["proj"] = 0.0
            else:
                st["proj"] = _bisect(simons_of, *pr, st["simons"], True)
        st["hump"] = _bisect(line_of, *HUMP_RANGE, st["line"], False)
        if tip_on:
            st["defn"] = _bisect(tip_of, *DEFN_RANGE, st["tip_r"], False)
        if show0 is not None:  # a range, checked on the final shape: inside it the rim stays
            free = show_of(0.0)
            want = min(max(free, SHOW_RANGE[0]), SHOW_RANGE[1])
            st["rim"] = 0.0 if want == free else _bisect(show_of, *RIM_RANGE, want, False)
    got = dict(nla=nla_of(st["rot"]), simons=simons_of(st["proj"]), goode=goode_of(st["proj"]), line=line_of(st["hump"]))
    if show0 is not None:
        got["show"] = show_of(st["rim"])
    if tip_on:
        got["tip_r"] = tip_of(st["defn"])
    limited = [k for k, r in (("rot", ROT_RANGE), ("proj", PROJ_RANGE), ("hump", HUMP_RANGE), ("rim", RIM_RANGE), ("defn", DEFN_RANGE))
               if min(abs(st[k] - r[0]), abs(st[k] - r[1])) < 1e-6 * max(1.0, abs(r[1]))]
    if not NLA_PLAUSIBLE[0] <= m["nla"] <= NLA_PLAUSIBLE[1]:
        limited.append("nla not trusted")
    return st, dict(measured=m, reached=got, limited=limited)


def grade(styles, pts, facing, to_photo, V, C, chain=None, img=None, inside=None):
    """Solve every style; if a projection target lies beyond the template limit, scale every
    style's projection change by the same factor, so the styles stay distinct and in order
    (owner, Dec 8: three different target noses, not three copies of the limit)."""
    free = {k: solve(st, pts, facing, to_photo, V, C, chain, img, inside, proj_range=PROJ_FREE)[0]["proj"]
            for k, st in styles.items()}
    # clinical cap in template metres: real mm x (template N-Prn / average real N-Prn)
    n_prn_m = float(np.linalg.norm(C[PRONASALE] - C[NASION]))
    cap = (-PROJ_REAL_MM[0] / N_PRN_MM * n_prn_m, PROJ_REAL_MM[1] / N_PRN_MM * n_prn_m)
    lo_cap, hi_cap = max(cap[0], PROJ_RANGE[0]), min(cap[1], PROJ_RANGE[1])
    worst = min(free.values()) if min(free.values()) < 0 else 0.0
    best = max(free.values()) if max(free.values()) > 0 else 0.0
    f = min(1.0, lo_cap / worst if worst else 1.0, hi_cap / best if best else 1.0)
    out = {}
    for k, st in styles.items():
        s2, info = solve(st, pts, facing, to_photo, V, C, chain, img, inside, proj=free[k] * f)
        if info:
            info["proj_wanted"], info["proj_scale"] = free[k], f
        out[k] = (s2, info)
    return out

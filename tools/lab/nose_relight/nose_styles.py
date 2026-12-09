"""Nose styles as 3D deformations of the template, in template space (metres, image-like axes:
x = right (subject's left), y = down, z = towards the camera; template_asset.py). Pure numpy: the
lab reference for the app's port (TemplateStyles.kt); Blender previews use deform_blender().

A style is a dict of amounts. Values are calibrated on published outcome data (Dec 7, 2026) and
still need the consulting surgeon's limits (procedure JSON) — not final:
  - tip rotation: nasolabial angle 91.4 deg pre-op -> 97.2 deg at 3 months (PMC8076873, n=25);
    105.3 deg right after surgery -> 98.1 deg at 12 months (PMC13303891, n=84); NLA stays above
    pre-op at 12 months (PMC13665720, n=78). Lasting change ~ +6..7 deg ("natural"); the
    immediate post-op value (+14..17 deg) is the upper bound ("fancy").
  - tip projection: Goode ratio 0.608 -> 0.586 at 12 months (PMC13303891): within the ideal
    0.55-0.60, so projection changes stay small.
  - Iranian candidates (PMC13661824, n=60): radix position, tip projection, nasofrontal angle and
    dorsal hump are outside the conventional norms in 90-95 %, alar base width in 78 %.
  - narrowing: alar base ~ intercanthal width; osteotomies narrow the bony dorsum by a few mm.
Reference photos (not in git): Nice-samples/reference-postop (sources.tsv per folder).
"""
import numpy as np

# canonical landmark indices
NASION, PRONASALE, SUBNASALE = 168, 1, 2
ALAR = (129, 358)

STYLES = {
    #            dorsum/base/tip narrowing (fraction of half alar width), hump (m, dorsum back),
    #            rot (deg, tip up), proj (m, tip forward), domes (m, tip-defining points),
    #            thick (alar lobule thinning, share), colu (columella narrowing, share),
    #            alar_ic (target alar width / inner-canthal distance; sets base per photo, see resolve),
    #            defn (tip definition in profile, style choice), rim (alar rim down, m; solved from
    #            the visible nostril, a correctness target shared by all styles),
    #            nla / simons / line (profile targets, two-sided; male values — women about +5° nla;
    #            every style is its own target nose (owner, Dec 8): simons 1.15 / 1.08 / 1.00;
    #            set rot / proj / hump per photo,
    #            profile_targets.py; rot / proj / hump below are the fallback without a profile)
    # Owner (Dec 8, 2026): front changes must not be conservative and semi / fancy must differ
    # clearly; fancy = the former lab "bold". Values are proposals for the consulting surgeon.
    "natural": dict(dorsum=0.10, base=0.06, alar_ic=1.06, tip=0.12, thick=0.08, colu=0.08,
                    hump=0.0010, rot=6.0, proj=0.0004, domes=0.0003,
                    nla=102.0, nla_range=(95.0, 110.0), simons=1.15, goode=0.60, line=0.0, defn=0.3, tip_r=0.20),
    "semi": dict(dorsum=0.20, base=0.10, alar_ic=0.98, tip=0.18, thick=0.18, colu=0.16,
                 hump=0.0025, rot=12.0, proj=0.0006, domes=0.0006,
                 nla=106.0, simons=1.08, goode=0.58, line=-0.008, defn=0.6, tip_r=0.16),
    "fancy": dict(dorsum=0.30, base=0.17, alar_ic=0.90, tip=0.24, thick=0.22, colu=0.25,
                  hump=0.0050, rot=22.0, proj=0.0005, domes=0.0010,
                  nla=110.0, simons=1.00, goode=0.56, line=-0.02, defn=1.0, tip_r=0.12),
}


DEP_T_WIDTH, DEP_FADE = 0.3, (0.9, 1.02)  # deprojection: lobule width in t, fade to the subnasale
DEFN_SLOPE = 0.25  # backward pull per unit height distance from the tip at defn = 1
# alar lobule thinning: inward ramp across the lobule (u0 -> u1), back to zero at u2 (cheek)
THICK_U = (0.5, 1.0, 1.5)
BASE_RANGE = (-0.15, 0.35)  # negative = the alar base is widened (two-sided target)


def alar_ic_ratio(lm):
    """Alar width (landmarks 129 / 358, the outer edge of the alae) / inner-canthal distance
    (133 / 362), from a front photo's MediaPipe landmarks."""
    import numpy as _np

    return float(_np.linalg.norm(lm[129, :2] - lm[358, :2]) / _np.linalg.norm(lm[133, :2] - lm[362, :2]))


def resolve(style, ratio=None, canon=None):
    """Per-photo base narrowing: the share that brings the alar width (canonical landmarks 129 /
    358 after the whole deformation, so the tip squeeze and lobule thinning count too) to
    alar_ic x the inner-canthal distance, in either direction; within BASE_RANGE. Without a measured ratio or
    the template landmarks: the style's base."""
    st = dict(style)
    st.setdefault("thick", 0.0)
    st.setdefault("colu", 0.0)
    if not ratio or "alar_ic" not in st or canon is None:
        return st
    want = st["alar_ic"] / ratio
    pts = canon[list(ALAR)]
    w0 = abs(pts[1, 0] - pts[0, 0])

    def kept(base):
        q = deform(pts, canon, dict(st, base=base))
        return abs(q[1, 0] - q[0, 0]) / w0

    lo, hi = BASE_RANGE
    if kept(lo) <= want:
        st["base"] = lo
        return st
    if kept(hi) >= want:
        st["base"] = hi
        return st
    for _ in range(40):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if kept(mid) > want else (lo, mid)
    st["base"] = (lo + hi) / 2
    return st


def styles_from_procedure(path):
    """The app's presets (rhinoplasty.json) as style dicts (natural / semi / fancy)."""
    import json

    with open(path, encoding="utf-8") as f:
        cfg = json.load(f)
    per = cfg["tuning"]["template_domes_mm_per_percent"]
    out = {}
    for name, level in (("natural", "NATURAL"), ("semi", "MODERATE"), ("fancy", "PRONOUNCED")):
        v = cfg["presets"][level]
        out[name] = dict(dorsum=v["dorsal_width_reduction"] / 100, base=v["alar_width_reduction"] / 100,
                         tip=v["tip_refinement"] / 100, hump=v["dorsal_hump_reduction"] / 1000,
                         rot=v["tip_rotation"], proj=v["tip_projection"] / 1000,
                         domes=v["tip_refinement"] * per / 1000)
    return out


def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def band(x, a, b, soft):
    return ss(a - soft, a, x) * (1 - ss(b, b + soft, x))


def prof(v):
    """Magnitude profile across the nose: 0 on the midline, 1 at the edge (v = 1), 0 again from
    v = 2. C1-smooth (no slope jump at v = 1: a kink there becomes a crease on the nose)."""
    v = np.abs(v)
    rise = np.sin(0.5 * np.pi * np.minimum(v, 1.0))
    fall = 0.5 * (1 + np.cos(np.pi * np.clip(v - 1.0, 0.0, 1.0)))
    return np.where(v <= 1, rise, fall)


def squeeze(u, ref, a, cut0, cut1, ridge=0.0):
    """Inward move in half alar widths for share 1: u r(u), r = exp((ref^2 - u^2) / a^2), cut off.
    ridge > 0 leaves the top band (|u| < ~ridge) nearly in place: r *= (1 - e^-(u/ridge)^2) /
    (1 - e^-(ref/ridge)^2), so the dorsum keeps its rounded top and the side walls move in
    (a squeeze of the top itself sharpened it into a knife edge; owner, Dec 8)."""
    r = np.exp((ref ** 2 - u ** 2) / a ** 2)
    if ridge > 0:
        r = r * (1 - np.exp(-(u / ridge) ** 2)) / (1 - np.exp(-(ref / ridge) ** 2))
    return u * r * (1 - ss(cut0, cut1, u))


def deform(verts, canon, style):
    """Target positions for template vertices `verts` (N,3); `canon` = the template's 468 landmarks."""
    p = style
    yN, yS = canon[NASION, 1], canon[SUBNASALE, 1]
    hw = abs(canon[ALAR[1], 0] - canon[ALAR[0], 0]) / 2
    x, y, z = verts[:, 0], verts[:, 1], verts[:, 2]
    t = (y - yN) / (yS - yN)  # 0 at the nasion, 1 at the subnasale
    u = np.abs(x) / hw
    sgn = np.sign(x)
    # only the nose surface (in front of the cheek plane), not the eyes or the lip
    front = 1 - ss(-0.002, 0.012, canon[ALAR[0], 2] - z)
    out = verts.copy()

    # 1. narrowing (dorsum, alar base, tip lobule)
    mag = p["base"] * band(t, 0.72, 1.0, 0.2) * prof(u)
    # dorsum and tip lobule: smooth squeezes towards the midline, x -> x (1 - r(u) g(t)) with
    # r(u) = k exp((ref^2 - u^2) / a^2): exactly k at u = ref, monotone in x while r(0) < 1 (no fold).
    # The former band profiles (peak at u = dw, zero at u = 2 dw) folded the side walls into a
    # horizontal crease, seen in profile (owner, Dec 8). Cut to exactly zero beyond the nose,
    # where the Gaussian tail would move eyes and cheeks. Same constants as rhinoplasty.json.
    # Where the dorsum and tip bands overlap (supratip) the two are blended, not added: adding
    # them made a narrow waist above the tip.
    wd, wt = band(t, 0.15, 0.65, 0.2), band(t, 0.72, 0.98, 0.25)
    mag += (p["dorsum"] * wd * squeeze(u, 0.5, 0.8, 1.3, 2.0, ridge=0.25)
            + p["tip"] * wt * squeeze(u, 0.5, 1.1, 1.5, 2.1, ridge=0.25)) / (1 + wd * wt)
    # alar lobule thinning: the lobule's outer part moves in towards the nostril
    u0, u1, u2 = THICK_U
    mag += p.get("thick", 0.0) * band(t, 0.84, 1.02, 0.16) * (u1 - u0) * ss(u0, u1, u) * (1 - ss(u1, u2, u))
    # columella: the strip between the nostrils narrows towards the midline
    mag += p.get("colu", 0.0) * band(t, 0.95, 1.08, 0.05) * u * (1 - ss(0.2, 0.45, u))
    mag *= 1 - ss(1.0, 1.25, t)
    out[:, 0] -= sgn * hw * mag

    # 2. dorsal line: take the hump down (move back), most in the middle third
    hump = np.sin(np.pi * np.clip((t - 0.1) / 0.62, 0, 1)) ** 1.5
    out[:, 2] -= p["hump"] * hump * (1 - ss(0.5, 1.1, u)) * front

    # 3. tip rotation about a pivot behind the subnasale, weighted to the lobule
    py, pz = canon[SUBNASALE, 1], canon[SUBNASALE, 2] - 0.006
    a = np.radians(p["rot"])
    w = np.exp(-((t - 0.88) / 0.22) ** 2) * (1 - ss(0.9, 1.6, u)) * front * (1 - ss(1.05, 1.3, t))
    dy, dz = y - py, z - pz
    ca, sa = np.cos(a * w), np.sin(a * w)
    # tip up: the front (+z) side moves up (-y)
    out[:, 1] += (dy * ca - dz * sa) - dy
    out[:, 2] += (dy * sa + dz * ca) - dz

    # 4. projection and tip definition
    lob = np.exp(-((t - 0.85) / 0.12) ** 2 - (u / 0.45) ** 2) * front
    if p["proj"] >= 0:
        out[:, 2] += p["proj"] * lob
    else:
        # deprojection moves the whole lobule, columella and the alae's front back (the tip
        # structure is set back), not only a spot at the tip (that would dent it)
        # (zero at the subnasale: the columella shortens, the lip junction stays; wide across, so
        # the whole ala moves back with the tip and the fade lies on the cheek — a narrow one
        # tucked the ala into the alar groove)
        dep = np.exp(-((t - 0.86) / DEP_T_WIDTH) ** 2 - (u / 1.4) ** 2) * front * (1 - ss(*DEP_FADE, t))
        # the dorsum follows: lowered in proportion to the distance from the radix, so the dorsal
        # line stays straight towards the new tip (else the hump term has to dig the upper bridge)
        follow = np.clip(t / 0.86, 0, 1) * np.exp(-(u / 1.4) ** 2) * front * (1 - ss(*DEP_FADE, t))
        out[:, 2] += p["proj"] * np.maximum(dep, follow)
    # 5. tip definition in profile: above and below the tip the lobule is pulled back in
    # proportion to the (smoothed) height distance from the tip -> a defined point instead of a
    # hemisphere: supratip break above, a flatter infratip lobule below
    if p.get("defn", 0.0):
        e = 0.003
        dyp = np.sqrt((y - canon[PRONASALE, 1]) ** 2 + e ** 2) - e
        wdef = np.exp(-((t - 0.88) / 0.14) ** 2) * (1 - ss(0.5, 0.9, u)) * front
        out[:, 2] -= p["defn"] * DEFN_SLOPE * dyp * wdef
    # 6. alar rim: the lower edge of the ala moves down (positive) or up; the columella stays,
    # so the nostril seen in profile closes or opens (columellar show)
    if p.get("rim", 0.0):
        # (faded out slowly below the rim: a short fade made the layers under the ala cross)
        wr = ss(0.78, 0.95, t) * (1 - ss(1.0, 1.35, t)) * ss(0.45, 0.7, u) * (1 - ss(1.05, 1.35, u))
        out[:, 1] += p["rim"] * wr
    for s in (-1, 1):
        dc = canon[PRONASALE] + np.array([s * hw * 0.2, (yN - yS) * 0.03, 0.0])
        d = np.linalg.norm(verts - dc, axis=1)
        out[:, 2] += p["domes"] * np.exp(-(d / (hw * 0.17)) ** 2) * front
    return out


def specular_weight(verts, canon):
    """Where a nose shows specular highlights: dorsum and tip lobule, not the alar grooves or the
    eyes (the guides have no occlusion, so concave folds facing the light would light up)."""
    yN, yS = canon[NASION, 1], canon[SUBNASALE, 1]
    hw = abs(canon[ALAR[1], 0] - canon[ALAR[0], 0]) / 2
    t = (verts[:, 1] - yN) / (yS - yN)
    u = np.abs(verts[:, 0]) / hw
    front = 1 - ss(-0.002, 0.012, canon[ALAR[0], 2] - verts[:, 2])
    return band(t, 0.1, 0.95, 0.1) * (1 - ss(0.45, 0.8, u)) * front


def nose_weight(verts, canon):
    """1 on the external nose, 0 from the eyes and cheeks outward (bounds the guides' re-lit area)."""
    yN, yS = canon[NASION, 1], canon[SUBNASALE, 1]
    hw = abs(canon[ALAR[1], 0] - canon[ALAR[0], 0]) / 2
    t = (verts[:, 1] - yN) / (yS - yN)
    u = np.abs(verts[:, 0]) / hw
    # narrow at the bridge (between the eyes), full alar width at the base
    lim = 0.55 + 0.75 * np.clip(t, 0, 1)
    return (1 - ss(lim, lim + 0.35, u)) * band(t, 0.0, 1.05, 0.1)


def to_img(p):
    """Blender axes -> template space."""
    return np.stack([p[..., 0], -p[..., 2], -p[..., 1]], -1)


def from_img(p):
    return np.stack([p[..., 0], -p[..., 2], -p[..., 1]], -1)


def deform_blender(verts_b, canon_b, style):
    """deform() for vertices in Blender axes (previews in Blender)."""
    return from_img(deform(to_img(verts_b), to_img(canon_b), style))

"""Nose styles as 3D deformations of the template, in canonical space (metres, Blender axes:
x = lateral, -y = towards the camera, z = up). Pure numpy: used by Blender (preview) and the lab.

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
    #            rot (deg, tip up), proj (m, tip forward), domes (m, tip-defining points)
    "natural": dict(dorsum=0.08, base=0.06, tip=0.10, hump=0.0010, rot=6.0, proj=0.0004, domes=0.0002),
    "semi": dict(dorsum=0.14, base=0.10, tip=0.14, hump=0.0020, rot=10.0, proj=0.0008, domes=0.0004),
    "fancy": dict(dorsum=0.20, base=0.13, tip=0.18, hump=0.0030, rot=15.0, proj=0.0010, domes=0.0006),
}


def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def band(x, a, b, soft):
    return ss(a - soft, a, x) * (1 - ss(b, b + soft, x))


def prof(v):
    """Magnitude profile across the nose: grows to the edge (v = 1), decays to 0 at v = 2."""
    return np.where(v < 1, v, 1 - ss(1.0, 2.0, v))


def deform(verts, canon, style):
    """Returns target positions for template vertices `verts` (N,3)."""
    p = style
    zN, zS = canon[NASION, 2], canon[SUBNASALE, 2]
    hw = abs(canon[ALAR[1], 0] - canon[ALAR[0], 0]) / 2
    x, y, z = verts[:, 0], verts[:, 1], verts[:, 2]
    t = (zN - z) / (zN - zS)
    u = np.abs(x) / hw
    sgn = np.sign(x)
    # only the nose surface (in front of the cheek plane), not the eyes or the lip
    front = 1 - ss(canon[ALAR[0], 1] - 0.002, canon[ALAR[0], 1] + 0.012, y)
    out = verts.copy()

    # 1. narrowing (dorsum, alar base, tip lobule)
    dw = 0.5
    mag = (p["dorsum"] * band(t, 0.15, 0.65, 0.2) * dw * prof(u / dw)
           + p["base"] * band(t, 0.72, 1.0, 0.2) * prof(u)
           + p["tip"] * band(t, 0.7, 0.95, 0.15) * 0.5 * prof(u / 0.5))
    mag *= 1 - ss(1.0, 1.25, t)
    out[:, 0] -= sgn * hw * mag

    # 2. dorsal line: take the hump down (move back), most in the middle third
    hump = np.sin(np.pi * np.clip((t - 0.1) / 0.62, 0, 1)) ** 1.5
    out[:, 1] += p["hump"] * hump * (1 - ss(0.5, 1.1, u)) * front

    # 3. tip rotation about a pivot behind the subnasale, weighted to the lobule
    piv = canon[SUBNASALE].copy()
    piv[1] += 0.006
    a = np.radians(p["rot"])
    w = np.exp(-((t - 0.88) / 0.22) ** 2) * (1 - ss(0.9, 1.6, u)) * front * (1 - ss(1.05, 1.3, t))
    dy, dz = y - piv[1], z - piv[2]
    ca, sa = np.cos(a * w), np.sin(a * w)
    # rotate towards +z (tip up): the front (-y) side moves up
    out[:, 1] += (dy * ca + dz * sa) - dy
    out[:, 2] += (-dy * sa + dz * ca) - dz

    # 4. projection and tip definition
    lob = np.exp(-((t - 0.85) / 0.12) ** 2 - (u / 0.45) ** 2) * front
    out[:, 1] -= p["proj"] * lob
    for s in (-1, 1):
        dc = canon[PRONASALE] + np.array([s * hw * 0.2, 0.0, (zN - zS) * 0.03])
        d = np.linalg.norm(verts - dc, axis=1)
        out[:, 1] -= p["domes"] * np.exp(-(d / (hw * 0.17)) ** 2) * front
    return out

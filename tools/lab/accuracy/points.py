"""Point sets of the accuracy lab. Codes match mark.html; MediaPipe indices match the app
(`RhinoplastyLandmarks`) where the app defines them."""

VIEWS = {
    "front": ["N", "Prn", "Sn", "AlR", "AlL", "EnR", "EnL", "Me"],
    "oblique": ["G", "N", "K", "Prn", "Sn", "Me"],
    "profile": ["G", "N", "K", "Prn", "Cm", "Sn", "Ls", "Pg", "Me", "Ac"],
}

# Face Landmarker indices. Right/left are the subject's own sides (+x of the canonical mesh is the
# subject's left). K and Ac are resolved per photo (see mp_points).
MP_INDEX = {
    "G": 9,
    "N": 168,  # RhinoplastyLandmarks.NASION
    "Prn": 4,  # RhinoplastyLandmarks.PRONASALE
    "Cm": 19,  # RhinoplastyLandmarks.INFRATIP
    "Sn": 2,  # RhinoplastyLandmarks.SUBNASALE
    "Ls": 0,
    "Pg": 199,
    "Me": 152,
    "AlR": 64,  # RhinoplastyLandmarks.ALA_LATERAL_RIGHT
    "AlL": 294,
    "EnR": 133,
    "EnL": 362,
}
DORSAL_RIDGE = [6, 197, 195, 5]  # candidates for K, top to bottom
ALAR_CREASE = (129, 358)  # right, left (RhinoplastyLandmarks.ALAR_CREASE_*)

# Silhouette points: the ones a profile outline defines.
SILHOUETTE = ["G", "N", "K", "Prn", "Cm", "Sn", "Ls", "Pg", "Me"]

# Lines used for angles: name -> (a, vertex, b)
ANGLES = {
    "nasofrontal": ("G", "N", "Prn"),  # angle at N between glabella and tip
    "nasolabial": ("Cm", "Sn", "Ls"),  # angle at Sn between columella and upper lip
}

# Acceptance thresholds, fixed before the first evaluation (PROGRESS.md, phase C step 1).
MEAN_LIMIT = 1.0  # % of N–Me
MAX_LIMIT = 2.5  # % of N–Me
FOUND_LIMIT = 0.90  # silhouette points found on profile photos
ANGLE_MEAN_LIMIT = 3.0  # degrees
ANGLE_MAX_LIMIT = 6.0
HUMAN_NOISE_LIMIT = 0.7  # % of N–Me


def view_of(filename: str):
    n = filename.lower()
    for v in VIEWS:
        if n.startswith(v):
            return v
    return None


def project_out(points, a, b):
    """Signed distance of points from the line a→b (positive = left of the direction a→b in
    image coordinates, y down)."""
    import numpy as np

    a, b = np.asarray(a, float), np.asarray(b, float)
    d = b - a
    n = np.array([d[1], -d[0]]) / (np.hypot(*d) + 1e-9)
    return (np.asarray(points, float) - a) @ n


def mp_points(lm, view):
    """Named points from 478 Face Landmarker points (pixels, z on the x scale, smaller z =
    nearer the camera)."""
    import numpy as np

    lm = np.asarray(lm, float)
    out = {}
    for code in VIEWS[view]:
        if code in MP_INDEX:
            out[code] = lm[MP_INDEX[code], :2].tolist()
    if "K" in VIEWS[view]:
        # Most prominent dorsal point: farthest outside the N–Prn chord, on the side away from
        # the face centre.
        n, prn = lm[MP_INDEX["N"], :2], lm[MP_INDEX["Prn"], :2]
        ridge = lm[DORSAL_RIDGE, :2]
        centre = lm[:468, :2].mean(axis=0)
        d = project_out(ridge, n, prn)
        side = -np.sign(project_out([centre], n, prn)[0] or 1.0)
        out["K"] = ridge[int(np.argmax(d * side))].tolist()
    if "Ac" in VIEWS[view]:
        r, l = ALAR_CREASE
        out["Ac"] = lm[r if lm[r, 2] < lm[l, 2] else l, :2].tolist()
    return out

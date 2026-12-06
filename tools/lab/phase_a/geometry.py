"""Layer 1 for phase A: landmarks, nose crop + mask, a simple parametric warp, drift check.

Deliberately simple (2D, Gaussian displacement field on MediaPipe points). The production engine
is the Kotlin grid warp; this only has to give the teachers a plausible "warped" input (method B)
and a target shape to check drift against. Front/3/4 views use the landmarks; in full profile
Face Landmarker infers the outline (PROGRESS, phase 2), so profile results are rough on purpose
and a measured finding of phase A.
"""
from __future__ import annotations
import json
import numpy as np
import cv2
from PIL import Image

# MediaPipe 478-point indices.
EYE_L, EYE_R = 33, 263          # outer canthi
NASION, SELLION = 168, 6
TIP, SUBNASALE = 4, 2
ALAR_L, ALAR_R = 129, 358       # alar rim (outer)
ALA_BASE_L, ALA_BASE_R = 64, 294
BRIDGE_L, BRIDGE_R = 193, 417   # root sides
SIDEWALL_L, SIDEWALL_R = 188, 412
LOBULE_L, LOBULE_R = 49, 279
DORSUM = [168, 6, 197, 195, 5]
TIP_COMPLEX = [4, 1, 19, 94, 2, 98, 327]
MASK_HULL = [193, 417, 122, 351, 129, 358, 98, 327, 2, 205, 425, 49, 279, 64, 294, 48, 278,
             219, 439, 218, 438, 168, 6, 198, 420]
NOSE_CHECK = [168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 98, 327, 129, 358, 49, 279, 64, 294, 193, 417]


class Landmarker:
    def __init__(self, model_path: str):
        import mediapipe as mp
        from mediapipe.tasks.python import vision, BaseOptions
        self._mp = mp
        opts = vision.FaceLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=model_path), num_faces=1)
        self._det = vision.FaceLandmarker.create_from_options(opts)

    def detect(self, rgb: np.ndarray) -> np.ndarray | None:
        """Pixel coordinates (478, 3) of the face in an RGB uint8 image, or None."""
        img = self._mp.Image(image_format=self._mp.ImageFormat.SRGB,
                             data=np.ascontiguousarray(rgb))
        res = self._det.detect(img)
        if not res.face_landmarks:
            return None
        h, w = rgb.shape[:2]
        return np.array([[l.x * w, l.y * h, l.z * w] for l in res.face_landmarks[0]])


def iod(pts: np.ndarray) -> float:
    return float(np.linalg.norm(pts[EYE_L, :2] - pts[EYE_R, :2]))


def crop_box(pts: np.ndarray, shape, scale: float = 3.2) -> tuple[int, int, int]:
    """Square crop (x0, y0, side) centred on the nose, side = scale * iod, clipped to the image."""
    h, w = shape[:2]
    cx, cy = pts[SELLION + 0, :2] * 0.35 + pts[TIP, :2] * 0.65
    side = int(round(min(scale * iod(pts), min(h, w))))
    x0 = int(np.clip(cx - side / 2, 0, w - side))
    y0 = int(np.clip(cy - side / 2, 0, h - side))
    return x0, y0, side


def nose_mask(pts: np.ndarray, shape, grow: float = 0.18, feather: float = 0.10) -> np.ndarray:
    """Float mask in [0, 1] (image size): convex hull of nose points, grown and feathered by
    fractions of iod. Everything outside stays the original pixel (D4/D7)."""
    h, w = shape[:2]
    hull = cv2.convexHull(pts[MASK_HULL, :2].astype(np.float32))
    m = np.zeros((h, w), np.uint8)
    cv2.fillConvexPoly(m, hull.astype(np.int32), 255)
    k = max(1, int(grow * iod(pts)))
    m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * k + 1, 2 * k + 1)))
    f = max(1, int(feather * iod(pts)) | 1)
    return cv2.GaussianBlur(m.astype(np.float32) / 255.0, (2 * f + 1, 2 * f + 1), 0)


def yaw_degrees(pts: np.ndarray) -> float:
    """Rough yaw from the 3D landmark layout (0 = frontal, +/-90 = profile). Phase A only."""
    l, r = pts[EYE_L], pts[EYE_R]
    return float(np.degrees(np.arctan2(r[2] - l[2], abs(r[0] - l[0]) + 1e-6)))


def displacements(pts: np.ndarray, style: dict) -> dict[int, np.ndarray]:
    """Per-landmark 2D displacement (pixels) of the nose points for one style."""
    u = iod(pts)
    mid = (pts[NASION, 0] + pts[SUBNASALE, 0]) / 2
    d: dict[int, np.ndarray] = {}

    def add(i, dx, dy):
        d[i] = d.get(i, np.zeros(2)) + np.array([dx, dy])

    yaw = abs(yaw_degrees(pts))
    frontness = float(np.clip(1.0 - (yaw - 25.0) / 25.0, 0.0, 1.0))  # 1 front..3/4, 0 profile
    for i in (ALAR_L, ALAR_R, ALA_BASE_L, ALA_BASE_R):
        add(i, np.sign(mid - pts[i, 0]) * style["alar_narrow"] * u, 0)
    for i in (BRIDGE_L, BRIDGE_R, SIDEWALL_L, SIDEWALL_R):
        add(i, np.sign(mid - pts[i, 0]) * style["bridge_narrow"] * u, 0)
    for i in (LOBULE_L, LOBULE_R):
        add(i, np.sign(mid - pts[i, 0]) * style["tip_refine"] * u, 0)
    for i in TIP_COMPLEX:
        add(i, 0, -style["tip_lift"] * u)
    for i in d:
        d[i] = d[i] * (0.35 + 0.65 * frontness)
    # profile-ish: hump goes straight back, tip goes up and back (facing = side the tip points)
    facing = np.sign(pts[TIP, 0] - pts[NASION, 0]) or 1.0
    prof = 1.0 - frontness
    for i in DORSUM[1:]:
        add(i, -facing * style["hump_reduce"] * u * prof, 0)
    for i in TIP_COMPLEX[:3]:
        add(i, -facing * style["tip_up_profile"] * u * prof * 0.5, -style["tip_up_profile"] * u * prof)
    return d


def warp(img: np.ndarray, pts: np.ndarray, disp: dict[int, np.ndarray], mask: np.ndarray):
    """Gaussian-weighted displacement field, applied inside the mask only.
    Returns (warped image, target landmarks (478, 2))."""
    h, w = img.shape[:2]
    sigma = 0.22 * iod(pts)
    gy, gx = np.mgrid[0:h, 0:w].astype(np.float32)
    fx = np.zeros((h, w), np.float32)
    fy = np.zeros((h, w), np.float32)
    wsum = np.full((h, w), 1e-6, np.float32)
    x0, y0 = int(max(0, pts[MASK_HULL, 0].min() - 4 * sigma)), int(max(0, pts[MASK_HULL, 1].min() - 4 * sigma))
    x1, y1 = int(min(w, pts[MASK_HULL, 0].max() + 4 * sigma)), int(min(h, pts[MASK_HULL, 1].max() + 4 * sigma))
    sl = (slice(y0, y1), slice(x0, x1))
    for i, v in disp.items():
        g = np.exp(-((gx[sl] - pts[i, 0]) ** 2 + (gy[sl] - pts[i, 1]) ** 2) / (2 * sigma ** 2))
        fx[sl] += g * v[0]
        fy[sl] += g * v[1]
        wsum[sl] += g
    # divide by max(sum of weights, 1): a weighted mean near the points, fading to 0 away from them
    fx = fx / np.maximum(wsum, 1.0) * mask
    fy = fy / np.maximum(wsum, 1.0) * mask
    out = cv2.remap(img, gx - fx, gy - fy, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)
    target = pts[:, :2].copy()
    for i in range(len(target)):
        target[i] += [fx[int(np.clip(target[i, 1], 0, h - 1)), int(np.clip(target[i, 0], 0, w - 1))],
                      fy[int(np.clip(target[i, 1], 0, h - 1)), int(np.clip(target[i, 0], 0, w - 1))]]
    return out, target


def drift(result_pts: np.ndarray | None, target_xy: np.ndarray) -> float | None:
    """Mean nose-landmark distance between a re-detected result and the target, in iod units.
    None when the face is not found in the result (counts as a failed output)."""
    if result_pts is None:
        return None
    u = float(np.linalg.norm(target_xy[EYE_L] - target_xy[EYE_R]))
    dist = np.linalg.norm(result_pts[NOSE_CHECK, :2] - target_xy[NOSE_CHECK], axis=1)
    return float(dist.mean() / u)


def load_styles(path: str) -> dict:
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def to_pil(a: np.ndarray) -> Image.Image:
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))

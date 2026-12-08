"""Guide images for the phase D image model (lab only): the target nose with its OWN light.

The template method's ratio re-shading keeps the photo's shading and only scales it, so the old
nose's light (a fleshy, round tip) survives in the guide and the image model copies it. These
guides replace the shading inside the nose instead:

  lit_<view>_<style>.png  photo with the nose re-lit: smooth skin colour x target diffuse shading
                          (SH light fitted on the photo) x the photo's fine detail + a specular
                          term (Blinn-Phong, light direction from the SH fit) -> highlights where
                          the new shape has them (dorsal lines, tip-defining points)
  msk_<view>_<style>.png  where the image model may edit: the nose before and after, only
  nrm_<view>_<style>.png  the target surface normals as colours (RGB = (n + 1) / 2, x right,
                          y down, z towards the camera) inside the nose, mid grey elsewhere

Written by relight3d.py / relight_profile.py when NICE_EXPORT and NICE_GUIDES are set.
Tuning (environment): NICE_SPEC (specular strength, share of the nose's diffuse brightness,
default 0.45), NICE_SPEC_POWER (default 40), NICE_BASE_SIGMA (skin colour blur, nose widths,
default 1.0), NICE_SHADE_FLOOR (lowest diffuse shading, share of the nose's median,
default 0.6).
"""
import os

import cv2
import numpy as np
from PIL import Image

SPEC = float(os.environ.get("NICE_SPEC", "0.45"))
POWER = float(os.environ.get("NICE_SPEC_POWER", "40"))
FLOOR = float(os.environ.get("NICE_SHADE_FLOOR", "0.6"))
BASE_SIGMA = float(os.environ.get("NICE_BASE_SIGMA", "1.0"))


def light_dir(coef):
    """Dominant light direction from the first-order SH terms (basis: 1, x, y, z, ...)."""
    d = coef[1:4].mean(1)
    return d / max(np.linalg.norm(d), 1e-9)


def specular(n, coef):
    h = light_dir(coef) + np.array([0.0, 0.0, 1.0])
    h /= np.linalg.norm(h)
    return np.clip(n @ h, 0, 1) ** POWER


def smooth_colour(albedo, valid, sigma):
    """Skin colour without the old nose's shape: normalised blur over the valid pixels."""
    w = valid.astype(np.float32)
    num = cv2.GaussianBlur((albedo * w[..., None]).astype(np.float32), (0, 0), sigma)
    den = cv2.GaussianBlur(w, (0, 0), sigma)[..., None]
    return num / np.maximum(den, 1e-6)


def relit(base, s_tgt, detail, n_tgt, coef, weight, spec_w=1.0):
    """base x diffuse x detail + specular, specular scaled to the nose's own brightness."""
    sel = weight > 0.5
    # second-order SH fitted on camera-facing skin goes too dark on grazing normals: floor it
    if sel.any():
        s_tgt = np.maximum(s_tgt, FLOOR * np.median(s_tgt[..., 0][sel]))
    diffuse = base * s_tgt * detail
    level = np.percentile(diffuse.mean(2)[sel], 90) if sel.any() else 0.5
    tint = coef[0] / coef[0].mean()  # light colour
    return diffuse + SPEC * level * (specular(n_tgt, coef) * spec_w)[..., None] * tint


def save(path, lin):
    Image.fromarray((np.clip(lin, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8)).save(path)


def save_normals(path, n, weight):
    w = np.clip(weight, 0, 1)[..., None]
    rgb = w * (n * 0.5 + 0.5) + (1 - w) * 0.5
    Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path)


def save_mask(path, *weights):
    """Edit mask for the image model: the union of the nose before and after (template nose area
    splatted on the current and the target placement), nothing else (eyes, cheeks)."""
    m = np.max(np.stack([np.clip(w, 0, 1) for w in weights]), 0)
    Image.fromarray(((m > 0.3) * 255).astype(np.uint8)).save(path)


def enabled():
    return bool(os.environ.get("NICE_EXPORT") and os.environ.get("NICE_GUIDES"))

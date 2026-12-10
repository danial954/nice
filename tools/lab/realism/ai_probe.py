"""Phase D probe: can a hosted image model make the nose edit photorealistic? (lab only)

Compares, on one photo of the owner (inputs exported by the template lab, see port_check.py):
  A  the template method alone (kt_<view>_fancy.png)
  B  the image model alone: original crop + nose mask + a text description of the change
  C  the image model guided by the template: the template result + nose mask + "make it real"
  W  the template-reshaped photo (NICE_GUIDE = py_<view>_<style>.png) + normal map (NICE_EXTRA)
  L / N / LN  guides with the target's own light and normals (nose_relight/guides.py): L = the lit guide,
     N = original + normal map (NICE_EXTRA), LN = lit guide + normal map
Every model output is composited onto the original only inside the (feathered) mask.

Usage (repo root, lab venv; the key is read from NICE_IMAGE_API_KEY or %USERPROFILE%/.nice/image_api_key,
never from the repository):
  python -I tools/lab/realism/ai_probe.py <port_dir> <view front|profile> <mode B|C> <model> [quality]
Writes ai_<view>_<mode>_<model>.png (composited) and sheet_<view>.png into <port_dir>.
Face photos and outputs stay out of git; only the owner's own photos are sent (owner's consent, Dec 8, 2026).
"""
import base64
import json
import os
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image, ImageFilter

BASE = "https://api.gapgpt.ir/v1"
CROP = 1024

PROMPTS = {
    "B": ("Photo edit of a real photograph. Change ONLY the nose inside the masked area: show the natural result "
          "of a well-done rhinoplasty - a slimmer, straight nasal bridge, slightly narrower nostrils and a refined, "
          "slightly upturned tip. Keep the person's identity, skin tone, skin texture, pores, stubble, lighting and "
          "everything outside the nose exactly the same. Photorealistic, no retouching look."),
    "C": ("Photo edit of a real photograph. The nose in the masked area has already been reshaped but looks "
          "slightly smeared. Re-render ONLY the nose so it looks like a real photograph: keep its exact outline, "
          "size and shape, restore natural skin texture, pores and stubble, and shading and highlights that match "
          "the lighting of the rest of the face. Do not change anything else."),
    # guided, front: the look of an operated nose, not a smaller copy of the old one
    "D": ("Photo edit of a real photograph. The nose in the masked area has been reshaped to show a finished "
          "rhinoplasty but looks smeared. Re-render ONLY the nose as a clearly operated, refined nose, keeping the "
          "outline and width of this guide: a narrow, straight bridge with two clean parallel highlight lines "
          "(dorsal aesthetic lines); a small, sculpted, non-fleshy tip with two distinct tip highlights (tip-defining "
          "points) and a thin, slightly upturned lobule; a narrow straight columella; thin, delicate nostril rims "
          "and small symmetric oval nostrils. Natural skin texture, the same skin tone and lighting as the face. "
          "Keep every mole, freckle and pore outside the nose. Do not change anything outside the mask."),
    # guided, profile: keep the bold target line
    "E": ("Photo edit of a real photograph. The nose in the masked area has been reshaped to a strongly "
          "operated profile (a scooped, slightly concave bridge and a clearly upturned, refined tip) but looks "
          "smeared. Re-render ONLY the nose as a real photograph with EXACTLY this outline - do not make it more "
          "conservative: a smooth concave bridge, a small sculpted tip pointing upward, a short straight "
          "columella. Natural skin texture, the same skin tone and lighting as the face. Keep the background "
          "behind the nose plain and identical. Do not change anything outside the mask."),
    # lit guide (guides.py): the target shape already carries its own light
    "L": ("Photo edit of a real photograph. The nose in the masked area has been reshaped to show a finished, "
          "clearly operated rhinoplasty, and its light and shading were re-computed for the new shape, but it looks "
          "like a smooth render. Re-render ONLY the nose as a real photograph: keep EXACTLY this outline, size and "
          "shape, and keep where its highlights and shadows are (they describe the new 3D form - a refined, "
          "non-fleshy tip, a narrow straight bridge). Add natural skin texture, pores and stubble matching the face. "
          "Same skin tone and lighting as the rest of the face. Do not change anything outside the mask."),
    # original + normal map (the owner's idea): the second image encodes the target 3D form
    "N": ("Photo edit of a real photograph. The second image is a surface-normal map of the target nose (colour = "
          "3D surface direction: red = facing right, green = facing down, blue = facing the camera), aligned "
          "pixel for pixel with the first image. Reshape ONLY the nose in the masked area of the first image so its "
          "3D form, outline and size follow that normal map exactly, as a clearly operated, refined nose, with "
          "highlights and shadows that match this 3D form under the face's lighting. Use the normal map only as "
          "shape information, never copy its colours. Natural skin texture and the same skin tone. Do not change "
          "anything outside the mask."),
    # reshaped photo (template warp, outline and width already right) + normal map for the 3D form
    "W": ("Photo edit of a real photograph. The nose in the masked area has already been reshaped to its final "
          "outline and width, but its surface still shows the old nose's light and looks smeared. The second image "
          "is a surface-normal map of the new nose (colour = 3D surface direction: red = facing right, green = "
          "facing down, blue = facing the camera), aligned pixel for pixel with the first image. Re-render ONLY "
          "the nose as a real photograph of a clearly operated, refined nose: keep EXACTLY the outline, width and "
          "size of the first image (do not make it wider, larger or more like a natural nose) and give it the 3D "
          "form of the normal map, with highlights and shadows matching that form under the face's lighting. "
          "Never copy the normal map's colours. Natural skin texture, pores and stubble, the same skin tone. Do "
          "not change anything outside the mask."),
    # library nose (tools/lab/nose_library): the photo is already warped to the library nose's outline and width
    "M": ("Photo edit of a real photograph of a man. The nose in the masked area has been replaced by a new nose: "
          "its outline, width and size in the first image are final and must stay exactly as they are. But the "
          "surface inside the mask still carries the OLD nose's light, texture and nostril darkness. The second "
          "image is a surface-normal map of the new nose (colour = 3D surface direction: red = facing right, "
          "green = facing down, blue = facing the camera), aligned pixel for pixel with the first image. Re-render "
          "ONLY the nose as a real photograph: give it the 3D form of the normal map (its bridge, tip, alar "
          "creases and its own nostrils) with highlights and shadows that match the face's lighting, and remove "
          "every trace of the old nose (old highlights, old texture, old nostrils). Natural skin texture and "
          "pores like the rest of the face, the same skin tone. Never copy the normal map's colours. Do not "
          "change anything outside the mask."),
    # M2 / M3: library nose with mask + normals exactly on the guide's silhouette (Dec 9, round 2)
    "M2": ("Photo edit of a real photograph of a man. The first image already contains the final nose: its exact "
           "outline, size and width are final. The outline of the bridge, the tip, the underside of the tip and "
           "the columella must stay EXACTLY where they are in the first image - do not make the nose larger, wider, "
           "rounder or more like the old nose, and do not soften the tip. The second image is a surface-normal map "
           "of this same nose (colour = 3D surface direction: red = facing right, green = facing down, blue = facing "
           "the camera), aligned pixel for pixel. Re-render ONLY the nose as a real photograph: give it the 3D form "
           "of the normal map (bridge, tip, alar creases, its own nostrils) with highlights and shadows matching "
           "the face's lighting, and remove every trace of the old nose (old highlights, texture, nostril "
           "darkness). Natural skin texture and pores like the rest of the face, the same skin tone. Never copy the "
           "normal map's colours. Do not change anything outside the mask."),
    "M3": ("Photo edit of a real photograph of a man. The nose in the masked area of the first image is a smooth "
           "computer rendering of the final nose: its exact outline, size, width, tip, columella, nostrils and its "
           "light and shadow layout are final and must stay EXACTLY as they are - do not change the shape in any "
           "way. Make it look like a real photograph of that nose: natural skin texture, pores, subtle colour "
           "variation and soft realistic highlights, the same skin tone and lighting as the face. The second image "
           "is the surface-normal map of the same nose (red = facing right, green = facing down, blue = facing the "
           "camera) for reference only; never copy its colours. Do not change anything outside the mask."),
    # R: head not in a full profile - no normal map (it is a 90 degree view), only retouch the warped photo
    "R": ("Photo retouch of a real photograph of a person. The nose in the masked area was digitally reshaped; "
          "its shape is already correct and final. Keep the outline, size, position, tip, nostril and the head's "
          "angle EXACTLY as they are. Only make the reshaped nose look like an untouched photograph: even out any "
          "stretching or smearing, keep natural skin texture, pores and stubble, and let the highlights and "
          "shadows follow the new shape softly under the same lighting and skin tone. Do not redraw, move or "
          "cover anything else, in particular not the eyes or eyebrows."),
    "LN": ("Photo edit of a real photograph. The nose in the masked area has been reshaped to a finished, clearly "
           "operated rhinoplasty and re-lit for its new shape, but looks like a smooth render. The second image is "
           "a surface-normal map of this new nose (colour = 3D surface direction: red = facing right, green = facing "
           "down, blue = facing the camera), aligned pixel for pixel. Re-render ONLY the nose as a real photograph, "
           "keeping EXACTLY this outline and the 3D form given by the normal map, with highlights and shadows that "
           "match it; never copy the normal map's colours. Natural skin texture, pores and stubble; the same skin "
           "tone and lighting as the face. Do not change anything outside the mask."),
}

GUIDE = os.environ.get("NICE_GUIDE", "kt_{view}_fancy.png")  # the template result the model is guided by
GROW = float(os.environ.get("NICE_MASK_GROW", "0.06"))  # mask margin, share of the crop
# extra conditioning image sent after the first (e.g. nrm_{view}_bold.png), cropped like the guide
EXTRA = os.environ.get("NICE_EXTRA")
SEND_ORIG = ("B", "N")  # modes that send the original photo (the guide only sets the crop and the mask)


def key():
    k = os.environ.get("NICE_IMAGE_API_KEY")
    if not k:
        with open(os.path.join(os.environ["USERPROFILE"], ".nice", "image_api_key"), encoding="utf-8") as f:
            k = f.read().strip()
    return k


def load(d, view):
    orig = np.asarray(Image.open(os.path.join(d, f"{view}.jpg")).convert("RGB"))
    tpl = np.asarray(Image.open(os.path.join(d, GUIDE.format(view=view))).convert("RGB"))
    return orig, tpl


MASK = os.environ.get("NICE_MASK")  # e.g. msk_{view}_bold.png (guides.py): nose before + after only
CROP_K = float(os.environ.get("NICE_CROP", "2.2"))  # crop side / size of the edited region
EXTRA_SIZE = int(os.environ.get("NICE_EXTRA_SIZE", str(CROP)))  # the normal map needs no fine detail
# detail transfer: keep the model's shape and light (low frequencies) and take the skin texture
# (pores, stubble, moles) from the sent photo; sigma as a share of the crop side (0 = off)
DETAIL = float(os.environ.get("NICE_DETAIL", "0"))


def crop_box(orig, tpl, d=None, view=None):
    """Square around the edited region (from the template's change), CROP_K times its size."""
    if MASK:
        diff = np.asarray(Image.open(os.path.join(d, MASK.format(view=view))).convert("L")) > 127
    else:
        diff = np.abs(orig.astype(int) - tpl.astype(int)).max(2) > 4
    ys, xs = np.where(diff)
    cy, cx = (ys.min() + ys.max()) / 2, (xs.min() + xs.max()) / 2
    side = int(max(ys.max() - ys.min(), xs.max() - xs.min()) * CROP_K)
    h, w = orig.shape[:2]
    side = min(side, h, w)
    x0 = int(np.clip(cx - side / 2, 0, w - side))
    y0 = int(np.clip(cy - side / 2, 0, h - side))
    return x0, y0, side, diff


def mask_for(diff, box):
    """Where the model may draw: the template's change, grown by GROW of a 2.2x crop (the nose and its
    edge). The margin follows the nose size, not the crop: a tighter crop must not thin it (a thin
    margin left a ghost of the old outline in profile)."""
    x0, y0, side = box
    m = Image.fromarray((diff[y0:y0 + side, x0:x0 + side] * 255).astype(np.uint8))
    grow = max(3, int(side / CROP_K * 2.2 * GROW)) | 1
    m = m.filter(ImageFilter.MaxFilter(grow)).filter(ImageFilter.MaxFilter(grow))
    return m


def align(out, ref, mask):
    """Image models re-draw the whole crop slightly shifted / scaled: register their output to the
    input on the pixels outside the edit mask (affine, OpenCV ECC) before compositing."""
    import cv2

    g = lambda a: cv2.cvtColor(a.astype(np.uint8), cv2.COLOR_RGB2GRAY).astype(np.float32) / 255  # noqa: E731
    keep = (cv2.dilate((mask > 0).astype(np.uint8), np.ones((15, 15), np.uint8)) == 0).astype(np.uint8)
    warp = np.eye(2, 3, dtype=np.float32)
    try:
        _, warp = cv2.findTransformECC(g(ref), g(out), warp, cv2.MOTION_AFFINE,
                                       (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-6), keep, 5)
    except cv2.error as e:
        print("alignment failed, unaligned:", e)
        return out
    print("alignment: shift %.1f, %.1f px, scale %.3f" % (warp[0, 2], warp[1, 2], np.sqrt(abs(np.linalg.det(warp[:, :2])))))
    h, w = ref.shape[:2]
    return cv2.warpAffine(out, warp, (w, h), flags=cv2.INTER_LINEAR + cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REFLECT)


def call(model, image_png, mask_png, prompt, quality, extra_png=None):
    images = ["-F", f"image=@{image_png};type=image/png"]
    if extra_png:  # several input images: the mask applies to the first
        images = ["-F", f"image[]=@{image_png};type=image/png", "-F", f"image[]=@{extra_png};type=image/png"]
    cmd = ["curl", "-s", "-S", "-m", "300", f"{BASE}/images/edits", "-H", f"Authorization: Bearer {key()}",
           "-F", f"model={model}", *images, "-F", f"mask=@{mask_png};type=image/png",
           "--form-string", f"prompt={prompt}", "-F", f"size={CROP}x{CROP}", "-F", "n=1"]
    if quality:
        cmd += ["-F", f"quality={quality}"]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8")
    out = r.stdout
    try:
        d = json.loads(out)
    except json.JSONDecodeError:
        raise SystemExit(f"not JSON: {out[:500]} | curl exit {r.returncode}: {r.stderr.strip()[:300]}")
    if "data" not in d:
        raise SystemExit(f"API error: {json.dumps(d)[:800]}")
    item = d["data"][0]
    if item.get("b64_json"):
        raw = base64.b64decode(item["b64_json"])
    else:
        raw = subprocess.run(["curl", "-s", "-m", "120", item["url"]], capture_output=True).stdout
    print("usage:", json.dumps(d.get("usage")))
    return Image.open(__import__("io").BytesIO(raw)).convert("RGB")


def detail_transfer(out, src, sigma):
    """Model output's low frequencies x the sent photo's high-frequency ratio (linear light)."""
    import cv2

    lin = lambda a: (a.astype(np.float32) / 255) ** 2.2  # noqa: E731
    o, sr = lin(out), lin(src)
    hi = np.clip(sr / np.maximum(cv2.GaussianBlur(sr, (0, 0), sigma), 1e-4), 0.85, 1.18)
    # texture only: no transfer across structure edges of the sent photo (old nostrils, outline),
    # which would not match the model's new shape
    g = cv2.GaussianBlur(sr.mean(2), (0, 0), 2 * sigma)
    edge = np.hypot(cv2.Sobel(g, cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1)) * sigma / np.maximum(g, 1e-3)
    w = (1 - np.clip((edge - 0.04) / 0.08, 0, 1))[..., None]
    hi = 1 + w * (hi - 1)
    res = cv2.GaussianBlur(o, (0, 0), sigma) * hi
    return (np.clip(res, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8)


def main(d, view, mode, model, quality=None):
    orig, tpl = load(d, view)
    x0, y0, side, diff = crop_box(orig, tpl, d, view)
    src = orig if mode in SEND_ORIG else tpl
    crop = Image.fromarray(src[y0:y0 + side, x0:x0 + side]).resize((CROP, CROP), Image.LANCZOS)
    m = mask_for(diff, (x0, y0, side)).resize((CROP, CROP), Image.BILINEAR)
    tmp = tempfile.mkdtemp()
    ip, mp_ = os.path.join(tmp, "image.png"), os.path.join(tmp, "mask.png")
    crop.save(ip)
    rgba = crop.convert("RGBA")
    a = 255 - np.asarray(m)  # OpenAI convention: transparent = may be edited
    rgba.putalpha(Image.fromarray(a.astype(np.uint8)))
    rgba.save(mp_)
    xp = None
    if EXTRA:
        ex = np.asarray(Image.open(os.path.join(d, EXTRA.format(view=view))).convert("RGB"))
        xp = os.path.join(tmp, "extra.png")
        Image.fromarray(ex[y0:y0 + side, x0:x0 + side]).resize((EXTRA_SIZE, EXTRA_SIZE), Image.LANCZOS).save(xp)
    name = f"ai_{view}_{mode}{os.environ.get('NICE_TAG', '')}_{model.replace('/', '_')}.png"
    raw_path = os.path.join(d, "raw_" + name)
    if os.environ.get("NICE_REUSE") and os.path.exists(raw_path):  # recomposite without a new call
        out = Image.open(raw_path).convert("RGB")
    else:
        out = call(model, ip, mp_, PROMPTS[mode], quality, xp).resize((side, side), Image.LANCZOS)
        out.save(raw_path)
    out = Image.fromarray(align(np.asarray(out), src[y0:y0 + side, x0:x0 + side], np.asarray(mask_for(diff, (x0, y0, side)))))
    if DETAIL > 0:
        out = Image.fromarray(detail_transfer(np.asarray(out), src[y0:y0 + side, x0:x0 + side], DETAIL * side))
        name = name.replace(".png", "+dt.png")
    # composite onto the ORIGINAL only inside the feathered mask
    feather = np.asarray(mask_for(diff, (x0, y0, side)).filter(ImageFilter.GaussianBlur(side * 0.015))).astype(float)[..., None] / 255
    res = orig.copy().astype(float)
    region = res[y0:y0 + side, x0:x0 + side]
    res[y0:y0 + side, x0:x0 + side] = region * (1 - feather) + np.asarray(out).astype(float) * feather
    Image.fromarray(res.clip(0, 255).astype(np.uint8)).save(os.path.join(d, name))
    # sheet: original | template | every AI result so far (crops)
    tiles = [orig, tpl] + [np.asarray(Image.open(os.path.join(d, f)).convert("RGB"))
                           for f in sorted(os.listdir(d)) if f.startswith(f"ai_{view}_")]
    sheet = np.hstack([t[y0:y0 + side, x0:x0 + side] for t in tiles])
    Image.fromarray(sheet).save(os.path.join(d, f"sheet_{view}.png"))
    print("saved", name, "| sheet order: original, template, then",
          [f for f in sorted(os.listdir(d)) if f.startswith(f"ai_{view}_")])


if __name__ == "__main__":
    main(*sys.argv[1:])

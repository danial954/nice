# Deformation lab (off-device)

Look at the deformation on real photos without a phone. Photos and landmark files stay
**outside** the repository (no face image is committed).

```bash
python3 -m venv /tmp/labenv && /tmp/labenv/bin/pip install mediapipe numpy pillow
# 1. Landmarks of on-screen (mirrored) screenshots, in FaceTracker's convention:
/tmp/labenv/bin/python -I tools/lab/landmarks.py face/engine/src/main/assets/face_landmarker.task <dir> <dir>/front.jpg ...
# 2. Run the real engine + rhinoplasty on them (writes <dir>/<name>__<scenario>.mesh):
./gradlew :face:engine:testDebugUnitTest --tests '*DeformationLab*' -PniceLab=<dir> --rerun --max-workers=1
# 3. Render contact sheets <dir>/sheet_<name>.png:
/tmp/labenv/bin/python -I tools/lab/render.py <dir>
```

MediaPipe on Linux needs `libgles2` and `libegl1`. The test log prints, per scenario, flipped
triangles, the stretch range and the fold-guard scale.

## Capture lab (phase B)

Runs the real guided-capture rules (`:face:capture`) on still photos: pose, view, framing,
iris distance, light, sharpness, expression and the issues the app would show.

```bash
# 1. Landmarks + blendshapes of camera stills (un-mirrored, EXIF-rotated):
python -I tools/lab/capture_landmarks.py face/engine/src/main/assets/face_landmarker.task <dir> <photos>/*.jpg
# 2. Optional: photo folder and the camera's 35 mm-equivalent focal length, for light/sharpness/distance:
echo "<photos>|24" > <dir>/photos.txt
# 3. Report:
./gradlew :face:capture:test --tests '*CaptureLab*' -PniceLab=<dir> --rerun
```

## Landmark accuracy lab (phase C)

Hand marks vs. MediaPipe (MP), MediaPipe on a head crop (MPC) and the silhouette refinement
(SIL). Photos: `Nice-samples/phase-c/<set>/{front,oblique-*,profile-*}*.jpg`; everything the lab
writes goes to `Nice-samples/phase-c/_lab/` (never into git).

```bash
py -m venv %USERPROFILE%/nice-labenv && %USERPROFILE%/nice-labenv/Scripts/pip install mediapipe numpy pillow opencv-python-headless
# 1. Hand marks: open tools/lab/accuracy/mark.html in Chrome, pick the phase-c folder, click the
#    points (writes _lab/marks.json; without folder write access it downloads marks.json).
# 2. Predictions + overlays (downloads the 250 KB Selfie Segmenter model once):
python -I tools/lab/accuracy/detect.py ../Nice-samples/phase-c
# 3. Report:
python -I tools/lab/accuracy/evaluate.py ../Nice-samples/phase-c --out tools/lab/accuracy/reports/<date>.md
```

## Nose template + re-shading lab (phase C2)

The reference implementation of the app's template method (`tools/lab/nose_relight/`). The
Kotlin port must match it; outputs go to `Nice-samples/phase-c/_lab/` (never into git).

```bash
# 1. Template: Blender 4.x + MPFB extension, three steps (see the docstring of mpfb_template.py):
#    STAGE="render" in Blender -> landmarks in the lab venv -> STAGE="export" in Blender
python -I tools/lab/nose_relight/mpfb_template.py landmarks %TEMP%/nose
# 2. App asset (template space, visible surface only, landmark flags):
python -I tools/lab/nose_relight/template_asset.py %TEMP%/nose/mpfb_face.npz
# 3. Styles on the owner's photos (front: landmarks + RBF; profile: outline match):
python -I tools/lab/nose_relight/relight3d.py face/engine/src/main/assets/nose_template.bin <front.jpg> <out_dir>
python -I tools/lab/nose_relight/relight_profile.py face/engine/src/main/assets/nose_template.bin <profile.jpg> <out_dir>
```

`nose_styles.py` holds the style deformations (template space); `NICE_DEBUG=1` makes
`relight3d.py` write the shading-ratio and normal maps.

Port check (lab vs the app's Kotlin, steps in the docstring of `port_check.py`): the lab with
`NICE_PRESETS` (the app's presets) and `NICE_EXPORT=<dir>` writes the inputs and its results,
`TemplateRelightLab` (`-PniceLab=<dir>`) the Kotlin results, `port_check.py <dir>` compares them.

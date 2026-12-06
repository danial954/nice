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

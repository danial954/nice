"""Writes Face Landmarker points of a (mirrored, on-screen) image in FaceTracker's convention:
the camera frame is the un-mirrored image, x is mirrored back to display pixels, z = z * width."""
import sys
import mediapipe as mp
from mediapipe.tasks.python import vision, BaseOptions

model, out_dir, *images = sys.argv[1:]
opts = vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=model), num_faces=1)
with vision.FaceLandmarker.create_from_options(opts) as det:
    for path in images:
        import numpy as np
        from PIL import Image
        raw = np.ascontiguousarray(np.asarray(Image.open(path).convert('RGB'))[:, ::-1])  # camera view
        img = mp.Image(image_format=mp.ImageFormat.SRGB, data=raw)
        res = det.detect(img)
        if not res.face_landmarks:
            print("no face", path); continue
        w, h = img.width, img.height
        name = path.rsplit('/', 1)[-1].rsplit('.', 1)[0]
        with open(f"{out_dir}/{name}.txt", "w") as f:
            f.write(f"{w} {h}\n")
            for lm in res.face_landmarks[0]:
                f.write(f"{(1 - lm.x) * w} {lm.y * h} {lm.z * w}\n")
        print(name, len(res.face_landmarks[0]))

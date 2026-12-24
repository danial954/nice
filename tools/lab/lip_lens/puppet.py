"""A moving test face for the lip lens: a still synthetic face turned, tilted and made to open its mouth.

Usage:  python -I tools/lab/lip_lens/puppet.py <face png> <out .mjpeg> [<frames>] [still] [dim] [talk] [up<degrees>] [turn<degrees>]
Chrome plays the file as its camera (--use-file-for-fake-video-capture). <out>.json holds the true mouth opening and turn per frame.
"still" keeps the face at rest with camera noise only: whatever then moves in the output is jitter made by the lens.
"dim" is a badly lit room: a quarter of the light, twice the noise.
"talk" is a nearly still head that speaks quickly (first 60 frames), then only parts its lips a little (the rest), under a light that pulses
like a phone camera's exposure; <out>.json then also holds where every lip point truly is.
"turn30" only turns the head, 30 degrees to one side and then to the other; made from a three-quarter photo it reaches the full profile.
"up15" keeps the face still but raised by 15 degrees, as when the phone is held low.
"""
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "reality_check")]

import cv2  # noqa: E402
import numpy as np  # noqa: E402
from mediapipe.tasks.python import BaseOptions, vision  # noqa: E402
from PIL import Image  # noqa: E402

import build_patch as B  # noqa: E402
import compare_front as F  # noqa: E402

W, H = 720, 1280


def render(job):
    src, out, frames, still, dim, talk, lift, swing, part = job
    img = np.ascontiguousarray(np.asarray(Image.open(src).convert("RGB")))
    det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=F.MODEL)))
    import mediapipe as mp
    lm = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=img)).face_landmarks[0]
    P = np.array([[q.x * img.shape[1], q.y * img.shape[0], q.z * img.shape[1]] for q in lm])[:468]
    T = B.load()[1].astype(int)
    c = P[[33, 263, 152]].mean(0) + [0, 0, 90]
    s = 330 / np.linalg.norm(P[33, :2] - P[263, :2])  # outer eye corners 330 px apart: an arm's-length selfie
    lower = [i for r in B.LOWER for i in r[1:-1]]
    y_lip, y_chin = P[14, 1], P[152, 1]
    jaw = np.zeros(468)
    for i, (x, y, _) in enumerate(P):
        side = np.exp(-((x - P[14, 0]) / (0.55 * np.linalg.norm(P[61, :2] - P[291, :2]))) ** 2)
        if i in lower:
            jaw[i] = side
        elif y > y_lip:
            jaw[i] = 0.9 * np.exp(-((x - P[14, 0]) / (0.3 * (P[454, 0] - P[234, 0]))) ** 2)
    hole = {i for r in (B.UPPER[3], B.LOWER[3]) for i in r}
    rng = np.random.default_rng(5)
    noise = [rng.normal(0, 3.0, (H, W, 1)).astype(np.float32) + rng.normal(0, 1.5, (H, W, 3)).astype(np.float32) for _ in range(7)]
    truth, data = [], []
    for k in part:
        t = 0 if still else 2 * np.pi * k / frames
        yaw, pitch, roll = np.radians([26 * np.sin(t), 7 * np.sin(2 * t), 5 * np.sin(t + 1)])
        gap = 0 if still else max(0.0, np.sin(3 * t)) * 0.30 * np.linalg.norm(P[61, :2] - P[291, :2])
        if talk:
            yaw, pitch, roll = np.radians([5 * np.sin(t), 2 * np.sin(2 * t), 1.5 * np.sin(t + 1)])
            wide = np.linalg.norm(P[61, :2] - P[291, :2])  # speech: four openings a second, then a mouth that opens by a millimetre or two
            gap = wide * (0.20 * max(0.0, np.sin(2 * np.pi * 4 * k / 30)) if k < 60 else 0.03 + 0.03 * np.sin(2 * np.pi * 1.3 * k / 30))
        if swing:
            yaw, pitch, roll, gap = np.radians(swing * np.sin(t)), 0.0, 0.0, 0.0
        if lift:
            yaw, pitch, roll = np.radians([0, -lift, 0])
        Q = P.copy()
        Q[:, 1] += jaw * gap
        Ry = np.array([[np.cos(yaw), 0, np.sin(yaw)], [0, 1, 0], [-np.sin(yaw), 0, np.cos(yaw)]])
        Rx = np.array([[1, 0, 0], [0, np.cos(pitch), -np.sin(pitch)], [0, np.sin(pitch), np.cos(pitch)]])
        Rz = np.array([[np.cos(roll), -np.sin(roll), 0], [np.sin(roll), np.cos(roll), 0], [0, 0, 1]])
        shift = np.array([W / 2 + (0 if still else 30 * np.sin(t)), H * 0.42 + (0 if still else 18 * np.cos(2 * t))])
        q3 = (Q - c) @ (Rz @ Rx @ Ry).T * s
        q = q3[:, :2] + shift
        A = np.float32(np.column_stack([Rz[:2, :2] * s, shift - Rz[:2, :2] @ c[:2] * s]))
        im = cv2.warpAffine(img, A, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        if not still or lift:
            for tri in T[np.argsort(-q3[T][:, :, 2].mean(1))]:
                if len(hole & set(tri.tolist())) == 3 and gap > 0:
                    continue
                a, b = P[tri, :2].astype(np.float32), q[tri].astype(np.float32)
                turn = lambda v: (v[1, 0] - v[0, 0]) * (v[2, 1] - v[0, 1]) - (v[1, 1] - v[0, 1]) * (v[2, 0] - v[0, 0])
                if turn(a) * turn(b) <= 0:
                    continue
                x0, y0 = np.maximum(np.floor(b.min(0)).astype(int) - 1, 0)
                x1, y1 = np.minimum(np.ceil(b.max(0)).astype(int) + 2, [W, H])
                if x1 <= x0 or y1 <= y0:
                    continue
                m = cv2.getAffineTransform(a, b - np.float32([x0, y0]))
                piece = cv2.warpAffine(img, m, (int(x1 - x0), int(y1 - y0)), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
                mask = np.zeros(piece.shape[:2], np.uint8)
                cv2.fillConvexPoly(mask, np.round((b - [x0, y0]) * 16).astype(np.int32), 1, cv2.LINE_8, 4)
                mask = cv2.dilate(mask, np.ones((2, 2), np.uint8))
                im[y0:y1, x0:x1][mask > 0] = piece[mask > 0]
            if gap > 1:
                up, lo = q[B.UPPER[3]], q[B.LOWER[3]]
                cv2.fillPoly(im, [np.vstack([up, lo[::-1]]).astype(np.int32)], (58, 22, 22), cv2.LINE_AA)
                cv2.fillPoly(im, [np.vstack([up, (up + (lo - up) * 0.42)[::-1]]).astype(np.int32)], (222, 212, 200), cv2.LINE_AA)
        light = 1 if still else 0.8 * (1 + 0.03 * np.sin(2 * np.pi * 1.7 * k / 30)) if talk else 1 + 0.12 * np.sin(2 * t)
        im = np.clip(im * light * (0.28 if dim else 1) + noise[k % 7] * (2.2 if dim else 1.6 if talk else 1), 0, 255).astype(np.uint8)
        data.append(cv2.imencode(".jpg", im[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 92])[1].tobytes())
        truth.append({"gap": round(float(gap * s), 1), "yaw": round(float(np.degrees(yaw)), 1),
                      **({"lips": [[[round(float(v), 1) for v in q[i]] for i in ring] for ring in (B.UPPER[3], B.UPPER[0], B.LOWER[3], B.LOWER[0])]} if talk else {})})
        if k in (0, frames // 6, frames // 4, frames * 5 // 6):
            Image.fromarray(im).resize((360, 640)).save("%s.%03d.jpg" % (out, k))
    return data, truth


def main():
    src, out = sys.argv[1:3]
    frames = int(sys.argv[3]) if len(sys.argv) > 3 else 150
    still, dim, talk = (n in sys.argv for n in ("still", "dim", "talk"))
    lift = next((float(a[2:]) for a in sys.argv[3:] if a.startswith("up")), 0)
    swing = next((float(a[4:]) for a in sys.argv[3:] if a.startswith("turn")), 0)
    parts = [p.tolist() for p in np.array_split(np.arange(frames), 1 if still else 4)]
    with ProcessPoolExecutor(len(parts)) as ex:
        done = list(ex.map(render, [(src, out, frames, still, dim, talk, lift, swing, p) for p in parts]))
    with open(out, "wb") as fh:
        for data, _ in done:
            fh.writelines(data)
    json.dump([t for _, truth in done for t in truth], open(out + ".json", "w"))
    print("frames", frames, "bytes", os.path.getsize(out))


if __name__ == "__main__":
    main()

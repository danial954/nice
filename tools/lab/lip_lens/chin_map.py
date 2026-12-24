"""Draws the forms of chin_check.mjs or cheek_check.mjs like a face scanner's report: change in mm from the front and from the side, and the profile line.

Usage:  python -I tools/lab/lip_lens/chin_map.py <.json of chin_check or cheek_check> <out .png>
"""
import json
import sys

import cv2
import numpy as np


def main():
    d = json.load(open(sys.argv[1]))
    X, N, T, M = np.array(d["X"]), np.array(d["N"]), np.array(d["T"]), np.array(d["marks"]).reshape(-1, 3)
    most = np.abs(np.array(list(d["forms"].values()))).sum((0, 2))
    top = -5 if X[most.argmax(), 1] < -5 else 3  # upper edge of the drawing, cm: chin or cheeks
    rows = []
    for name, D in d["forms"].items():
        D = np.array(D)
        mm = (D * N).sum(1) * 10
        cells = []
        for deg in (0, 45):
            a = np.radians(deg)
            R = np.array([[np.cos(a), 0, -np.sin(a)], [0, 1, 0], [np.sin(a), 0, np.cos(a)]])
            Q, im = (X + D) @ R.T, np.zeros((300, 420, 3), np.uint8)
            q = np.column_stack([210 + Q[:, 0] * 30, 30 - (Q[:, 1] - top) * 40]).astype(np.int32)
            for t in T[np.argsort(Q[T][:, :, 2].mean(1))]:
                v = float(np.clip(mm[t].mean() / 10 + 0.5, 0, 1)) if mm[t].mean() >= 0.15 else 0.5
                col = cv2.applyColorMap(np.uint8([[int(v * 255)]]), cv2.COLORMAP_JET)[0, 0] if v > 0.5 else np.array([190, 190, 190])
                cv2.fillConvexPoly(im, q[t], (col * (0.55 + 0.45 * abs((N[t].mean(0) @ R.T)[2]))).tolist())
            cells.append(im)
        im = np.zeros((300, 300, 3), np.uint8)
        mid_x = np.abs(X[:, 0]) < 0.02
        for P, col in ((X, (150, 150, 150)), (X + D, (90, 200, 255))):
            p = P[mid_x][np.argsort(-X[mid_x][:, 1] - 0.3 * (4 - X[mid_x][:, 2]).clip(0) * -1)]
            cv2.polylines(im, [np.column_stack([60 + (p[:, 2] - 1) * 40, 30 - (p[:, 1] - top) * 40]).astype(np.int32)], False, col, 2, cv2.LINE_AA)
        cells.append(im)
        row = np.hstack(cells)
        cv2.putText(row, name, (8, 22), 0, 0.6, (255, 255, 255), 1, cv2.LINE_AA)
        rows.append(row)
    cv2.imwrite(sys.argv[2], np.vstack([np.hstack(rows[i:i + 2]) for i in range(0, len(rows), 2)]))


if __name__ == "__main__":
    main()

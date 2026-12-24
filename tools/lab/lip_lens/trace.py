"""How far the lens falls behind a talking mouth, and how much the drawn lip blinks.

Usage:  python -I tools/lab/lip_lens/trace.py <truth .json of puppet.py talk> <output of run_page.mjs with bench truth> ...
lag: the delay (ms) at which the lens' mouth opening fits the true one best; err: what is left at no delay, pixels.
blink: change of brightness from one frame to the next that is gone again in the one after, percent; "cam" is the same in the camera picture.
"""
import json
import sys

import numpy as np

truth = json.load(open(sys.argv[1]))
Y = np.array([[t["lips"][r][5][1] for r in (1, 0, 2, 3)] for t in truth])  # landmarks 0, 13, 14, 17
LUMA = np.array([0.299, 0.587, 0.114])
for path in sys.argv[2:]:
    for line in open(path, encoding="utf-8"):
        if '"trace"' not in line:
            continue
        label, data = line.split(" {", 1)
        rows = json.loads("{" + data)["trace"]
        k = np.array([r["k"] for r in rows if r["marks"]])
        M = np.array([r["marks"] for r in rows if r["marks"]])
        talk = (k > 6) & (k < 58)
        gap, t = M[:, 2] - M[:, 1], np.arange(len(Y))
        best = min(((lambda A, g: (np.sqrt(np.mean((A @ np.linalg.lstsq(A, g, rcond=None)[0] - g) ** 2)), d, np.linalg.lstsq(A, g, rcond=None)[0][0]))(
            np.column_stack([np.interp(k[talk] - d, t, Y[:, 2] - Y[:, 1]), np.ones(talk.sum())]), gap[talk]) for d in np.arange(-1, 4, 0.05)))
        off = np.median((M - Y[k])[k > 64], axis=0)
        err = np.abs(M - Y[k] - off)[talk].mean(axis=0)
        print(f"{label:28s} lag {best[1] * 1000 / 30:5.0f} ms  opening x{best[2]:.2f}  err 0/13/14/17 " + " ".join(f"{e:4.1f}" for e in err), end="  ")
        for name, part in (("talk", (6, 58)), ("rest", (66, 131))):
            use = [r for r in rows if part[0] <= r["k"] <= part[1]]
            for src in ("out", "in"):
                v = np.array([r[src] for r in use]) @ LUMA
                d = 100 * np.abs(v[1:-1] - (v[:-2] + v[2:]) / 2) / v.mean(axis=0)
                print(f"| {name} {'blink' if src == 'out' else 'cam'} " + " ".join(f"{x:4.1f}" for x in np.percentile(d, 90, axis=0)), end=" ")
        for name, part in (("talk", (6, 58)), ("rest", (66, 131))):
            G = np.array([r["grid"] for r in rows if part[0] <= r["k"] <= part[1]])  # frame, drawn / camera, place
            d = 100 * np.abs(G[1:-1] - (G[:-2] + G[2:]) / 2) / G.mean(axis=0)
            print(f"| all over, {name}: drawn {d[:, 0].mean():.2f} worst places {np.percentile(d[:, 0], 98):.1f}, camera {d[:, 1].mean():.2f} {np.percentile(d[:, 1], 98):.1f}", end=" ")
        print()

"""Works out the exact answer of every pair once, before a graphics card is rented, and packs all pairs in a few files.

python pack.py <pairs dir> <packed dir> [--workers 3]

before.npy, after.npy: n x 3 x 256 x 256, 0 to 255; want.npy: n x 8 x 128 x 128, the output the network should give (units
of model.show); heads.json: the head of every pair."""
import argparse
import json
import multiprocessing
import pathlib
import sys

import cv2
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import answer as A  # noqa: E402


def wanted(before, after, at, seen):
    """The answer in the units of the lens: shift in halves of the square, light in powers of two."""
    t = A.targets(before, after, at.astype(np.float32), seen)
    return np.dstack([t["shift"] / (before.shape[0] / 2), t["light"] / np.log(2), t["share"] * 0, t["paint"], t["share"]])


def one(f):
    cv2.setNumThreads(1)
    z = np.load(f)
    a, b = (cv2.imread(str(f.with_name(f"{f.stem}_{k}.png")))[:, :, ::-1] for k in ("before", "after"))
    want = wanted(a.astype(np.float32) / 255, b.astype(np.float32) / 255, z["at"], z["seen"])
    return a.transpose(2, 0, 1), b.transpose(2, 0, 1), want.transpose(2, 0, 1).astype(np.float16), json.loads(str(z["info"]))["head"]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("pairs")
    p.add_argument("out")
    p.add_argument("--workers", type=int, default=3)
    o = p.parse_args()
    files = sorted(pathlib.Path(o.pairs).glob("*.npz"), key=lambda f: int(f.stem))
    out = pathlib.Path(o.out)
    out.mkdir(parents=True, exist_ok=True)
    heads, store = [], None
    with multiprocessing.Pool(o.workers) as pool:
        for i, (*parts, head) in enumerate(pool.imap(one, files, 8)):
            if store is None:
                store = [np.lib.format.open_memmap(out / f"{k}.npy", "w+", v.dtype, (len(files), *v.shape)) for k, v in zip(("before", "after", "want"), parts)]
            for s, v in zip(store, parts):
                s[i] = v
            heads.append(head)
    for s in store:
        s.flush()
    (out / "heads.json").write_text(json.dumps(heads))
    print(len(heads), "pairs packed")


if __name__ == "__main__":
    main()

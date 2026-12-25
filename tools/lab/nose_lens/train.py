"""Trains the nose network on pairs of pair.py. Meant for a rented graphics card, never for the laptop.

python train.py <pairs dir> <out dir> [--size L] [--steps 60000] [--batch 32]
python train.py <pairs dir> <out dir> --try       a few steps on the processor, to see that everything fits together

The loss compares the picture the lens would draw with the true "after" picture, and early on also the shift and light
with the exact ones, because a shift is hard to find from pictures alone. One pair in twenty is kept back for judging, by
head: a face used for judging is never used for training."""
import argparse
import json
import pathlib
import time

import cv2
import numpy as np
import torch
from torch.nn import functional as F
from torch.utils.data import DataLoader, Dataset

import answer as A
from model import SIZES, NoseNet, export, show

JUDGES = ("m_slim", "w_long")  # heads kept back


class Pairs(Dataset):
    def __init__(self, folder, side, judge):
        self.side, self.judge, self.files = side, judge, []
        for f in sorted(pathlib.Path(folder).glob("*.npz")):
            head = json.loads(str(np.load(f)["info"]))["head"]
            if (head in JUDGES) == judge:
                self.files.append(f)

    def __len__(self):
        return len(self.files)

    def __getitem__(self, i):
        f = self.files[i]
        z = np.load(f)
        read = lambda k: cv2.imread(str(f.with_name(f"{f.stem}_{k}.png")))[:, :, ::-1].astype(np.float32) / 255
        a, b = read("before"), read("after")
        n = a.shape[0]
        t = A.targets(a, b, z["at"].astype(np.float32), z["seen"])
        want = np.dstack([t["shift"] / (n / 2), t["light"] / np.log(2), t["share"] * 0, t["paint"], t["share"]]).astype(np.float32)
        if not self.judge:
            a, b, want = vary(a, b, want, np.random.default_rng())
        size = lambda v, s: v if v.shape[0] == s else cv2.resize(v, (s, s), interpolation=cv2.INTER_AREA)
        chw = lambda v: torch.from_numpy(np.ascontiguousarray(v.transpose(2, 0, 1)))
        return chw(size(a, self.side)), chw(size(b, self.side)), chw(size(want, self.side // 2))


def vary(a, b, want, rng):
    """The same change to both pictures: mirrored, other colours and brightness; noise and blur of a camera. The mirrored
    answer moves the other way."""
    if rng.random() < 0.5:
        a, b, want = a[:, ::-1], b[:, ::-1], want[:, ::-1].copy()
        want[..., 0] *= -1
    gain, power = rng.uniform(0.8, 1.2, 3) * rng.uniform(0.75, 1.2), rng.uniform(0.8, 1.25)
    tone = lambda v: np.clip(np.power(np.clip(v, 0, 1), power) * gain, 0, 1).astype(np.float32)
    a, b, want = tone(a), tone(b), want.copy()
    want[..., 2] *= power
    want[..., 4:7] = tone(want[..., 4:7])
    if rng.random() < 0.5:
        s = rng.uniform(0.3, 1.1)
        a, b = cv2.GaussianBlur(a, (0, 0), s), cv2.GaussianBlur(b, (0, 0), s)
    a = np.clip(a + rng.normal(0, rng.uniform(0, 0.02), a.shape), 0, 1).astype(np.float32)
    return a, b, want


def loss(before, after, want, got, exact):
    """exact: how much the exact answer counts (falls during training)."""
    drawn = show(before, got)
    nose = F.interpolate((want[:, :2].norm(dim=1, keepdim=True) > 0.004).float(), size=before.shape[2:]) * 4 + 0.5
    edge = lambda v: torch.cat([(v[..., 1:, :-1] - v[..., :-1, :-1]), (v[..., :-1, 1:] - v[..., :-1, :-1])], 1)
    picture = ((drawn - after).abs() * nose).mean() + 2 * ((edge(drawn) - edge(after)).abs() * nose[..., 1:, 1:]).mean()
    near = nose[..., ::2, ::2]
    answer = (((got[:, :2] - want[:, :2]).abs() * 20 + (got[:, 2:3] - want[:, 2:3]).abs()) * near).mean() + ((got[:, 7:8] - want[:, 7:8]).abs() * near).mean()
    # paint is for hidden skin only: using it elsewhere would replace real skin by made-up skin
    extra = (got[:, 7:8].clamp(0, 1) * (1 - want[:, 7:8])).mean()
    return picture + exact * answer + 0.5 * extra, picture


@torch.no_grad()
def judge(net, loader, where):
    """Mean error on the nose, out of 255: of the untouched picture, of the network."""
    net.eval()
    left, done, n = 0.0, 0.0, 0
    for a, b, want in loader:
        a, b, want = a.to(where), b.to(where), want.to(where)
        on = F.interpolate((want[:, :2].norm(dim=1, keepdim=True) > 0.004).float(), size=a.shape[2:])
        err = lambda v: float((((v - b).abs().mean(1, keepdim=True) * on).sum((1, 2, 3)) / on.sum((1, 2, 3)).clamp(min=1)).sum()) * 255
        left, done, n = left + err(a), done + err(show(a, net(a)).clamp(0, 1)), n + len(a)
    net.train()
    return left / max(n, 1), done / max(n, 1)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("pairs")
    p.add_argument("out")
    p.add_argument("--size", default="L", choices=SIZES)
    p.add_argument("--steps", type=int, default=60000)
    p.add_argument("--batch", type=int, default=32)
    p.add_argument("--workers", type=int, default=12)
    p.add_argument("--try", dest="small", action="store_true")
    o = p.parse_args()
    if o.small:
        o.steps, o.batch, o.workers, where = 3, 2, 0, "cpu"
    elif torch.cuda.is_available():
        where = "cuda"
    else:
        raise SystemExit("no graphics card: train on the server, or use --try")
    out = pathlib.Path(o.out)
    out.mkdir(parents=True, exist_ok=True)
    net = NoseNet(o.size).to(where)
    train, held = Pairs(o.pairs, net.side, False), Pairs(o.pairs, net.side, True)
    print(len(train), "pairs,", len(held), "kept back,", sum(q.numel() for q in net.parameters()), "weights", flush=True)
    load = DataLoader(train, o.batch, shuffle=True, num_workers=o.workers, drop_last=len(train) >= o.batch, persistent_workers=o.workers > 0)
    test = DataLoader(held, o.batch, num_workers=o.workers)
    best = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=1e-4)
    rate = torch.optim.lr_scheduler.OneCycleLR(best, 2e-3, total_steps=max(o.steps, 4), pct_start=0.1)
    kept = {k: v.detach().clone() for k, v in net.state_dict().items()}  # slow average: steadier than the last step
    step, start, least = 0, time.time(), 1e9
    while step < o.steps:
        for a, b, want in load:
            a, b, want = a.to(where), b.to(where), want.to(where)
            with torch.autocast(where, torch.bfloat16, enabled=where == "cuda"):
                got = net(a)
            value, picture = loss(a, b, want, got.float(), max(0.1, 1 - 2 * step / o.steps))
            best.zero_grad(set_to_none=True)
            value.backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0)
            best.step()
            rate.step()
            keep = min(0.999, (step + 1) / (step + 10))
            for k, v in net.state_dict().items():
                kept[k].lerp_(v, 1 - keep)
            step += 1
            if step % 200 == 0 or o.small:
                print(f"{step} loss {value.item():.4f} picture {picture.item():.4f} {time.time() - start:.0f} s", flush=True)
            if (step % 2000 == 0 or step >= o.steps) and len(held):
                slow = NoseNet(o.size).to(where)
                slow.load_state_dict(kept)
                left, done = judge(slow, test, where)
                print(f"{step} kept-back faces: error {left:.2f} untouched, {done:.2f} network", flush=True)
                if done < least:
                    least = done
                    torch.save(kept, out / "best.pt")
                    export(slow).tofile(out / "best.bin")
            if step >= o.steps:
                break


if __name__ == "__main__":
    main()

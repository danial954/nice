"""Trains the nose network on pairs packed by pack.py. Meant for a rented graphics card, never for the laptop.

python train.py <packed dir> <out dir> [--size L] [--steps 60000] [--batch 32] [--hours 8]
python train.py <packed dir> <out dir> --try       a few steps on the processor, to see that everything fits together

All pairs lie in the memory of the graphics card (about 2 GB for 3000), so nothing waits for the processor. Run it again
with the same out dir to go on after an interruption. The loss compares the picture the lens would draw with the true
"after" picture, and early on also the shift and light with the exact ones, because a shift is hard to find from pictures
alone. Two heads are kept back for judging: a face used for judging is never used for training."""
import argparse
import json
import pathlib
import time

import cv2
import numpy as np
import torch
from torch.nn import functional as F

from model import SIZES, NoseNet, export, show

JUDGES = ("m_slim", "w_long")  # heads kept back


class Pairs:
    def __init__(self, folder, side, judge, where, most=None):
        folder = pathlib.Path(folder)
        at = [i for i, h in enumerate(json.loads((folder / "heads.json").read_text())) if (h in JUDGES) == judge][:most]
        self.side = side
        self.before, self.after, self.want = (torch.from_numpy(np.load(folder / f"{k}.npy", mmap_mode="r")[at]).to(where) for k in ("before", "after", "want"))

    def __len__(self):
        return len(self.want)

    def take(self, at, change=False):
        a, b, want = self.before[at].float() / 255, self.after[at].float() / 255, self.want[at].float()
        if change:
            a, b, want = vary(a, b, want)
        size = lambda v, s: v if v.shape[-1] == s else F.interpolate(v, size=(s, s), mode="area")
        return size(a, self.side), size(b, self.side), size(want, self.side // 2)


def vary(a, b, want):
    """The same change to both pictures of a pair, another one for every pair: mirrored, other colours and brightness; noise
    and blur of a camera (the noise only on the picture the network sees). The mirrored answer moves the other way."""
    n = len(a)
    draw = lambda lo, hi, c=1: torch.rand(n, c, 1, 1, device=a.device) * (hi - lo) + lo
    flip = draw(0, 1) < 0.5
    turn = lambda v: torch.where(flip, v.flip(-1), v)
    a, b, want = turn(a), turn(b), turn(want)
    gain, power = draw(0.8, 1.2, 3) * draw(0.75, 1.2), draw(0.8, 1.25)
    tone = lambda v: (v.clamp(1e-6, 1) ** power * gain).clamp(0, 1)
    side = torch.where(flip, -1.0, 1.0)
    want = torch.cat([want[:, :1] * side, want[:, 1:2], want[:, 2:3] * power, want[:, 3:4], tone(want[:, 4:7]), want[:, 7:]], 1)
    s = torch.where(draw(0, 1) < 0.5, draw(0.3, 1.1), torch.full_like(gain[:, :1], 0.05))
    a, b = blur(tone(a), s), blur(tone(b), s)
    return (a + torch.randn_like(a) * draw(0, 0.02)).clamp(0, 1), b, want


def blur(v, s, reach=3):
    """Gauss blur with a width (pixels) of its own for every picture."""
    n, c, h, w = v.shape
    k = torch.exp(-torch.arange(-reach, reach + 1, device=v.device).float() ** 2 / (2 * s.view(n, 1) ** 2))
    k = (k / k.sum(1, keepdim=True)).repeat_interleave(c, 0)
    v = F.pad(v, (reach,) * 4, mode="replicate").reshape(1, n * c, h + 2 * reach, w + 2 * reach)
    return F.conv2d(F.conv2d(v, k[:, None, None], groups=n * c), k[:, None, :, None], groups=n * c).view(n, c, h, w)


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
def judge(net, held, batch):
    """Mean error on the nose, out of 255: of the untouched picture, of the network."""
    net.eval()
    left, done = 0.0, 0.0
    for at in torch.arange(len(held), device=held.want.device).split(batch):
        a, b, want = held.take(at)
        on = F.interpolate((want[:, :2].norm(dim=1, keepdim=True) > 0.004).float(), size=a.shape[2:])
        err = lambda v: float((((v - b).abs().mean(1, keepdim=True) * on).sum((1, 2, 3)) / on.sum((1, 2, 3)).clamp(min=1)).sum()) * 255
        left, done = left + err(a), done + err(show(a, net(a)).clamp(0, 1))
    net.train()
    return left / len(held), done / len(held)


@torch.no_grad()
def sheet(net, held, path, count=12):
    """Kept-back faces: before, what the lens would show, the true operated nose."""
    a, b, _ = held.take(torch.linspace(0, len(held) - 1, min(count, len(held)), device=held.want.device).long())
    v = torch.cat([a, show(a, net(a)).clamp(0, 1), b], 2).permute(0, 2, 3, 1).cpu().numpy()
    cv2.imwrite(str(path), (np.hstack(list(v))[:, :, ::-1] * 255).astype(np.uint8))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("pairs")
    p.add_argument("out")
    p.add_argument("--size", default="L", choices=SIZES)
    p.add_argument("--steps", type=int, default=60000)
    p.add_argument("--batch", type=int, default=32)
    p.add_argument("--hours", type=float, default=8, help="stops by itself after this time: the server costs money by the hour")
    p.add_argument("--try", dest="small", action="store_true")
    o = p.parse_args()
    if o.small:
        o.steps, o.batch, where = 3, 2, "cpu"
    elif torch.cuda.is_available():
        where = "cuda"
        torch.backends.cudnn.benchmark = True
    else:
        raise SystemExit("no graphics card: train on the server, or use --try")
    out = pathlib.Path(o.out)
    out.mkdir(parents=True, exist_ok=True)
    net = NoseNet(o.size).to(where)
    few = 4 if o.small else None
    train, held = Pairs(o.pairs, net.side, False, where, few), Pairs(o.pairs, net.side, True, where, few)
    print(len(train), "pairs,", len(held), "kept back,", sum(q.numel() for q in net.parameters()), "weights", flush=True)
    best = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=1e-4)
    rate = torch.optim.lr_scheduler.OneCycleLR(best, 2e-3, total_steps=max(o.steps, 4), pct_start=0.1)
    slow = NoseNet(o.size).to(where)  # slow average of the weights: steadier than the last step
    slow.load_state_dict(net.state_dict())
    step, least, start, save = 0, 1e9, time.time(), out / "last.pt"
    if save.exists():
        z = torch.load(save, map_location=where)
        if z["steps"] != o.steps or z["size"] != o.size:
            raise SystemExit("the out dir holds another run: same --size and --steps, or a new dir")
        for m, k in ((net, "net"), (slow, "slow"), (best, "best"), (rate, "rate")):
            m.load_state_dict(z[k])
        step, least = z["step"], z["least"]
        print("goes on from step", step, flush=True)
    first = step
    while step < o.steps:
        at = torch.randint(len(train), (o.batch,), device=where)
        a, b, want = train.take(at, True)
        with torch.autocast(where, torch.bfloat16, enabled=where == "cuda"):
            got = net(a)
        value, picture = loss(a, b, want, got.float(), max(0.1, 1 - 2 * step / o.steps))
        best.zero_grad(set_to_none=True)
        value.backward()
        torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0)
        best.step()
        rate.step()
        keep = min(0.999, (step + 1) / (step + 10))
        with torch.no_grad():
            torch._foreach_lerp_(list(slow.parameters()), list(net.parameters()), 1 - keep)
        step += 1
        hours = (time.time() - start) / 3600
        if step % 200 == 0 or o.small:
            print(f"{step} loss {value.item():.4f} picture {picture.item():.4f}, {hours * 60:.1f} min, whole run {hours / (step - first) * (o.steps - first):.2f} h", flush=True)
        end = step >= o.steps or hours > o.hours
        if step % 2000 == 0 or end:
            left, done = judge(slow, held, o.batch)
            print(f"{step} kept-back faces: error {left:.2f} untouched, {done:.2f} network", flush=True)
            sheet(slow, held, out / "held.png")
            if done < least:
                least = done
                torch.save(slow.state_dict(), out / "best.pt")
                export(slow).tofile(out / "best.bin")
            part = save.with_suffix(".part")
            torch.save(dict(net=net.state_dict(), slow=slow.state_dict(), best=best.state_dict(), rate=rate.state_dict(), step=step, steps=o.steps, size=o.size, least=least), part)
            part.replace(save)
        if end:
            break


if __name__ == "__main__":
    main()

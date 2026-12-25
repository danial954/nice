"""The network of pwa/nose/plan.js in PyTorch: the same steps, the same rim, the same limits, so that trained weights can
run in the lens. `export` writes them in the order the shaders read them (see stepWeights in pwa/nose/net.js)."""
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

SIZES = {"S": (128, 16), "M": (192, 24), "L": (256, 32), "XL": (256, 48)}  # side of the picture, channels at the finest level
LEVELS, INPUT, OUTPUT, BLOCKS = 4, 12, 8, 2


class Point(nn.Module):
    """pw: 1x1; `last` has no limits, the short cut is added after them."""

    def __init__(self, a, b, last=False):
        super().__init__()
        self.f, self.last = nn.Conv2d(a, b, 1), last

    def forward(self, x, add=None):
        y = self.f(x)
        if not self.last:
            y = y.clamp(0, 6)
        return y if add is None else y + add


class Near(nn.Module):
    """dw: 3x3 within each channel, mirrored at the rim."""

    def __init__(self, a, stride=1):
        super().__init__()
        self.f = nn.Conv2d(a, a, 3, stride, groups=a)

    def forward(self, x):
        return self.f(F.pad(x, (1, 1, 1, 1), mode="reflect")).clamp(0, 6)


class NoseNet(nn.Module):
    def __init__(self, size="L", blocks=BLOCKS):
        super().__init__()
        self.side, w = SIZES[size]
        self.steps = nn.ModuleList()  # in the order of plan.js
        add = lambda m: (self.steps.append(m), len(self.steps) - 1)[1]
        block = lambda c: (add(Near(c)), add(Point(c, c)))
        self.first, self.down, self.up = add(Point(INPUT, w)), [], []
        for l in range(LEVELS):
            enter = (add(Near(w << l - 1, 2)), add(Point(w << l - 1, w << l))) if l else None
            self.down.append((enter, [block(w << l) for _ in range(blocks)]))
        for l in range(LEVELS - 2, -1, -1):
            self.up.append((add(Point(w << l + 1, w << l)), [block(w << l) for _ in range(blocks)]))
        self.end = add(Point(w, OUTPUT, True))
        for m in self.steps:
            nn.init.kaiming_normal_(m.f.weight, nonlinearity="relu")
            nn.init.zeros_(m.f.bias)
        nn.init.zeros_(self.steps[self.end].f.weight)  # starts by changing nothing

    def forward(self, picture):
        """picture: n x 3 x side x side, 0 to 1. Returns n x 8 x side/2 x side/2."""
        s = self.steps
        # the four pixels of a 2 x 2 patch side by side, colour after colour
        t = s[self.first](F.pixel_unshuffle(picture, 2) * 2 - 1)
        skips = []
        for enter, blocks in self.down:
            if enter:
                t = s[enter[1]](s[enter[0]](t))
            for a, b in blocks:
                t = s[b](s[a](t), t)
            skips.append(t)
        for (point, blocks), skip in zip(self.up, skips[-2::-1]):
            t = F.interpolate(s[point](t), scale_factor=2, mode="nearest") + skip
            for a, b in blocks:
                t = s[b](s[a](t), t)
        return s[self.end](t)


def export(net):
    """All weights in one list of 32-bit numbers: step after step, output group after output group of four channels; for a
    1x1 step the four weights of every input channel, for a 3x3 step those of the nine places, then the four offsets."""
    out = []
    for m in net.steps:
        w, b = m.f.weight.detach().cpu().numpy(), m.f.bias.detach().cpu().numpy()
        table = w[:, :, 0, 0] if isinstance(m, Point) else w[:, 0].reshape(len(w), 9)
        table = np.hstack([table, b[:, None]])
        out.append(table.reshape(-1, 4, table.shape[1]).transpose(0, 2, 1).ravel())
    return np.concatenate(out).astype("<f4")


def show(picture, answer):
    """What the lens draws from the answer (SHOW_FS in net.js). answer: shift x, y (halves of the square), light (powers of
    two), unused, paint r, g, b, its share. The answer is stretched to the picture smoothly, as the graphics chip does."""
    n, _, h, w = picture.shape
    a = F.interpolate(answer, size=(h, w), mode="bilinear", align_corners=False)
    y, x = torch.meshgrid(torch.linspace(-1 + 1 / h, 1 - 1 / h, h, device=a.device), torch.linspace(-1 + 1 / w, 1 - 1 / w, w, device=a.device), indexing="ij")
    at = torch.stack([x + a[:, 0], y + a[:, 1]], -1)
    moved = F.grid_sample(picture, at, mode="bilinear", padding_mode="border", align_corners=False)
    share = a[:, 7:8].clamp(0, 1)
    return moved * torch.exp2(a[:, 2:3]) * (1 - share) + a[:, 4:7] * share

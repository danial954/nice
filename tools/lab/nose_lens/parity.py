"""python parity.py <folder>: writes a small network with random weights, a picture and its answer; then
node parity.mjs <folder> works the same out from the exported weights."""
import pathlib
import sys

import numpy as np
import torch

from model import NoseNet, export

out = pathlib.Path(sys.argv[1])
torch.manual_seed(3)
net = NoseNet("S")
for m in net.steps:
    torch.nn.init.normal_(m.f.weight, std=2 / (m.f.weight[0].numel() ** 0.5))
    torch.nn.init.normal_(m.f.bias, std=0.3)
picture = torch.rand(1, 3, net.side, net.side)
with torch.no_grad():
    answer = net(picture)
export(net).tofile(out / "weights.bin")
(torch.nn.functional.pixel_unshuffle(picture, 2) * 2 - 1)[0].permute(1, 2, 0).numpy().astype("<f4").tofile(out / "input.bin")
answer[0].permute(1, 2, 0).numpy().astype("<f4").tofile(out / "answer.bin")
print("weights", sum(p.numel() for p in net.parameters()), "answer", tuple(answer.shape), float(answer.abs().mean()))

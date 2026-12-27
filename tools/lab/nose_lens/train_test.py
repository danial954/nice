"""python train_test.py: the changes made to the pairs during training."""
import unittest

import torch
from torch.nn import functional as F

from model import show
from train import blur, vary


def pair(n=6, side=64):
    """Smooth pictures: "after" is "before" moved and lit by a known answer."""
    torch.manual_seed(3)
    before = F.interpolate(torch.rand(n, 3, 5, 5), size=(side, side), mode="bicubic", align_corners=True).clamp(0.1, 0.7)
    want = torch.zeros(n, 8, side // 2, side // 2)
    want[:, 0], want[:, 1], want[:, 2] = 0.08, -0.03, 0.2
    return before, show(before, want), want


class Test(unittest.TestCase):
    def test_changed_answer_still_gives_the_changed_after(self):
        """A mirrored or recoloured pair with a wrong answer would teach the wrong thing."""
        before, after, want = pair()
        same = float((show(before, want) - after).abs().max())
        self.assertLess(same, 1e-6)
        for _ in range(10):
            a, b, w = vary(before, after, want)
            whole = (b < 0.98).float()[..., 8:-8, 8:-8]  # not where the picture is burnt out
            wrong = ((show(a, w) - b)[..., 8:-8, 8:-8].abs() * whole).mean()
            self.assertLess(float(wrong), 0.012)  # the noise on "before" alone is up to 0.02 * 0.8

    def test_mirrored_answer_moves_the_other_way(self):
        before, after, want = pair(64)
        x = vary(before, after, want)[2][:, 0].mean((1, 2))
        self.assertTrue((x < 0).any() and (x > 0).any())
        self.assertTrue(torch.allclose(x.abs(), torch.full_like(x, 0.08), atol=1e-5))

    def test_blur_keeps_brightness_and_goes_by_picture(self):
        v = torch.zeros(2, 3, 21, 21)
        v[:, :, 10, 10] = 1
        out = blur(v, torch.tensor([0.05, 1.0]).view(2, 1, 1, 1))
        self.assertTrue(torch.allclose(out[0], v[0], atol=1e-6))
        self.assertAlmostEqual(float(out[1, 0].sum()), 1, places=4)
        self.assertLess(float(out[1, 0, 10, 10]), 0.2)


if __name__ == "__main__":
    unittest.main()

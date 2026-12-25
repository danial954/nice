"""python -I answer_test.py: the answer of a pair, on made-up pictures."""
import pathlib
import sys
import unittest

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import answer as A  # noqa: E402

N = 128


def picture(shift=0.0):
    y, x = np.mgrid[0:N, 0:N].astype(np.float32)
    x = x + shift
    v = 0.5 + 0.15 * np.sin(x / 9) * np.cos(y / 11)
    return np.stack([v, v * 0.8, v * 0.6], -1).astype(np.float32)


def own():
    return np.stack(np.meshgrid(*[np.arange(N // 2, dtype=np.float32) * 2 + 1] * 2), -1)


class Answer(unittest.TestCase):
    def error(self, before, after, at, seen):
        t = A.targets(before, after, at, seen)
        return np.abs(A.apply(before, t) - after)[10:-10, 10:-10].max(), t

    def test_same_picture_needs_nothing(self):
        e, t = self.error(picture(), picture(), own(), np.ones((N // 2, N // 2)))
        self.assertLess(e, 0.01)
        self.assertLess(np.abs(t["shift"]).max() + t["share"].max(), 1e-3)

    def test_shift_alone(self):
        e, t = self.error(picture(), picture(6), own() + np.float32([6, 0]), np.ones((N // 2, N // 2)))
        self.assertLess(e, 0.02)
        self.assertLess(t["share"][10:-10, 10:-10].max(), 0.05)

    def test_light_alone(self):
        e, t = self.error(picture(), picture() * 1.3, own(), np.ones((N // 2, N // 2)))
        self.assertLess(e, 0.02)
        self.assertAlmostEqual(float(t["light"].mean()), np.log(1.3), delta=0.02)

    def test_hidden_dark_place_is_painted(self):
        after, seen = picture() * 0.3, np.ones((N // 2, N // 2))
        before = after.copy()
        after[60:70, 60:70] *= 0.15
        seen[30:35, 30:35] = 0
        t = A.targets(before, after, own(), seen)
        self.assertGreater(t["share"][31:34, 31:34].min(), 0.9)
        self.assertLess(np.abs(A.apply(before, t) - after)[63:67, 63:67].max(), 0.03)

    def test_hidden_skin_takes_the_shift_around_it(self):
        at, seen = own() + np.float32([5, 0]), np.ones((N // 2, N // 2))
        at[30:36, 30:36] = 0
        seen[30:36, 30:36] = 0
        t = A.targets(picture(), picture(5), at, seen)
        self.assertAlmostEqual(float(t["shift"][33, 33, 0]), 5, delta=0.3)


if __name__ == "__main__":
    unittest.main()

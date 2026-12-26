"""python -I looks_test.py: skin, brows and beard of the made-up faces."""
import pathlib
import sys
import unittest

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import looks as L  # noqa: E402


def sheet(step=0.15):
    x, y = np.meshgrid(np.arange(-7, 7.01, step), np.arange(-8, 8.01, step))
    n, m = x.shape
    P = np.column_stack([x.ravel(), y.ravel(), (3 - 0.05 * x**2).ravel()])
    i = (np.arange(n - 1)[:, None] * m + np.arange(m - 1)).ravel()
    F = np.concatenate([np.column_stack([i, i + 1, i + m]), np.column_stack([i + 1, i + m + 1, i + m])])
    lab = np.zeros(len(P), int)
    ax, ay = np.abs(P[:, 0]), P[:, 1]
    lab[(ax < 2.5) & (ay > -4.6) & (ay < -2.4)] = L.LIP
    lab[(ax > 1.5) & (ax < 4.5) & (ay > 4.5) & (ay < 5.3)] = L.BROW
    lab[(ax > 2) & (ax < 4) & (ay > 3) & (ay < 3.6)] = L.EYE_WHITE
    return P, F, lab


class Looks(unittest.TestCase):
    def setUp(self):
        self.P, self.F, self.lab = sheet()

    def test_values_are_in_range_and_the_seed_decides(self):
        for seed in range(12):
            a = L.paint(self.P, self.F, self.lab, "man", np.random.default_rng(seed))
            b = L.paint(self.P, self.F, self.lab, "man", np.random.default_rng(seed))
            self.assertTrue(np.array_equal(a[0], b[0]) and np.array_equal(a[1], b[1]))
            self.assertTrue((a[0] > 0).all() and (a[0] < 1).all())
            self.assertTrue((a[1] >= 0).all() and (a[1] <= 1).all())

    def test_no_hair_on_nose_eyes_and_lips(self):
        x, y = np.abs(self.P[:, 0]), self.P[:, 1]
        bare = ((x < 1.4) & (y > -1) & (y < 4)) | (self.lab == L.EYE_WHITE) | ((x < 1.8) & (y > -4.1) & (y < -2.9))
        for seed in range(30):
            hair = L.paint(self.P, self.F, self.lab, "man", np.random.default_rng(seed))[1]
            self.assertLess(hair[bare].max(), 0.05, seed)

    def test_women_have_no_beard_and_men_have_every_kind(self):
        kinds = {who: {L.paint(self.P, self.F, self.lab, who, np.random.default_rng(s))[3] for s in range(40)} for who in ("man", "woman")}
        self.assertEqual(kinds["woman"], {L.BARE})
        self.assertEqual(kinds["man"], {L.BARE, L.STUBBLE, L.MOUSTACHE, L.BEARD})

    def test_lips_are_redder_than_the_skin(self):
        x, y = np.abs(self.P[:, 0]), self.P[:, 1]
        lip, brow = (x < 1) & (np.abs(y + 3.5) < 0.4), (x < 1) & (np.abs(y - 5.8) < 0.4)
        for seed in range(40):
            c = L.paint(self.P, self.F, self.lab, "woman", np.random.default_rng(seed))[0]
            a, b = np.median(c[lip], 0), np.median(c[brow], 0)
            self.assertGreater(a[0] / a[1], 1.05 * b[0] / b[1], seed)
            self.assertGreater(a[0] / a[2], 1.05 * b[0] / b[2], seed)

    def test_smooth_keeps_an_even_field(self):
        self.assertTrue(np.allclose(L.smooth(np.ones(len(self.P)), self.F, 5), 1))


if __name__ == "__main__":
    unittest.main()

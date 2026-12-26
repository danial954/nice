"""python -I forms_test.py: the nose forms on a made-up face (an ellipsoid with a simple nose)."""
import pathlib
import sys
import unittest

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import forms as F  # noqa: E402


def face(step=0.06):
    x, y = np.meshgrid(np.arange(-5, 5.01, step), np.arange(-5, 7.01, step))
    ground = 2.0 - 0.09 * x**2 - 0.02 * (y - 1) ** 2
    ridge = np.interp(y, [-1.5, -0.7, 0, 4, 5], [0, 1.2, 2.1, 0.15, 0])
    wide = np.interp(y, [-1.5, -0.3, 1.5, 4], [1.3, 1.5, 0.9, 0.7])
    z = ground + ridge * np.exp(-np.abs(x / wide) ** 3)
    P = np.column_stack([x.ravel(), y.ravel(), z.ravel()])
    P[:, 2] += 4 - P[np.hypot(P[:, 0], P[:, 1]) < 0.3, 2].max()
    return P, x.shape


class Forms(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.P, cls.shape = face()
        cls.base = F.ground(cls.P)

    def test_nothing_asked_nothing_moves(self):
        self.assertTrue(np.array_equal(F.change(self.P, self.base), self.P))

    def test_unknown_amount_is_refused(self):
        with self.assertRaises(KeyError):
            F.change(self.P, self.base, humpp=1)

    def test_cheeks_and_lip_stay(self):
        x, y, _ = self.P.T
        far = (np.abs(x) > 4.0) | (y < -2.2) | (y > 6.2)
        for name, a in F.FORMS.items():
            moved = np.linalg.norm(F.change(self.P, self.base, **a) - self.P, axis=1)
            self.assertLess(moved[far].max(), 0.03, name)
            self.assertGreater(moved.max(), 0.15, name)
            self.assertLess(moved.max(), 1.6, name)

    def test_no_form_folds_the_skin(self):
        rng = np.random.default_rng(1)
        for a in [*F.FORMS.values(), *(F.mixed(rng) for _ in range(20))]:
            Q = F.change(self.P, self.base, **a).reshape(*self.shape, 3)
            self.assertGreater(np.diff(Q[:, :, 0], axis=1).min(), 0, a)

    def test_root_reaches_the_line_to_the_forehead(self):
        ridge = F.ground(F.change(self.P, self.base, root=1.0))[1]
        self.assertLess(F.missing(ridge).max(), 0.35 * F.missing(self.base[1]).max())

    def test_mirrored_amounts_give_the_mirrored_nose(self):
        flip = np.array([-1, 1, 1])
        a = F.change(self.P, self.base, bend=0.4, lean=0.2, twist=0.1)
        b = F.change(self.P * flip, self.base, bend=-0.4, lean=-0.2, twist=-0.1) * flip
        self.assertTrue(np.allclose(a, b))

    def test_operated_nose_has_the_wanted_measures(self):
        for (who, style), want in F.STYLES.items():
            Q, got = F.operate(self.P, who, style)
            for k in ("alae", "bridge", "above"):
                self.assertAlmostEqual(got[k], want[k], delta=0.15 * want[k], msg=f"{who} {style} {k}")
            far = np.abs(self.P[:, 0]) > 4.5
            self.assertLess(np.abs(Q - self.P)[far].max(), 0.01)

    def test_the_two_styles_are_clearly_different(self):
        x, y, _ = self.P.T
        for who in ("man", "woman"):
            (a, plain), (b, fancy) = (F.operate(self.P, who, s) for s in ("natural", "fancy"))
            self.assertGreater(plain["tip"] - fancy["tip"], 0.2, who)
            # the test face starts narrower than a man's natural nose, and wings are widened only so far
            self.assertGreater(plain["alae"] - fancy["alae"], 0.3 if who == "woman" else 0.1, who)
            tip = np.hypot(x, y) < 0.3
            self.assertGreater((b - a)[tip, 2].mean(), 0.1, who)  # fancy: the tip further out, the bridge further in
            self.assertLess(np.interp(2, F.STEPS, F.ground(b)[1]) - np.interp(2, F.STEPS, F.ground(a)[1]), 0, who)

    def test_operating_a_bent_nose_comes_back_near_the_same_nose(self):
        # the form after the operation is the aim: it depends little on how the nose was before
        a = F.operate(self.P, "man", "fancy")[1]
        b = F.operate(F.change(self.P, self.base, alae=0.2, tip=0.2, hump=0.3), "man", "fancy")[1]
        for k in ("alae", "tip", "bridge"):
            self.assertAlmostEqual(a[k], b[k], delta=0.2)


if __name__ == "__main__":
    unittest.main()

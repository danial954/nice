import pathlib
import tempfile
import unittest

from make_pairs import missing, parts


class Test(unittest.TestCase):
    def test_parts_cover_every_seed_once(self):
        self.assertEqual([s for a, n in parts(95, 40) for s in range(a, a + n)], list(range(95)))

    def test_only_finished_pairs_count(self):
        with tempfile.TemporaryDirectory() as d:
            d = pathlib.Path(d)
            (d / "3.npz").touch()
            (d / "4.part").touch()
            (d / "4_after.png").touch()
            self.assertEqual(missing(d, 3, 3), [4, 5])


if __name__ == "__main__":
    unittest.main()

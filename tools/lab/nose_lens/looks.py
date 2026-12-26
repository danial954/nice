"""How the skin of a made-up face looks, for the training pairs: tone, redder parts, freckles and moles, brows, lips,
stubble, moustache and beard. All of it belongs to places on the head, so it moves with the skin in both pictures.

`paint(P, F, lab, who, rng)` returns the colour of every point, the share of hair on it (0 to 1), the hair colour
and what grows on the lip and jaw."""
import numpy as np

from forms import bell, ss

SKINS = np.array([[.80, .56, .44], [.70, .45, .33], [.62, .37, .27], [.50, .29, .19], [.36, .20, .13], [.22, .12, .08]])
HAIR = np.array([[.012, .009, .008], [.03, .018, .012], [.07, .04, .022], [.2, .12, .06], [.3, .29, .28]])
HAIR_SHARE = [0.4, 0.3, 0.15, 0.05, 0.1]  # how often each colour comes; the last, grey, only on men
EYES = np.array([[.035, .02, .012], [.035, .02, .012], [.09, .05, .02], [.07, .08, .04], [.08, .13, .17]])
EYE_WHITE, BROW, LIP = 1, 3, 4
BARE, STUBBLE, MOUSTACHE, BEARD = "bare", "stubble", "moustache", "beard"


def smooth(values, F, rounds):
    """Each point takes the mean of itself and its neighbours, `rounds` times."""
    a, b = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]).T
    n = len(values)
    count = 1 + np.bincount(a, minlength=n)
    for _ in range(rounds):
        values = (values + np.bincount(a, values[b], n)) / count
    return values


def moustache(P):
    """Under the nose, its upper edge falling towards the corners of the mouth."""
    x, y = np.abs(P[:, 0]), P[:, 1]
    top = np.interp(x, [0, 0.6, 1.6, 2.8, 3.4], [-1.45, -1.3, -1.6, -2.6, -3.4])
    return ss(0.2, -0.45, y - top) * ss(3.3, 2.6, x) * ss(-4.0, -3.4, y) * (1 - 0.35 * bell(x, 0, 0.35))


def beard(P):
    """Jaw, chin and cheeks up to a soft line that rises to the ears; thin under the corners of the lower lip."""
    x, y = np.abs(P[:, 0]), P[:, 1]
    top = np.interp(x, [0, 1.6, 2.8, 4, 5.5, 7], [-4.9, -4.0, -3.0, -2.2, -0.4, 3.0])
    return ss(0.9, -1.1, y - top) * (1 - 0.8 * bell(x, 1.5, 0.5) * bell(y, -5.3, 0.5))


def paint(P, F, lab, who, rng):
    x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]
    which = int(rng.integers(len(SKINS)))
    skin = SKINS[which] * rng.uniform(0.9, 1.1, 3)
    colour = np.tile(skin, (len(P), 1))
    # redder nose end, cheeks; darker under the eyes
    red = rng.uniform(0, 0.9) * bell(y, 0, 1.3) * ss(2.2, 0.8, x) + rng.uniform(0, 0.7) * bell(x, 4.2, 1.6) * bell(y, 0.3, 1.8)
    colour *= 1 - np.minimum(red, 1)[:, None] * [0.03, 0.22, 0.2]
    colour *= 1 - (rng.uniform(0, 0.35) * bell(x, 2.6, 1.2) * bell(y, 2.3, 0.6))[:, None] * [0.8, 1, 0.9]
    # freckles and moles
    face = np.flatnonzero((lab == 0) & (z > 0) & (y > -5) & (y < 7))
    many = int(rng.integers(20, 90)) if rng.random() < 0.3 else int(rng.integers(0, 6))
    for i in rng.choice(face, min(many, len(face)), replace=False):
        d = np.linalg.norm(P - P[i], axis=1) / (rng.uniform(0.05, 0.12))
        near = d < 3
        colour[near] *= 1 - (rng.uniform(0.2, 0.75) * np.exp(-d[near] ** 2))[:, None] * [0.7, 0.9, 1]
    lips = smooth((lab == LIP).astype(float), F, 6)[:, None]
    painted = rng.random() < (0.5 if who == "woman" else 0)
    tone = np.array([0.8, 0.42, 0.45]) if painted else 1 - rng.uniform(0.4, 1) * np.array([0.12, 0.42, 0.38])
    colour = colour * (1 - lips) + skin * tone * lips
    colour[lab == EYE_WHITE] = [.75, .73, .7]
    colour[lab == 2] = EYES[rng.integers(len(EYES) if which < 3 else 3)]  # light eyes only with lighter skin
    hair = rng.uniform(0.45, 0.95) * smooth((lab == BROW).astype(float), F, 12)
    kind = str(rng.choice([BARE, STUBBLE, MOUSTACHE, BEARD], p=[0.3, 0.35, 0.15, 0.2])) if who == "man" else BARE
    if kind != BARE:
        lip, jaw = moustache(P), beard(P)
        thick = rng.uniform(0.15, 0.5) if kind == STUBBLE else rng.uniform(0.7, 0.97)
        rest = rng.uniform(0, 0.3)
        grown = {STUBBLE: thick * np.maximum(lip, jaw), MOUSTACHE: np.maximum(thick * lip, rest * jaw), BEARD: thick * np.maximum(lip, jaw)}[kind]
        hair = np.maximum(hair, grown * (1 - lips[:, 0]) * (lab == 0))
    tone = int(rng.choice(len(HAIR), p=HAIR_SHARE))
    return colour, np.clip(hair, 0, 1), HAIR[0 if who == "woman" and tone == len(HAIR) - 1 else tone], kind

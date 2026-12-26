"""Nose forms for the training pairs of the nose lens (step 2 on): a head with a refined nose is given another nose.

Points are in cm on the head: x to the side, y up (tip 0, root about 4), z forward (tip 4). `change(P, base, **a)`
moves points by amounts that can be mixed and scaled freely, so pairs can be drawn at random between the named forms.
`base` is `ground(P)`: how far forward the face lies beside the nose, and the line of the bridge seen from the side."""
import numpy as np


def ss(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bell(v, m, s):
    return np.exp(-((v - m) / s) ** 2)


STEPS = np.arange(-3.0, 7.01, 0.25)


def ground(P):
    """For every height of STEPS: depth of the face 1.9 cm beside the middle, and of the bridge in the middle."""
    ridge = []
    for y in STEPS:
        near = (np.abs(P[:, 0]) < 0.15) & (np.abs(P[:, 1] - y) < 0.12)
        ridge.append(P[near, 2].max() if near.any() else np.nan)
    ridge = np.array(ridge)
    ok = ~np.isnan(ridge)
    return cheek(P), np.interp(STEPS, STEPS[ok], ridge[ok])


def cheek(P):
    out = []
    for y in STEPS:
        near = (np.abs(np.abs(P[:, 0]) - 1.9) < 0.25) & (np.abs(P[:, 1] - y) < 0.3) & (P[:, 2] > -1)
        out.append(np.median(P[near, 2]) if near.any() else np.nan)
    out = np.array(out)
    ok = ~np.isnan(out)
    return np.convolve(np.pad(np.interp(STEPS, STEPS[ok], out[ok]), 2, mode="edge"), np.ones(5) / 5, "valid")


def missing(ridge):
    """How much is missing at every height for a straight line from the forehead to the middle of the bridge."""
    at = lambda v: np.interp(v, STEPS, ridge)
    line = np.interp(STEPS, [1.8, 5.9], [at(1.8), at(5.9)])
    gap = np.maximum(line - ridge, 0) * (STEPS > 1.8) * (STEPS < 5.9)
    return np.convolve(np.pad(gap, 1, mode="edge"), [0.25, 0.5, 0.25], "valid")


def side_grip(P):
    """Like `grip` for moves to the side: fades over a wide stretch of cheek, so that no wall folds over."""
    x, y, _ = P.T
    return np.exp(-(x / (2.7 - 1.0 * ss(1.0, 3.4, y))) ** 4) * ss(-2.1, -1.0, y) * ss(5.0, 3.4, y)


def grip(P, base):
    """1 on the nose, 0 on eyes, cheeks and lip."""
    x, y, z = P.T
    up = np.interp(y, STEPS, base)
    return (np.exp(-(x / (2.0 - 0.55 * ss(1, 4, y))) ** 4) * ss(-0.1, 0.6, z - up) * ss(-2.1, -1.1, y) * ss(5.0, 3.6, y))


AMOUNTS = dict(
    hump=0.0,      # cm the bridge stands out
    hump_at=2.2,   # height of the hump
    drop=0.0,      # cm the tip hangs lower (below 0: turned up)
    forward=0.0,   # cm the tip stands further out
    alae=0.0,      # share the nostril wings are wider
    bridge=0.0,    # share the bridge is wider
    tip=0.0,       # share the tip is wider and rounder
    above=0.0,     # share the bridge is wider just above the tip
    flat=0.0,      # share of its height the whole nose loses
    root=0.0,      # share of the dip between forehead and bridge that is filled
    sink=0.0,      # cm the bridge is sunk in
    big=0.0,       # share the whole nose is larger
    long=0.0,      # cm the lower nose stands lower as a whole
    bend=0.0,      # cm the bridge bends sideways (C)
    lean=0.0,      # cm the tip leans sideways
    twist=0.0,     # cm one nostril wing stands lower than the other
)


def change(P, base, **amounts):
    a = {**AMOUNTS, **amounts}
    unknown = set(a) - set(AMOUNTS)
    if unknown:
        raise KeyError(unknown)
    P = np.asarray(P, float)
    o = P.copy()
    x, y, z = P.T
    cheeks, ridge = base
    w, v, up = grip(P, cheeks), side_grip(P), np.interp(y, STEPS, cheeks)
    high = np.maximum(z - up, 0)
    low, mid = bell(y, -0.2, 1.3), bell(y, 2.0, 1.5)
    wings = low * ss(4.1, 2.6, z)            # beside the tip
    ball = bell(y, 0.1, 0.8) * ss(1.7, 3.3, z)
    share = (a["alae"] * wings + a["bridge"] * mid + a["tip"] * ball
                    + a["above"] * bell(y, 1.1, 0.6) * ss(0.3, 0.9, z - up))
    side = v * x * np.where(share > 0, 0.55 * np.tanh(share / 0.55), share)  # more would fold the skin beside the nose
    # the root is wider than the ridge and reaches into the forehead, where `grip` ends
    root = a["root"] * np.interp(y, STEPS, missing(ridge)) * np.exp(-(x / 1.05) ** 4) * (z > 0)
    o[:, 0] += side + 0.5 * (w + v) * (a["bend"] * bell(y, 1.9, 1.2) - 0.55 * a["bend"] * bell(y, -0.2, 1.0) + a["lean"] * ss(3.0, 0.2, y) * ss(-1.4, -0.6, y))
    o[:, 1] += w * (-a["drop"] * bell(y, -0.05, 1.25) * ss(1.6, 3.4, z) - a["long"] * ss(3.4, 0.6, y)
                    + a["twist"] * np.tanh(x) * wings)
    o[:, 2] += (w * (a["hump"] * bell(y, a["hump_at"], 1.1) + a["forward"] * bell(y, 0, 1.2) - a["sink"] * bell(y, 1.9, 1.0)
                     - a["flat"] * high) + root + w * a["tip"] * 0.18 * ball)
    if a["big"]:
        middle = np.array([0, 2.6, 1.6])
        o += a["big"] * (P - middle) * np.column_stack([v * (1 - 0.6 * np.minimum(np.abs(share), 1)), 0.8 * w, w])
    return o


FORMS = {
    "hook": dict(hump=0.42, drop=0.75, forward=-0.1),
    "hump": dict(hump=0.45, hump_at=2.4),
    "droop": dict(drop=0.85, forward=-0.12, tip=0.12),
    "wide": dict(alae=0.45, bridge=0.4, flat=0.12, tip=0.25),
    "flat": dict(flat=0.42, alae=0.5, bridge=0.45, tip=0.45, drop=-0.05),            # Filipino and other low, broad noses
    "root": dict(root=1.0, bridge=0.12),                                            # level with the forehead
    "root_hook": dict(root=0.9, hump=0.25, drop=0.6),
    "big": dict(big=0.3, hump=0.15, tip=0.15),
    "big_hook": dict(big=0.25, hump=0.4, drop=0.6, alae=0.15),
    "ball": dict(tip=0.6, alae=0.2, bridge=0.15),
    "long": dict(long=0.65, drop=0.2),
    "saddle": dict(sink=0.45, drop=-0.25, tip=0.2),
    "turned_up": dict(drop=-0.6, forward=-0.1, tip=0.15),
    "bent": dict(bend=0.5, hump=0.2),
    "lean": dict(lean=0.5),
    "bent_hook": dict(bend=-0.45, hump=0.35, drop=0.5, alae=0.1),
    "crooked_wings": dict(twist=0.25, lean=0.25, alae=0.25),
    "thin": dict(alae=-0.2, bridge=-0.25, tip=-0.2, hump=0.2, forward=0.25),
}


def mixed(rng):
    """Amounts for a random nose: one named form at 50 to 115 percent, with a little of another."""
    names = list(FORMS)
    one, two = rng.choice(len(names), 2, replace=False)
    a, b = rng.uniform(0.5, 1.15), rng.uniform(0, 0.4)
    out = {}
    for form, share in ((FORMS[names[one]], a), (FORMS[names[two]], b)):
        for k, v in form.items():
            if k != "hump_at":
                out[k] = out.get(k, 0.0) + share * v
    for k in ("bend", "lean", "twist"):
        if k in out and rng.random() < 0.5:
            out[k] = -out[k]
    out["hump_at"] = rng.uniform(1.6, 2.7)
    return out


# What makes a nose look operated, measured on the library noses the owner approved (widths in cm; `line`: the bridge
# against the straight line from root to tip, at a quarter, half and three quarters of the way down from the root).
# Ordinary noses measure 1.9 at the tip and get wider from bridge to tip; the approved ones have one narrow width.
# Both styles start from these; natural is then a little fuller and straighter and fancy narrower, with the tip further out
# (`forward`, cm) and a deeper curve, because on ten faces the library values alone gave two noses that looked the same.
STYLES = {
    ("man", "natural"): dict(alae=3.2, tip=1.47, above=1.02, bridge=1.03, forward=0.0, line=(-0.02, -0.04, 0.0)),
    ("man", "fancy"): dict(alae=2.82, tip=1.18, above=0.86, bridge=0.87, forward=0.18, line=(-0.17, -0.28, -0.19)),
    ("woman", "natural"): dict(alae=3.0, tip=1.42, above=1.0, bridge=1.02, forward=0.0, line=(-0.07, -0.1, -0.05)),
    ("woman", "fancy"): dict(alae=2.6, tip=1.14, above=0.83, bridge=0.85, forward=0.25, line=(-0.25, -0.4, -0.28)),
}


LEAST = dict(alae=-0.45, tip=-0.55, above=-0.5, bridge=-0.5)  # the most a part is narrowed


def width(P, y, below):
    """Width of the nose at height y, `below` cm under its highest point there."""
    s = P[(np.abs(P[:, 1] - y) < 0.12) & (np.abs(P[:, 0]) < 3)]
    s = s[s[:, 2] > s[np.abs(s[:, 0]) < 0.3, 2].max() - below]
    return float(np.ptp(s[:, 0]))


def measure(P):
    cheeks, _ = ground(P)
    wings = 0.0
    for y in (-0.6, -0.4, -0.2, 0.0, 0.2):
        q = P[(np.abs(P[:, 1] - y) < 0.1) & (np.abs(P[:, 0]) < 2.4) & (P[:, 2] > np.interp(y, STEPS, cheeks) + 0.55)]
        wings = max(wings, float(np.ptp(q[:, 0])) if len(q) else 0.0)
    return dict(alae=wings, tip=width(P, 0.05, 0.6), above=width(P, 1.1, 0.3), bridge=width(P, 2.0, 0.3))


def operate(P, who, style, rounds=7):
    """Gives a face the operated nose of STYLES. Returns the points and the measures reached.

    For heads with an ordinary or refined nose (15 of the 16 heads come within 0.06 cm). A very broad, low nose is not
    brought all the way, and its measures disturb each other: training pairs start from the head, not from a changed nose."""
    want = STYLES[who, style]
    P = np.asarray(P, float)
    part = (np.abs(P[:, 0]) < 4.8) & (np.abs(P[:, 1] - 2) < 5) & (P[:, 2] > -3)
    start = P[part]
    base, amounts = ground(start), dict.fromkeys(("alae", "tip", "above", "bridge"), 0.0)
    ahead = want["forward"]  # cm the tip stands further out
    for i in range(rounds):
        got = measure(change(start, base, forward=ahead, **amounts))
        if i == rounds // 2 and got["alae"] > 1.03 * want["alae"]:
            # very broad wings cannot come in all the way: then the tip stays in proportion to them
            want = {**want, "tip": want["tip"] * (got["alae"] / want["alae"]) ** 1.2}
        for k in amounts:
            amounts[k] = float(np.clip(amounts[k] + 0.9 * (want[k] / got[k] - 1), LEAST[k], 0.3))
    Q = change(start, base, forward=ahead, **amounts)
    # the line of the bridge, exact at every height; the tip itself keeps its place
    ridge = ground(Q)[1]
    high = (STEPS > 3.2) & (STEPS < 5)
    root = STEPS[high][np.argmin(ridge[high])]
    top, tip = np.interp(root, STEPS, ridge), P[np.argmin((P[:, 0]) ** 2 + (P[:, 1]) ** 2 + (P[:, 2] - 4) ** 2), 2] + ahead
    down = np.array([0, 0.25, 0.5, 0.75, 0.93]) * root
    line = np.interp(STEPS, down[0] + np.sort(root - down), (tip + (top - tip) * np.sort(1 - down / root)))
    off = np.interp(1 - STEPS / root, [0, 0.25, 0.5, 0.75, 0.9], [0, *want["line"], 0])
    gap = (line + off - ridge) * ss(root + 0.1, root - 0.5, STEPS) * ss(-0.1, 0.5, STEPS)
    gap = np.convolve(np.pad(gap, 1, mode="edge"), [0.25, 0.5, 0.25], "valid")
    x, y, _ = Q.T
    Q[:, 2] += np.interp(y, STEPS, gap) * np.exp(-(x / 1.0) ** 4) * grip(Q, ground(Q)[0])
    out = P.copy()
    out[part] = Q
    return out, {**measure(Q), "amounts": amounts}

"""How dark the hollows under the eyes are in a frontal picture: the one ruler for published before/after photographs and for pictures of the lens (hollow.js).

  python -X utf8 -I hollow_ruler.py before.jpg after.jpg LX LY RX RY      pupils (left and right in the picture) in pixels, the same in both pictures

Prints the mean and the deepest shade (log) of each picture and the share that is left. Pores and grain are counted too, so it never says nothing.
"""
import cv2, numpy as np, sys
def hull(Y):
    s = []
    for i, y in enumerate(Y):
        while len(s) > 1:
            a, b = s[-2], s[-1]
            if (Y[b] - Y[a]) * (i - a) <= (y - Y[a]) * (b - a): s.pop()
            else: break
        s.append(i)
    return np.interp(range(len(Y)), s, [Y[k] for k in s])
def shade(im, L, R, end=2.7):
    im = im.astype(np.float32); L, R = np.float32(L), np.float32(R); ipd = np.linalg.norm(R - L); cm = ipd / 6.2; ax = (R - L) / ipd; dn = np.float32([-ax[1], ax[0]])
    out = []
    for E, s in ((L, 1), (R, -1)):
        tot = []; top = 0; at = None
        for v in np.arange(-.6, 1.21, .2):
            h = np.arange(.95, end + .001, .05); a = np.arange(-.15, .151, .05); b = np.arange(-.06, .061, .06)
            H, A, B = np.meshgrid(h, a, b, indexing='ij'); X = (v + A) * s * cm; Y = (H + B) * cm
            P = E + X[..., None] * ax + Y[..., None] * dn
            q = cv2.remap(im, P[..., 0].reshape(len(h), -1).astype(np.float32), P[..., 1].reshape(len(h), -1).astype(np.float32), cv2.INTER_LINEAR).mean(1)
            y = np.log((q + 8).mean(1)); d = hull(y) - y; tot.append(d.mean())
            if d.max() > top: top = d.max(); at = (round(float(v), 1), round(float(h[d.argmax()]), 2))
        out.append((float(np.mean(tot)), float(top), at))
    return out


if __name__ == '__main__':
    L, R = (float(sys.argv[3]), float(sys.argv[4])), (float(sys.argv[5]), float(sys.argv[6]))
    got = [shade(cv2.imread(p), L, R) for p in sys.argv[1:3]]
    mean = [float(np.mean([e[0] for e in g])) for g in got]
    print('mean', [round(m, 4) for m in mean], 'deepest', [round(max(e[1] for e in g), 2) for g in got], 'left', round(mean[1] / mean[0], 2))

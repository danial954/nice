"""Renders lab meshes onto photos (what FaceGlRenderer draws) and writes contact sheets.
usage: render.py <lab dir> [scenario filter]"""
import sys, glob, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

lab = sys.argv[1]
filt = sys.argv[2] if len(sys.argv) > 2 else None

def load_mesh(path):
    with open(path) as f:
        w, h, n, t = map(int, f.readline().split())
        v = np.loadtxt(f, max_rows=n, dtype=np.float64)
        tri = np.loadtxt(f, max_rows=t, dtype=np.int64)
    return w, h, v, tri

def bilinear(img, x, y):
    h, w, _ = img.shape
    x = np.clip(x, 0, w - 1.001); y = np.clip(y, 0, h - 1.001)
    x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int)
    fx = (x - x0)[:, None]; fy = (y - y0)[:, None]
    return (img[y0, x0] * (1 - fx) * (1 - fy) + img[y0, x0 + 1] * fx * (1 - fy) +
            img[y0 + 1, x0] * (1 - fx) * fy + img[y0 + 1, x0 + 1] * fx * fy)

def warp(img, v, tri, wire=False):
    h, w, _ = img.shape
    out = img.copy()
    P = v[:, :2] * [w, h]; O = v[:, 2:] * [w, h]
    moved = np.any(np.abs(P - O) > 1e-6, axis=1)
    for a, b, c in tri:
        if not (moved[a] or moved[b] or moved[c]): continue
        p = P[[a, b, c]]; o = O[[a, b, c]]
        x0, y0 = np.floor(p.min(0)).astype(int); x1, y1 = np.ceil(p.max(0)).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, w - 1), min(y1, h - 1)
        if x1 < x0 or y1 < y0: continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        gx = gx.ravel(); gy = gy.ravel()
        den = (p[1, 1] - p[2, 1]) * (p[0, 0] - p[2, 0]) + (p[2, 0] - p[1, 0]) * (p[0, 1] - p[2, 1])
        if abs(den) < 1e-9: continue
        l0 = ((p[1, 1] - p[2, 1]) * (gx - p[2, 0]) + (p[2, 0] - p[1, 0]) * (gy - p[2, 1])) / den
        l1 = ((p[2, 1] - p[0, 1]) * (gx - p[2, 0]) + (p[0, 0] - p[2, 0]) * (gy - p[2, 1])) / den
        l2 = 1 - l0 - l1
        m = (l0 >= -1e-4) & (l1 >= -1e-4) & (l2 >= -1e-4)
        if not m.any(): continue
        u = l0[m] * o[0, 0] + l1[m] * o[1, 0] + l2[m] * o[2, 0] - 0.5
        s = l0[m] * o[0, 1] + l1[m] * o[1, 1] + l2[m] * o[2, 1] - 0.5
        out[(gy[m] - 0.5).astype(int), (gx[m] - 0.5).astype(int)] = bilinear(img, u, s)
    res = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))
    if wire:
        d = ImageDraw.Draw(res)
        for a, b, c in tri:
            if moved[a] or moved[b] or moved[c]:
                d.line([tuple(P[a]), tuple(P[b]), tuple(P[c]), tuple(P[a])], fill=(0, 200, 160), width=1)
    return res

font = ImageFont.load_default(size=22)
names = sorted({os.path.basename(p).split('__')[0] for p in glob.glob(f"{lab}/*.mesh")})
for name in names:
    img = np.asarray(Image.open(f"{lab}/{name}.jpg").convert('RGB')).astype(np.float64)
    meshes = sorted(glob.glob(f"{lab}/{name}__*.mesh"))
    if filt: meshes = [m for m in meshes if '0_original' in m or filt in m]
    panels = []
    crop = None
    for path in meshes:
        label = path.split('__')[1][:-5]
        w, h, v, tri = load_mesh(path)
        if crop is None:
            pts = np.loadtxt(f"{lab}/{name}.txt", skiprows=1)[:, :2]
            tip = pts[4]; fw = pts[:468, 0].max() - pts[:468, 0].min()
            half = int(fw * 0.36)
            crop = (int(tip[0] - half), int(tip[1] - half * 1.3), int(tip[0] + half), int(tip[1] + half * 0.85))
        res = Image.fromarray(img.astype(np.uint8)) if label.startswith('0_') else warp(img, v, tri, wire='wire' in (filt or ''))
        panels.append((label, res.crop(crop)))
    pw = 400
    cw, ch = panels[0][1].size
    ph = int(ch * pw / cw)
    cols = min(4, len(panels)); rows = (len(panels) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * pw, rows * (ph + 30)), 'white')
    d = ImageDraw.Draw(sheet)
    for i, (label, p) in enumerate(panels):
        x = (i % cols) * pw; y = (i // cols) * (ph + 30)
        sheet.paste(p.resize((pw, ph), Image.LANCZOS), (x, y + 30))
        d.text((x + 6, y + 4), label[2:], fill='black', font=font)
    out = f"{lab}/sheet_{name}{'_' + filt if filt else ''}.png"
    sheet.save(out); print(out)

"""Cuts the app's pictures out of the owner's design images. Run once: python -I crop.py <uploads dir> <out dir>"""
import sys, glob, os
from PIL import Image
up, out = sys.argv[1], sys.argv[2]
def load(h): return Image.open(glob.glob(os.path.join(up, h + '*'))[0]).convert('RGB')
def cut(h, box, name, w=None):
    im = load(h).crop(box)
    if w: im = im.resize((w, round(w * im.height / im.width)), Image.LANCZOS)
    im.save(os.path.join(out, name + '.jpg'), quality=86)
cut('48e2bae7', (178, 122, 406, 383), 'hero', 520)
cut('d81648c2', (788, 150, 1132, 410), 'profile', 720)
cut('d81648c2', (432, 120, 728, 400), 'call', 600)
cut('e23b479e', (33, 398, 362, 544), 'clinic1', 660)
cut('e23b479e', (33, 718, 362, 798), 'clinic2', 660)
cut('e23b479e', (398, 128, 760, 345), 'clinic3', 724)
cut('0671c86c', (1190, 215, 1490, 545), 'nose3d', 600)
cut('82cb80fa', (1085, 985, 1215, 1250), 'wire', 260)
logo = load('27078f74')
mark = logo.crop((60, 440, 940, 730)).convert('RGBA')
px = mark.load()
for y in range(mark.height):
    for x in range(mark.width):
        r, g, b, _ = px[x, y]
        a = max(0, min(255, (r - 45) * 255 // 110))
        px[x, y] = (r, g, b, a)
mark = mark.crop(mark.getbbox())
mark.save(os.path.join(out, 'logo.png'))
logo.crop((30, 95, 995, 1000)).resize((432, 432), Image.LANCZOS).save(os.path.join(out, 'icon.png'))
# adaptive icon foreground: the word alone inside the safe middle
fg = Image.new('RGBA', (432, 432), (0, 0, 0, 0))
m = mark.resize((250, round(250 * mark.height / mark.width)), Image.LANCZOS)
fg.alpha_composite(m, ((432 - m.width) // 2, (432 - m.height) // 2))
fg.save(os.path.join(out, 'icon_fg.png'))

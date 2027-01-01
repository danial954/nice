"""Puts the app together in moon/dist: the shell from moon/web, the two lenses exactly as published (origin/gh-pages).
Usage, from the repository root:  python -I moon/build.py"""
import io, pathlib, shutil, subprocess, sys, tarfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import pages  # noqa: E402

moon = pathlib.Path(__file__).resolve().parent
dist = moon / 'dist'
shutil.rmtree(dist, ignore_errors=True)
data = subprocess.run(['git', 'archive', 'origin/gh-pages', 'lips', 'nose', 'nose_live', 'assets/face_landmarker.task'], cwd=moon.parent, check=True, capture_output=True).stdout
tarfile.open(fileobj=io.BytesIO(data)).extractall(dist, filter='data')
shutil.copytree(moon / 'web', dist, dirs_exist_ok=True)
for extra in ('nose/index.html', 'nose/app.js', 'nose/style.css', 'nose/strings.js', 'nose/worker.js', 'lips/manifest.webmanifest'):
    (dist / extra).unlink(missing_ok=True)


def change(name, old, new, count=1):
    path = dist / name
    text = path.read_text(encoding='utf-8')
    assert text.count(old) == count, f'{name}: {old!r} found {text.count(old)} times'
    path.write_text(text.replace(old, new), encoding='utf-8', newline='\n')


page = 'lips/index.html'
change(page, '<title>لنز لب، ابرو، پلک، گونه، چانه و فک Nice</title>', '<title>آینه‌ی زنده | Moon</title>')
change(page, '<link rel="manifest" href="manifest.webmanifest">\n', '')
change(page, '../assets/icon.png', '../img/icon.png')
change(page, '<link rel="stylesheet" href="style.css">', '<link rel="stylesheet" href="style.css">\n<link rel="stylesheet" href="../skin.css">')
change(page, '<body>', '<body data-lens="lips">\n<a class="moon-close" href="../index.html#home" aria-label="' + pages.CLOSE + '">' + pages.X + '</a>\n<p id="toast" role="status" hidden></p>')
change(page, '<p class="mark" dir="ltr">Nice</p>', '<p class="mark"><img src="../img/logo.png" alt="Moon"></p>')
change(page, '<div class="areas" role="tablist" data-label="areas">', '<div class="areas" role="tablist" data-label="areas">\n    <a href="../nose_live/index.html">' + pages.NOSE + '</a>')
change(page, '<script type="module" src="app.js"></script>', '<script type="module" src="app.js"></script>\n<script type="module" src="../mirror.js"></script>')
change('lips/app.js', "g.fillText('Nice', 12, 38)", "g.fillText('Moon', 12, 38)")
change('lips/app.js', "'Nice شبیه‌سازی'", "'Moon شبیه‌سازی'")
change('lips/app.js', 'nice-lips-${Date.now()}', 'moon-${Date.now()}')
change('lips/sw.js', 'nice-lips-1', 'moon-lips-1')
change('lips/sw.js', "startsWith('nice-lips-')", "startsWith('moon-lips-')")
change('nose_live/strings.js', "'لنز بینی (آزمایشی)'", "'آینه‌ی بینی'")
(dist / 'nose_live/index.html').write_text(pages.nose(), encoding='utf-8', newline='\n')
print('built', dist, round(sum(f.stat().st_size for f in dist.rglob('*') if f.is_file()) / 1e6, 1), 'MB')

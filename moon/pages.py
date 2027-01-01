"""The markup the build adds to the lens pages."""
CLOSE = 'بستن'
NOSE = 'بینی'
X = '<svg class="i" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>'
AREAS = [('lips', 'لب'), ('stick', 'رژ'), ('brow', 'ابرو'), ('lid', 'پلک'), ('cheek', 'گونه'), ('chin', 'چانه'), ('jaw', 'فک')]


def nose():
    tabs = '<a class="on" aria-current="page">' + NOSE + '</a>' + ''.join(f'<a href="../lips/index.html#{k}">{v}</a>' for k, v in AREAS)
    return f'''<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#140a33">
<title>آینه‌ی بینی | Moon</title>
<link rel="stylesheet" href="style.css">
<link rel="stylesheet" href="../skin.css">
</head>
<body data-lens="nose">
<a class="moon-close" href="../index.html#home" aria-label="{CLOSE}">{X}</a>
<p id="toast" role="status" hidden></p>
<canvas id="view"></canvas>
<video id="camera" playsinline muted hidden></video>
<p id="hint" role="status" hidden></p>
<section id="live" hidden>
  <nav class="moon-areas">{tabs}</nav>
  <div id="presets" class="row" role="group"></div>
  <div id="sliders" role="group"></div>
  <label class="row"><span id="name"></span><input id="wish" type="range"><output id="value" for="wish"></output></label>
  <div class="row tools"><button id="before" data-t="before"></button><button id="shot" aria-label="عکس"></button><a href="../index.html#nose3d">سه‌بعدی، به‌زودی</a><div id="nets" role="group"></div></div>
  <p id="stats"></p>
</section>
<section id="intro">
  <img src="../img/logo.png" alt="Moon"><h1 data-t="title"></h1><p data-t="intro"></p><p data-t="how"></p><p data-t="privacy"></p>
  <button id="start" data-t="start"></button><p id="problem" role="alert" hidden></p>
</section>
<script type="module">
await import('./app.js');
await import('../mirror.js');
</script>
</body>
</html>
'''

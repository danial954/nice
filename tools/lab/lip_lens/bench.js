// Runs inside the page (served by run_page.mjs as /bench.js): the lens on numbered frames, one by one, so every run is the same.
// jitter: landmarks come from the noisy frames but one fixed frame is drawn, so all movement in the output is made by the lens.
const FPS = 30;
export async function run({ delegate = 'CPU', from = 0, to = 40, step = 1, pictures = [], settings = {}, jitter = false, zoom = 2.6, debug = 0, timing = false }) {
  const base = `${location.origin}/lips/`;
  const { Runner } = await import(`${base}runner.js`);
  const canvas = new OffscreenCanvas(16, 16), started = performance.now();
  const runner = await Runner.create(canvas, base, { delegate });
  const ready = performance.now() - started, e = runner.engine;
  e.set({ volume: 1, mirror: false, ...settings, debug });
  const load = async (k) => createImageBitmap(await (await fetch(`/clip/${k}.jpg`)).blob());
  const cells = [], out = { delegate: runner.delegate, ready: Math.round(ready), missing: 0 }, track = [], draw = [];
  const fixed = jitter ? await load(from) : null, w = 200, h = 140, small = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  const series = [], shape = [];
  let box = null, warm = 0;
  const mouth = () => {
    const m = e.marks, i = 61 * 3, j = 291 * 3, cx = (m[i] + m[j]) / 2, cy = (m[i + 1] + m[j + 1]) / 2, s = Math.hypot(m[i] - m[j], m[i + 1] - m[j + 1]) || 200;
    return [cx - s * zoom / 2, cy - s * zoom * 0.33, s * zoom, s * zoom * 0.7];
  };
  for (let k = from; k < to; k += step) {
    const f = await load(k), now = 1000 + (k - from) * 1000 / FPS;
    const a = performance.now();
    const found = runner.tracker.detectForVideo(f, now).faceLandmarks[0] || null;
    const b = performance.now();
    if (!found) out.missing++;
    e.draw(fixed || f, f.width, f.height, found, now);
    if (timing) e.gl.finish();
    if (!out.first) out.first = [Math.round(b - a), Math.round(performance.now() - b)]; // first picture: tracker, drawing
    if (++warm > 6) { track.push(b - a); draw.push(performance.now() - b); }
    if (jitter && found && k - from >= 15) { // after the start-up glide
      box ||= mouth();
      small.drawImage(canvas, ...box, 0, 0, w, h);
      series.push(small.getImageData(0, 0, w, h).data);
      shape.push([0, 13, 14, 17, 61, 291].flatMap((i) => [e.marks[i * 3], e.marks[i * 3 + 1]]));
    }
    if (pictures.includes(k)) {
      const r = mouth(), g = new OffscreenCanvas(900, 420), c = g.getContext('2d');
      c.drawImage(canvas, ...r, 450, 0, 450, 420 * 450 / 450 * 0.75);
      const keep = e.settings.compare;
      e.set({ compare: true }); e.draw(f, f.width, f.height, found, now + 0.01);
      c.drawImage(canvas, ...r, 0, 0, 450, 315);
      e.set({ compare: keep });
      cells.push(g);
    }
    f.close();
  }
  const mid = (a) => +a.slice().sort((x, y) => x - y)[a.length >> 1]?.toFixed(1);
  out.track = mid(track); out.draw = mid(draw);
  if (series.length) {
    const n = series.length, sd = [];
    for (let p = 0; p < w * h; p++) {
      let s = 0, q = 0;
      for (const d of series) { const v = d[p * 4] * 0.299 + d[p * 4 + 1] * 0.587 + d[p * 4 + 2] * 0.114; s += v; q += v * v; }
      sd.push(Math.sqrt(Math.max(0, q / n - (s / n) ** 2)));
    }
    sd.sort((x, y) => x - y);
    const std = (i) => { const v = shape.map((s) => s[i]), a = v.reduce((x, y) => x + y) / n; return Math.sqrt(v.reduce((x, y) => x + (y - a) ** 2, 0) / n); };
    out.jitter = { frames: n, meanLevels: +(sd.reduce((x, y) => x + y) / sd.length).toFixed(2), p99Levels: +sd[Math.floor(sd.length * 0.99)].toFixed(2), landmarkPx: +(shape[0].reduce((x, _, i) => x + std(i), 0) / shape[0].length).toFixed(2) };
  }
  if (cells.length) {
    const cols = Math.min(2, cells.length), sheet = new OffscreenCanvas(cols * 910, Math.ceil(cells.length / cols) * 325), c = sheet.getContext('2d');
    cells.forEach((x, i) => c.drawImage(x, (i % cols) * 910, Math.floor(i / cols) * 325));
    const bytes = new Uint8Array(await (await sheet.convertToBlob({ type: 'image/jpeg', quality: 0.93 })).arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    out.picture = btoa(s);
  }
  return out;
}

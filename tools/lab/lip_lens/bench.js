// Runs inside the page (served by run_page.mjs as /bench.js): the lens on numbered frames, one by one, so every run is the same.
// jitter: landmarks come from the noisy frames but one fixed frame is drawn, so all movement in the output is made by the lens.
const FPS = 30;
export async function run({ delegate = 'CPU', from = 0, to = 40, step = 1, pictures = [], settings = {}, jitter = false, zoom = 2.6, debug = 0, timing = false, lines = false, lanes = 1, path = false, alone = false, filter = null }) {
  const base = `${location.origin}/lips/`;
  const { Runner } = await import(`${base}runner.js`), { detect } = await import(`${base}track.js`);
  const canvas = new OffscreenCanvas(16, 16), started = performance.now();
  const runner = await Runner.create(canvas, base, { delegate });
  const ready = performance.now() - started, e = runner.engine, trackers = [runner.tracker]; // lanes: trackers taking turns, as in lanes.js
  while (trackers.length < lanes) trackers.push(await runner.track(delegate));
  e.set({ volume: 1, mirror: false, ...settings, debug });
  if (filter) Object.assign(e.filter, filter); // e.g. { minCutoff: 99 }: no smoothing
  if (alone) await trackers[0].setOptions({ runningMode: 'IMAGE' }); // every frame on its own: no memory, so no lag either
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
    const found = alone ? detect({ detectForVideo: (x) => trackers[0].detect(x) }, f) : detect(trackers[k % lanes], f, now);
    const b = performance.now();
    if (!found) out.missing++;
    if (path) (out.path ||= []).push(found ? [61, 291, 0, 17].flatMap((i) => [found[i * 3] * f.width, found[i * 3 + 1] * f.height]).map((v) => +v.toFixed(2)) : null);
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
      if (lines) { // yellow: landmark line, green: lip line found in the picture
        const { x, y, scale: s, at, z } = e.head, q = (p, t) => [0, 1].map((n) => { const v = [0, 1, 2].map((m) => p[m] + (p[m + 3] - p[m]) * t); return ((at[n] + s * (v[0] * x[n] + v[1] * y[n] + v[2] * z[n])) - r[n]) * 450 / r[2]; });
        [['#fe0', () => 1], ['#0f6', (n) => e.edge[n < 11 ? 'up' : 'low'][n % 11]]].forEach(([ink, t]) => e.toEdge.forEach((p, n) => { const [X, Y] = q(p, t(n)); c.fillStyle = ink; c.fillRect(X - 1.5, Y - 1.5, 3, 3); }));
      }
      if (lines) { // cyan: mouth line found in the picture
        const { x, y, z, scale: s, at } = e.head;
        for (let k = 0; k < 11; k++) {
          const u = e.toEdge[k], l = e.toEdge[k + 11], v = [0, 1, 2].map((m) => (u[m] + l[m]) / 2 + (m === 1 ? e.now.line[k] * e.closed : 0));
          const [X, Y] = [0, 1].map((n) => ((at[n] + s * (v[0] * x[n] + v[1] * y[n] + v[2] * z[n])) - r[n]) * 450 / r[2]);
          c.fillStyle = '#0cf'; c.fillRect(X - 1.5, Y - 1.5, 3, 3);
        }
      }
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
  // lip heights at the middle and at the bow peaks, and what the lens adds (mm on a face of average size: the canonical head is in cm)
  const f = e.local, mm = (key, rings, k) => {
    const o = rings[0][k] * 3, i = rings[3][k] * 3, had = 10 * Math.hypot(f[o] - f[i], f[o + 1] - f[i + 1]);
    const g = e.grow[key], add = 10 * e.shown.on * Math.hypot(g[k * 3], g[k * 3 + 1]);
    return `${had.toFixed(1)} +${add.toFixed(1)} (${Math.round(100 * add / had)}%)`;
  };
  out.mm = { upperMiddle: mm('up', e.meta.upper, 5), upperPeak: mm('up', e.meta.upper, 4), lowerMiddle: mm('low', e.meta.lower, 5), push: +(10 * e.shown.up.push[5]).toFixed(1), calm: [e.shown.up.calm, e.shown.low.calm].map((v) => +v.toFixed(2)) };
  out.edge = { up: [...e.edge.up].map((v) => +v.toFixed(2)).join(' '), low: [...e.edge.low].map((v) => +v.toFixed(2)).join(' '), line: [...e.edge.line].map((v) => +(10 * v).toFixed(1)).join(' '), gap: +(10 * e.gap).toFixed(1), closed: +e.closed.toFixed(2), sure: [e.edge.upSure, e.edge.lowSure].map((v) => Math.round(v)) };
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

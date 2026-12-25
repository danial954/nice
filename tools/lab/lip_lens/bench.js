// Runs inside the page (served by run_page.mjs as /bench.js): the lens on numbered frames, one by one, so every run is the same.
// jitter: landmarks come from the noisy frames but one fixed frame is drawn, so all movement in the output is made by the lens.
const FPS = 30;
export async function run({ delegate = 'CPU', from = 0, to = 40, step = 1, pictures = [], settings = {}, jitter = false, zoom = 2.6, debug = 0, timing = false, lines = false, lanes = 1, path = false, alone = false, filter = null, truth = null, clock = 1, head = null, off = null, dump = 0, area = 'mouth', turn = false, blink = false, state = false, settle = 15 }) {
  const base = `${location.origin}/lips/`;
  const { Runner } = await import(`${base}runner.js`), { detect } = await import(`${base}track.js`);
  const canvas = new OffscreenCanvas(16, 16), started = performance.now();
  const runner = await Runner.create(canvas, base, { delegate });
  const ready = performance.now() - started, e = runner.engine, trackers = [runner.tracker]; // lanes: trackers taking turns, as in lanes.js
  while (trackers.length < lanes) trackers.push(await runner.track(delegate));
  e.set({ volume: 1, mirror: false, ...settings, debug });
  if (filter) Object.assign(e.filter, filter); // e.g. { minCutoff: 99 }: no smoothing
  if (head) Object.assign(e.poise, head);
  const behind = [];
  if (dump) { // what the search for the lip line gets to see, to try other ways of searching without the page
    const search = e.findEdge.bind(e), jobs = globalThis.jobs = [];
    e.findEdge = (job) => { if (job.lines && jobs.length < dump) jobs.push({ lines: job.lines.map((l) => l.map((p) => p.map((v) => +v.toFixed(2)))), closed: +job.closed.toFixed(2), down: job.down, near: job.near, px: btoa(String.fromCharCode(...e.edgeBytes.filter((_, i) => i % 4 < 3))) }); search(job); };
  }
  if (alone) await trackers[0].setOptions({ runningMode: 'IMAGE' }); // every frame on its own: no memory, so no lag either
  const load = async (k) => createImageBitmap(await (await fetch(`/clip/${k}.jpg`)).blob());
  const kept = globalThis.landmarks ||= {}; // the next runs of one job list with the same tracker reuse the landmarks
  const known = `${lanes} ${clock} ${alone} ${delegate}`;
  if (kept.of !== known) { for (const k of Object.keys(kept)) delete kept[k]; kept.of = known; }
  const cells = [], out = { delegate: runner.delegate, ready: Math.round(ready), missing: 0 }, track = [], draw = [];
  const fixed = jitter ? await load(from) : null, w = 200, h = 140, small = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  const series = [], shape = [];
  let box = null, warm = 0;
  const mouth = () => {
    if (area === 'cheek') { // from the eyebrows to the chin, 19 cm wide on the face
      const m = e.marks, s = 19 * zoom / 2.6 * e.head.scale;
      return [m[2 * 3] - s / 2, m[2 * 3 + 1] - s * 0.38, s, s * 0.7];
    }
    if (area === 'jaw') { // from the eyes to the neck, 19 cm wide on the face, both angles of the jaw in it
      const m = e.marks, s = 19 * zoom / 2.6 * e.head.scale, xs = [2, 58, 288, 132, 361].map((i) => m[i * 3]);
      return [(Math.min(...xs) + Math.max(...xs)) / 2 - s / 2, m[2 * 3 + 1] - s * 0.17, s, s * 0.7];
    }
    if (area === 'temple') { // from the forehead to the cheeks, 19 cm wide on the face, both temples in it
      const m = e.marks, s = 19 * zoom / 2.6 * e.head.scale, xs = [168, 127, 356].map((i) => m[i * 3]);
      return [(Math.min(...xs) + Math.max(...xs)) / 2 - s / 2, m[168 * 3 + 1] - s * 0.4, s, s * 0.7];
    }
    if (area === 'lid') { // both eyes, 11.5 cm wide on the face
      const m = e.marks, s = 11.5 * zoom / 2.6 * e.head.scale;
      return [m[168 * 3] - s / 2, m[168 * 3 + 1] - s * 0.27, s, s * 0.7];
    }
    if (area === 'brow') { // from the forehead to the nose, 17 cm wide on the face
      const m = e.marks, s = 17 * zoom / 2.6 * e.head.scale;
      return [m[168 * 3] - s / 2, m[168 * 3 + 1] - s * 0.42, s, s * 0.7];
    }
    if (area === 'chin') { // from the nose to the neck, 13 cm wide on the face
      const m = e.marks, s = 13 * zoom / 2.6 * e.head.scale;
      return [m[200 * 3] - s / 2, m[200 * 3 + 1] - s * 0.36, s, s * 0.7];
    }
    const m = e.marks, i = 61 * 3, j = 291 * 3, cx = (m[i] + m[j]) / 2, cy = (m[i + 1] + m[j + 1]) / 2, s = Math.hypot(m[i] - m[j], m[i + 1] - m[j + 1]) || 200;
    return [cx - s * zoom / 2, cy - s * zoom * 0.33, s * zoom, s * zoom * 0.7];
  };
  for (let k = from; k < to; k += step) {
    const f = await load(k), now = 1000 + (k - from) * 1000 / FPS;
    const a = performance.now();
    const found = alone ? detect({ detectForVideo: (x) => trackers[0].detect(x) }, f) : (kept[k] !== undefined ? kept[k]?.slice() ?? null : detect(trackers[k % lanes], f, now * clock));
    const b = performance.now();
    kept[k] ??= found && found.slice();
    if (!found) out.missing++;
    if (found && off && k >= (off.from ?? 0)) for (const [rings, t] of [[e.meta.upper, off.up ?? 1], [e.meta.lower, off.low ?? 1]]) for (let i = 1; i < 10; i++) for (let j = 0; j < 3; j++) { // landmarks that miss the lip line: 0.8 = a fifth of the lip too low
      const p = rings[j][i] * 3, q = rings[3][i] * 3;
      for (let c = 0; c < 3; c++) found[p + c] = q === p ? found[p + c] : found[q + c] + (found[p + c] - found[q + c]) * t;
    }
    if (path) (out.path ||= []).push(found ? [61, 291, 0, 17].flatMap((i) => [found[i * 3] * f.width, found[i * 3 + 1] * f.height]).map((v) => +v.toFixed(2)) : null);
    e.draw(fixed || f, f.width, f.height, found, now);
    if (turn) (out.turn ||= []).push([k, found ? 1 : 0, e.head ? Math.round(e.head.yaw) : null, +e.presence.toFixed(2), +e.here.toFixed(2)]); // picture, face found, how far it is turned, how much of the chin shows
    if (blink) (out.blink ||= []).push(e.lid.eyes.map((v) => [+(v.open ?? 0).toFixed(2), +(10 * (v.down ?? 0)).toFixed(1), v.known ? +(10 * v.known.crease[18]).toFixed(1) : null]).flat()); // per eye: how far open, mm below its usual place, crease
    if (off?.from) (out.recover ||= []).push(+e.marks[e.meta.upper[0][5] * 3 + 1].toFixed(1)); // how fast the line is found again
    if (timing) e.gl.finish();
    if (found && k - from > 8) behind.push([1, 61, 291, 152].reduce((q, i) => q + Math.hypot(e.marks[i * 3] - found[i * 3] * f.width, e.marks[i * 3 + 1] - found[i * 3 + 1] * f.height) / 4, 0)); // drawn against found, pixels
    if (!out.first) out.first = [Math.round(b - a), Math.round(performance.now() - b)]; // first picture: tracker, drawing
    if (++warm > 6) { track.push(b - a); draw.push(performance.now() - b); }
    if (jitter && found && k - from >= settle) { // after the start-up glide
      box ||= mouth();
      small.drawImage(canvas, ...box, 0, 0, w, h);
      series.push(small.getImageData(0, 0, w, h).data);
      shape.push([0, 13, 14, 17, 61, 291].flatMap((i) => [e.marks[i * 3], e.marks[i * 3 + 1]]));
    }
    if (truth) { // colours of the drawn lips at places that are known, and where the lens thought the lips were
      const [ui, uo, li, lo] = truth[k].lips, all = [...ui, ...uo, ...li, ...lo], x0 = Math.floor(Math.min(...all.map((p) => p[0]))) - 8, y0 = Math.floor(Math.min(...all.map((p) => p[1]))) - 8;
      const W = Math.ceil(Math.max(...all.map((p) => p[0]))) + 8 - x0, H = Math.ceil(Math.max(...all.map((p) => p[1]))) + 8 - y0;
      const read = (src) => {
        const c = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true }); c.drawImage(src, -x0, -y0);
        const d = c.getImageData(0, 0, W, H).data;
        const mean = (a, b, t) => { const v = [0, 0, 0]; let n = 0; for (let i = 3; i < 8; i++) for (let y = -2; y <= 2; y++) for (let x = -4; x <= 4; x++) { const X = Math.round(a[i][0] + (b[i][0] - a[i][0]) * t - x0 + x), Y = Math.round(a[i][1] + (b[i][1] - a[i][1]) * t - y0 + y), q = (Y * W + X) * 4; n++; for (let m = 0; m < 3; m++) v[m] += d[q + m]; } return v.map((m) => +(m / n).toFixed(2)); };
        const grid = []; // brightness all over both lips: 7 places along, 5 across
        for (const [a, b] of [[ui, uo], [li, lo]]) for (let i = 2; i < 9; i++) for (const t of [0.12, 0.3, 0.5, 0.7, 0.88]) {
          let v = 0;
          for (let y = -1; y <= 1; y++) for (let x = -2; x <= 2; x++) { const q = ((Math.round(a[i][1] + (b[i][1] - a[i][1]) * t - y0) + y) * W + Math.round(a[i][0] + (b[i][0] - a[i][0]) * t - x0) + x) * 4; v += (0.299 * d[q] + 0.587 * d[q + 1] + 0.114 * d[q + 2]) / 15; }
          grid.push(+v.toFixed(1));
        }
        return { spots: [mean(ui, uo, 0.55), mean(li, lo, 0.55), mean(ui, uo, 0.15), mean(li, lo, 0.12)], grid };
      };
      const drawn = read(canvas), seen = read(f);
      (out.trace ||= []).push({ k, out: drawn.spots, in: seen.spots, grid: [drawn.grid, seen.grid], marks: found && [0, 13, 14, 17].map((i) => +e.marks[i * 3 + 1].toFixed(2)), closed: +e.closed.toFixed(2), lip: e.lipColor.map((v) => +v.toFixed(3)), skin: e.skin.map((v) => +v.toFixed(3)), calm: +e.shown.up.calm.toFixed(2), lines: ['up', 'low', 'line'].map((n) => [3, 5, 7].map((q) => +e.now[n][q].toFixed(3))), light: e.light.map((v) => +v.toFixed(3)) });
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
  out.behind = behind.length ? { mean: +(behind.reduce((x, y) => x + y) / behind.length).toFixed(2), worst: +Math.max(...behind).toFixed(1) } : null;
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
  const wish = (w) => Object.fromEntries(Object.entries(w.wish).map(([k, v]) => [k, +v.toFixed(2)])); // cm
  out.chin = { height: +e.chin.height.toFixed(2), ...wish(e.chin) };
  if (e.cheek) out.cheek = { width: +e.cheek.width.toFixed(3), ...wish(e.cheek) };
  if (e.jaw) out.jaw = wish(e.jaw);
  if (e.slim) out.slim = { have: +(1 / e.cheek.width).toFixed(3), ...wish(e.slim) };
  if (e.buccal) out.buccal = wish(e.buccal);
  if (e.temple) out.temple = wish(e.temple);
  if (e.lid) out.lid = { on: +e.lid.on.toFixed(2), eyes: e.lid.eyes.map((v) => ({ show: +v.show.toFixed(2), open: +(v.open ?? 0).toFixed(2), down: +(10 * (v.down ?? 0)).toFixed(1), crease: v.known && [7, 13, 18, 23, 28].map((k) => +(10 * v.known.crease[k]).toFixed(1)), lash: v.known && [7, 18, 28].map((k) => +(10 * v.known.lash[k]).toFixed(1)), seen: v.known && [7, 18, 28].map((k) => +v.known.seen[k].toFixed(2)) })) }; // mm
  if (e.hollow) out.hollow = { fill: +e.hollow.fill.toFixed(2), eyes: e.hollow.eyes.map((v) => ({ tint: v.tint?.map((q) => +q.toFixed(2)), show: +v.show.toFixed(2), most: v.known && +Math.max(...v.known).toFixed(3), mean: v.known && +(v.known.reduce((a, b) => a + b, 0) / v.known.length).toFixed(3), where: v.known && ((k) => [k % 27, Math.floor(k / 27)])(v.known.indexOf(Math.max(...v.known))) })) };
  if (e.fold) out.fold = { fill: +e.fold.fill.toFixed(2), eyes: e.fold.eyes.map((v) => ({ tint: v.tint?.map((q) => +q.toFixed(2)), show: +v.show.toFixed(2), most: v.known && +Math.max(...v.known).toFixed(3), mean: v.known && +(v.known.reduce((a, b) => a + b, 0) / v.known.length).toFixed(3), where: v.known && ((k) => [k % 27, Math.floor(k / 27)])(v.known.indexOf(Math.max(...v.known))) })) };
  if (e.brow) out.brow = { form: e.brow.form, ...wish(e.brow) };
  if (state) { const { x, y, z, scale, at } = e.head; out.state = { x, y, z, scale, at, light: e.light, box: mouth(), local: [...e.local].map((v) => +v.toFixed(3)) }; } // to work on the forms without the page
  if (dump) out.jobs = globalThis.jobs;
  out.line = [e.meta.upper, e.meta.lower].map((r) => r[0].map((i) => [+e.marks[i * 3].toFixed(1), +e.marks[i * 3 + 1].toFixed(1)])); // the outer lip lines the lens uses, picture pixels
  out.mm = { upperMiddle: mm('up', e.meta.upper, 5), upperPeak: mm('up', e.meta.upper, 4), lowerMiddle: mm('low', e.meta.lower, 5), push: +(10 * e.shown.up.push[5]).toFixed(1), calm: [e.shown.up.calm, e.shown.low.calm].map((v) => +v.toFixed(2)) };
  out.edge = { up: [...e.edge.up].map((v) => +v.toFixed(2)).join(' '), low: [...e.edge.low].map((v) => +v.toFixed(2)).join(' '), line: [...e.edge.line].map((v) => +(10 * v).toFixed(1)).join(' '), gap: +(10 * e.gap).toFixed(1), closed: +e.closed.toFixed(2), sure: [e.edge.upSure, e.edge.lowSure].map((v) => +(v ?? 0).toFixed(1)) };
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

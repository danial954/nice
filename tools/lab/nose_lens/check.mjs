// Compares every way to run the network on the graphics chip (pwa/nose/net.js, gpu.js) with the same sums done one by one here.
// Usage: node tools/lab/nose_lens/check.mjs <check.json written by run_page.mjs>   { size, out, input }
import { readFileSync } from 'node:fs';
import { network } from '../../../pwa/nose/plan.js';
import { random } from '../../../pwa/nose/net.js';

const { size, out, input, error } = JSON.parse(readFileSync(process.argv[2], 'utf8')), plan = network(size), next = random(7);
/** From tiles side by side to [y][x][channel] in one list. */
const flat = (t, side, channels) => { const r = new Float64Array(side * side * channels); for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) for (let c = 0; c < channels; c++) r[(y * side + x) * channels + c] = t[(y * side * channels / 4 + (c >> 2) * side + x) * 4 + (c & 3)]; return r; };
const act = (v) => Math.min(6, Math.max(0, v)), T = [flat(input, plan.shapes[0].side, plan.shapes[0].channels)];
for (const s of plan.steps) {
  const f = plan.shapes[s.a], o = plan.shapes[s.out], a = T[s.a], b = s.b === null ? null : T[s.b], r = new Float64Array(o.side * o.side * o.channels), tiles = o.channels / 4;
  const per = s.op === 'pw' ? f.channels + 1 : 10, scale = s.op === 'pw' ? 2 / Math.sqrt(f.channels) : 0.6, w = s.op === 'up' ? null : Float32Array.from({ length: tiles * per * 4 }, () => next() * scale);
  for (let y = 0; y < o.side; y++) for (let x = 0; x < o.side; x++) for (let c = 0; c < o.channels; c++) {
    const k = (c >> 2) * per * 4 + (c & 3);
    let v = w ? w[k + (per - 1) * 4] : 0;
    if (s.op === 'pw') { for (let i = 0; i < f.channels; i++) v += w[k + i * 4] * a[(y * o.side + x) * f.channels + i]; if (!s.last) v = act(v); }
    if (s.op === 'dw') {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const q = (z) => Math.min(Math.abs(z), 2 * (f.side - 1) - Math.abs(z)); v += w[k + 4 * n++] * a[(q(y * s.stride + dy) * f.side + q(x * s.stride + dx)) * f.channels + c]; }
      v = act(v);
    }
    if (s.op === 'up') v = a[((y >> 1) * f.side + (x >> 1)) * f.channels + c];
    r[(y * o.side + x) * o.channels + c] = v + (b ? b[(y * o.side + x) * o.channels + c] : 0);
  }
  T[s.out] = r;
}
const last = plan.shapes.at(-1), mine = T.at(-1);
let bad = error;
for (const [way, answer] of Object.entries(out)) {
const theirs = flat(answer, last.side, last.channels);
let worst = 0, sum = 0, spread = 0;
mine.forEach((v, i) => { const d = Math.abs(v - theirs[i]); worst = Math.max(worst, d); sum += d; spread += Math.abs(v); });
console.log(way, JSON.stringify({ glError: error, values: mine.length, meanSize: spread / mine.length, meanError: sum / mine.length, worst }));
if (!(sum / spread < 0.01) || spread / mine.length < 0.01) bad = 1;
}
process.exit(bad ? 1 : 0);

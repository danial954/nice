// Compares every way to run the network on the graphics chip (pwa/nose/net.js, gpu.js) with the same sums done one by one here.
// Usage: node tools/lab/nose_lens/check.mjs <check.json written by run_page.mjs>   { size, out, input }
import { readFileSync } from 'node:fs';
import { network } from '../../../pwa/nose/plan.js';
import { random, stepWeights } from '../../../pwa/nose/net.js';
import { sums } from './sums.mjs';

const { size, out, input, error } = JSON.parse(readFileSync(process.argv[2], 'utf8')), plan = network(size), next = random(7);
/** From tiles side by side to [y][x][channel] in one list. */
const flat = (t, side, channels) => { const r = new Float64Array(side * side * channels); for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) for (let c = 0; c < channels; c++) r[(y * side + x) * channels + c] = t[(y * side * channels / 4 + (c >> 2) * side + x) * 4 + (c & 3)]; return r; };
const T = sums(plan, flat(input, plan.shapes[0].side, plan.shapes[0].channels), (step, shapes) => stepWeights(step, shapes, next));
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

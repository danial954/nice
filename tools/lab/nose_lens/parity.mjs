// node parity.mjs <folder written by parity.py>: PyTorch and the lens must give the same answer from the same weights.
import { readFileSync } from 'node:fs';
import { SIZES, network } from '../../../pwa/nose/plan.js';
import { trainedWeights } from '../../../pwa/nose/net.js';
import { sums } from './sums.mjs';

const read = (name) => { const b = readFileSync(`${process.argv[2]}/${name}.bin`); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const plan = network(SIZES[0]), mine = sums(plan, read('input'), trainedWeights(read('weights'))).at(-1), theirs = read('answer');
let sum = 0, size = 0, worst = 0;
mine.forEach((v, i) => { const d = Math.abs(v - theirs[i]); sum += d; size += Math.abs(v); worst = Math.max(worst, d); });
console.log({ values: mine.length, expected: theirs.length, share: sum / size, worst });
process.exit(mine.length === theirs.length && sum / size < 1e-4 ? 0 : 1);

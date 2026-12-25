/** The network of pwa/nose/plan.js worked out one number at a time: what every fast way has to agree with.
 *  input: [y][x][channel] in one list. take(step, shapes) gives the weights as the shaders read them. Returns all tensors. */
export function sums(plan, input, take) {
  const act = (v) => Math.min(6, Math.max(0, v)), T = [input];
  for (const s of plan.steps) {
    const f = plan.shapes[s.a], o = plan.shapes[s.out], a = T[s.a], b = s.b === null ? null : T[s.b], r = new Float64Array(o.side * o.side * o.channels);
    const { per, values: w } = s.op === 'up' ? { per: 0, values: null } : take(s, plan.shapes), q = (z) => Math.min(Math.abs(z), 2 * (f.side - 1) - Math.abs(z));
    for (let y = 0; y < o.side; y++) for (let x = 0; x < o.side; x++) for (let c = 0; c < o.channels; c++) {
      const k = (c >> 2) * per * 4 + (c & 3);
      let v = w ? w[k + (per - 1) * 4] : 0;
      if (s.op === 'pw') { for (let i = 0; i < f.channels; i++) v += w[k + i * 4] * a[(y * o.side + x) * f.channels + i]; if (!s.last) v = act(v); }
      if (s.op === 'dw') {
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) v += w[k + 4 * n++] * a[(q(y * s.stride + dy) * f.side + q(x * s.stride + dx)) * f.channels + c];
        v = act(v);
      }
      if (s.op === 'up') v = a[((y >> 1) * f.side + (x >> 1)) * f.channels + c];
      r[(y * o.side + x) * o.channels + c] = v + (b ? b[(y * o.side + x) * o.channels + c] : 0);
    }
    T[s.out] = r;
  }
  return T;
}

// Several trackers side by side, each in its own worker. One tracker needs about 55 ms per frame on a mid-range phone, which
// means 18 pictures a second; two of them working on alternate frames give twice that. Every frame is still drawn with its own
// landmarks and is not shown later than with one tracker.
import { LipEngine } from './engine.js';
import { median } from './track.js';

const FAST_MS = 27; // a tracker this quick keeps up with the camera alone
const TRIAL = 30; // frames per measurement
const WARM = 14; // frames a new tracker needs to get up to speed
const CORES = navigator.hardwareConcurrency || 4, MEMORY = navigator.deviceMemory || 4;
/** In the order they are tried. */
const PLANS = ['GPU1', 'GPU2', CORES < 4 ? 'CPU1' : 'CPU2', ...(CORES >= 6 && MEMORY >= 4 ? ['CPU3'] : [])];

export class Lanes {
  /** plan: what this phone settled on last time, e.g. "CPU2". wasm, model: Blobs the page has downloaded. */
  static async create(canvas, base, { plan, wasm, model }, done) {
    const self = new Lanes(), parts = await LipEngine.load(base), [, kind, count] = /^(CPU|GPU)([1-3])$/.exec(plan || '') || [];
    Object.assign(self, { canvas, base, wasm, model: await model.arrayBuffer(), done, lanes: [], id: 0, drawn: 0, late: 0, tried: {}, step: 0, draws: [], shown: [], waits: [], camera: 30, paused: false });
    try { await self.add(kind || 'GPU'); } catch (e) { await self.add('CPU'); self.step = 1; }
    self.engine = new LipEngine(canvas, parts);
    if (kind) { self.settled = true; self.fill(kind, +count); }
    return self;
  }

  /** Starts one more tracker; the picture keeps running meanwhile. */
  add(delegate, rest = false) {
    const worker = new Worker(new URL('tracker.js', this.base), { type: 'module' }), lane = { worker, delegate, job: null, times: [], rest, seen: 0 };
    return new Promise((ok, bad) => {
      const fail = (m) => { worker.terminate(); bad(new Error(m || 'tracker')); };
      worker.onerror = (e) => fail(e.message);
      worker.onmessage = ({ data }) => {
        if (data.type === 'failed') return fail(data.message);
        if (data.type === 'found') return this.found(lane, data);
        this.lanes.push(lane);
        ok(lane);
      };
      worker.postMessage({ type: 'init', delegate, wasm: this.wasm, model: this.model });
    });
  }

  async fill(delegate, count) {
    try { while (this.lanes.length < count) await this.add(delegate); } catch (e) { console.warn('lane', e); }
  }

  drop(lane) {
    this.lanes = this.lanes.filter((l) => l !== lane);
    if (lane.job) lane.gone = true; else lane.worker.terminate(); // a frame under way comes back first
  }

  get free() { return this.lanes.filter((l) => !l.job && !l.rest).length; }
  get room() { return this.lanes.filter((l) => !l.rest).length; }

  frame({ frame, width, height, now, camera }) {
    const lane = this.lanes.find((l) => !l.job && !l.rest);
    if (camera) this.camera = camera;
    if (!lane || this.paused) { frame.close(); this.done(); return; }
    lane.job = { id: ++this.id, width, height, now, came: performance.now() }; // `now` is the page's clock, `came` ours
    lane.worker.postMessage({ type: 'frame', frame, id: this.id, now }, [frame]);
  }

  found(lane, { frame, marks, ms, error }) {
    const job = lane.job, took = performance.now() - job.came;
    lane.job = null;
    if (lane.gone) lane.worker.terminate();
    if (error) console.error(error);
    if (++lane.seen === WARM) this.measureAgain(); // its first frames are slow and say nothing about the rest
    lane.times.push(ms); this.waits.push(took);
    for (const l of [lane.times, this.waits]) if (l.length > 45) l.shift();
    // Side by side, frames tend to come back in pairs. Showing each one the same time after the camera saw it keeps the motion even.
    const rest = this.room > 1 ? job.came + this.steady() - performance.now() : 0;
    if (rest > 2) setTimeout(() => this.show(job, frame, marks), rest); else this.show(job, frame, marks);
    if (!this.settled) this.tune();
    this.done(); // this tracker is free again, whether its picture is on the screen yet or not
  }

  /** Time from camera to screen that four of five frames can keep, but never much more than the usual one. */
  steady() {
    const w = this.waits.slice().sort((x, y) => x - y);
    return Math.min(w[Math.floor(w.length * 0.8)], w[w.length >> 1] + 18);
  }

  async show({ id, width, height, now }, frame, marks) {
    try {
      // a frame overtaken by a newer one is not shown any more: the picture never steps back
      if (id < this.drawn || this.paused) { this.late++; return; }
      this.drawn = id;
      const a = performance.now();
      this.engine.draw(frame, width, height, marks, now);
      const b = performance.now();
      if (b - this.shown.at(-1) > 1000) this.measureAgain(); // the camera was paused
      this.draws.push(b - a); this.shown.push(b);
      for (const l of [this.draws, this.shown]) if (l.length > 45) l.shift();
      if (this.wanted) {
        const take = this.wanted;
        this.wanted = null; this.paused = true;
        try { await take(frame, width, height, now, marks); } finally { this.paused = false; }
      }
    } catch (e) { console.error(e); } finally { frame.close(); }
  }

  get fps() { const s = this.shown; return s.length > 5 ? 1000 * (s.length - 1) / (s[s.length - 1] - s[0]) : 0; }

  /** Nine of ten pictures come within this time (ms) after the one before: shows whether the motion is even. */
  get gap() { const s = this.shown, d = s.slice(1).map((v, i) => v - s[i]).sort((x, y) => x - y); return d.length ? d[Math.floor(d.length * 0.9)] : 0; }

  measureAgain() { this.waits.length = Math.min(this.waits.length, 1); this.shown.length = this.draws.length = this.late = 0; for (const l of this.lanes) l.times.length = 0; }

  /**
   * Phones differ, so the plans are tried one after the other until one keeps up with the camera; if none does, the fastest stays.
   * All lanes at work are of one kind: the two kinds do not agree to the last fraction of a pixel, and taking turns between them
   * would shake the lens.
   */
  async tune() {
    const active = this.lanes.filter((l) => !l.rest);
    if (this.busy || active.some((l) => l.seen < WARM) || this.shown.length < TRIAL + 8 || active.some((l) => l.times.length < TRIAL / active.length)) return;
    this.busy = true;
    try {
      const now = { kind: active[0].delegate, count: active.length, fps: this.fps, ms: median(active.flatMap((l) => l.times)) };
      this.tried[now.kind + now.count] = +now.fps.toFixed(1);
      // one tracker less is worth a little speed: less heat, less battery
      if (!this.best || now.fps > this.best.fps * 1.08) this.best = now;
      const enough = now.fps > this.camera * 0.92 || (now.count === 1 && now.ms < FAST_MS);
      for (;;) {
        const next = enough ? null : PLANS[++this.step];
        if (next === 'CPU3' && this.best.kind === 'GPU') continue; // a third one only where two already beat the graphics chip
        const [kind, count] = next ? [next.slice(0, 3), +next[3]] : [this.best.kind, this.best.count];
        try { await this.use(kind, count); } catch (e) {
          console.warn(next, e);
          if (next) { if (kind === 'CPU') this.step = PLANS.length; continue; }
        }
        this.settled = !next;
        return;
      }
    } finally { this.measureAgain(); this.busy = false; }
  }

  /** Changes to `count` trackers of one kind. The running ones go on until the new ones are ready. */
  async use(kind, count) {
    const mine = () => this.lanes.filter((l) => l.delegate === kind), others = this.lanes.filter((l) => l.delegate !== kind);
    others.slice(1).forEach((l) => this.drop(l)); // never more than three trackers in memory
    while (mine().length < count) await this.add(kind, others.length > 0);
    for (const l of mine().slice(count)) this.drop(l);
    for (const l of mine()) l.rest = false;
    const back = this.best && this.best.kind !== kind; // the best so far may be needed again
    if (others.length) { if (back) others[0].rest = true; else this.drop(others[0]); }
  }

  stats() {
    const head = this.engine.head, use = this.lanes.filter((l) => !l.rest), times = use.flatMap((l) => l.times), e = this.engine;
    return {
      fps: this.fps, camera: this.camera, track: times.length ? median(times) : 0, draw: this.draws.length ? median(this.draws) : 0, delegate: use[0]?.delegate, lanes: use.length, late: this.late,
      settled: !!this.settled && !this.busy, plan: `${use[0]?.delegate}${use.length}`, tried: this.tried, gap: this.gap, lag: this.waits.length ? median(this.waits) : 0, ...e.report(),
      yaw: head ? head.yaw : 0, face: e.presence > 0.5, noHollow: e.noHollow, noFold: e.noFold,
    };
  }
}

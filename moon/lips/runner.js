// Face tracking + engine on one thread, one frame at a time: for browsers that cannot run lanes.js, and for the tests.
import { createTracker, detect, median } from './track.js';
import { LipEngine } from './engine.js';

const SLOW_MS = 27; // above this the other processor gets a trial
const TRIAL = 30;

export class Runner {
  /** wasm, model: Blobs the page has already downloaded; without them the files are fetched here. */
  static async create(canvas, base, { delegate: prefer, wasm, model } = {}) {
    const get = (url) => fetch(new URL(url, base)).then((r) => { if (!r.ok) throw new Error(`${url} ${r.status}`); return r.arrayBuffer(); });
    const [parts, bytes] = await Promise.all([LipEngine.load(base), model ? model.arrayBuffer() : get('../assets/face_landmarker.task')]);
    const self = new Runner(), binary = wasm ? URL.createObjectURL(wasm) : new URL('vendor/vision_wasm_module_internal.wasm', base).href;
    Object.assign(self, { binary, bytes: new Uint8Array(bytes), engine: new LipEngine(canvas, parts), canvas, times: [], draws: [], stamps: [], tried: {} });
    try { self.tracker = await self.track(prefer || 'GPU'); self.delegate = prefer || 'GPU'; } catch (e) {
      self.tracker = await self.track('CPU'); self.delegate = 'CPU'; self.tried.GPU = Infinity;
    }
    if (prefer) self.settled = true;
    return self;
  }

  track(delegate) { return createTracker(this.binary, this.bytes, delegate); }

  /** Draws the frame with the landmarks of this very frame. */
  process(frame, width, height, now) {
    this.clock = Math.max((this.clock || 0) + 1, now); // the tracker insists on rising time stamps
    const a = performance.now();
    const found = detect(this.tracker, frame, this.clock);
    const b = performance.now();
    this.engine.draw(frame, width, height, found, now);
    const c = performance.now();
    if (this.warm = (this.warm || 0) + 1, this.warm > 8) { this.times.push(b - a); this.draws.push(c - b); this.stamps.push(c); }
    for (const l of [this.times, this.draws, this.stamps]) if (l.length > 45) l.shift();
    if (!this.settled && this.times.length >= TRIAL) { this.choosing = true; this.choose().finally(() => { this.choosing = false; }); }
    return found;
  }

  /** Phones differ: measure the graphics chip and, if it is slow, the processor too; keep the faster one. */
  async choose() {
    this.settled = true;
    this.tried[this.delegate] = median(this.times);
    const other = this.delegate === 'GPU' ? 'CPU' : 'GPU';
    if (this.tried[other] === undefined) {
      if (this.tried[this.delegate] < SLOW_MS) return;
      try {
        const next = await this.track(other);
        this.spare = this.tracker; // stays warm: going back must not freeze the picture
        this.use(next, other);
        this.settled = false;
      } catch (e) { console.warn(other, e); this.tried[other] = Infinity; }
      return;
    }
    if (this.spare && this.tried[other] < this.tried[this.delegate]) { const old = this.tracker; this.use(this.spare, other); this.spare = old; }
    this.spare?.close();
    this.spare = null;
  }

  use(tracker, delegate) {
    this.tracker = tracker;
    this.delegate = delegate;
    this.warm = 0;
    this.times.length = this.draws.length = 0;
  }

  stats() {
    const s = this.stamps, head = this.engine.head;
    return {
      fps: s.length > 5 ? 1000 * (s.length - 1) / (s[s.length - 1] - s[0]) : 0,
      track: this.times.length ? median(this.times) : 0, draw: this.draws.length ? median(this.draws) : 0, delegate: this.delegate, settled: !!this.settled && !this.choosing, tried: this.tried, lanes: 1, plan: `${this.delegate}1`,
      ...this.engine.report(),
      yaw: head ? head.yaw : 0, face: this.engine.presence > 0.5, noHollow: this.engine.noHollow, noFold: this.engine.noFold,
    };
  }
}

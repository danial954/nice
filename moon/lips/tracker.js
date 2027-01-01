// One lane of lanes.js: finds the landmarks of a frame and hands the frame back with them.
import { createTracker, detect } from './track.js';

let tracker, clock = 0;

self.onmessage = async ({ data }) => {
  if (data.type === 'init') {
    try {
      tracker = await createTracker(data.wasm ? URL.createObjectURL(data.wasm) : data.binary, new Uint8Array(data.model), data.delegate);
      self.postMessage({ type: 'ready' });
    } catch (e) { self.postMessage({ type: 'failed', message: String(e && e.message || e) }); }
    return;
  }
  const { frame, id, now } = data, a = performance.now();
  let marks = null, error = null;
  clock = Math.max(clock + 1, now); // the tracker insists on rising time stamps
  try { marks = detect(tracker, frame, clock); } catch (e) { error = String(e && e.message || e); }
  self.postMessage({ type: 'found', id, frame, marks, error, ms: performance.now() - a }, marks ? [frame, marks.buffer] : [frame]);
};

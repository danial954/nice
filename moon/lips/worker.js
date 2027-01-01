import { Lanes } from './lanes.js';
import { Runner } from './runner.js';

let lanes, runner, engine, canvas;
const blob = () => canvas.convertToBlob({ type: 'image/jpeg', quality: 0.93 });

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      canvas = data.canvas;
      if (!data.parts.single) {
        lanes = await Lanes.create(canvas, data.base, data.parts, () => self.postMessage({ type: 'done', room: lanes.room, stats: lanes.stats() }))
          .catch((e) => { console.warn('one tracker only:', e); return null; });
      }
      if (!lanes) runner = await Runner.create(canvas, data.base, data.parts);
      engine = (lanes || runner).engine;
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'set') engine.set(data.settings);
    else if (data.type === 'stamp') engine.setStamp(data.bitmap);
    else if (data.type === 'shot') (lanes || runner).wanted = (...now) => take(data.id, ...now);
    else if (data.type === 'frame' && lanes) lanes.frame(data);
    else if (data.type === 'frame') {
      const { frame, width, height, now } = data;
      const landmarks = runner.process(frame, width, height, now), wanted = runner.wanted;
      runner.wanted = null;
      if (wanted) await wanted(frame, width, height, now, landmarks);
      frame.close();
      self.postMessage({ type: 'done', room: 1, stats: runner.stats() });
    }
  } catch (e) {
    data.frame?.close?.();
    self.postMessage({ type: 'error', message: String(e && e.message || e), fatal: data.type === 'init' });
  }
};

/** The same frame three times: with the lens and our mark, with the lens alone (for the before/after picture, which adds its own mark), as it is. */
async function take(id, frame, width, height, now, landmarks) {
  const e = engine, keep = { ...e.settings };
  e.set({ stamp: true, compare: false });
  e.draw(frame, width, height, landmarks, now + 0.01);
  const after = await blob();
  e.set({ stamp: false });
  e.draw(frame, width, height, landmarks, now + 0.013);
  const clean = await blob();
  e.set({ compare: true });
  e.draw(frame, width, height, landmarks, now + 0.02);
  const before = await blob();
  e.set(keep);
  self.postMessage({ type: 'shot', id, before, after, clean, mouth: landmarks && e.mouth() });
}

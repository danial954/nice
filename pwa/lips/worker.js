import { Runner } from './runner.js';

let runner, canvas, shot = null;
const blob = () => canvas.convertToBlob({ type: 'image/jpeg', quality: 0.93 });

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      canvas = data.canvas;
      runner = await Runner.create(canvas, data.base, data.parts);
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'set') runner.engine.set(data.settings);
    else if (data.type === 'stamp') runner.engine.setStamp(data.bitmap);
    else if (data.type === 'shot') shot = data.id;
    else if (data.type === 'frame') {
      const { frame, width, height, now } = data;
      const landmarks = runner.process(frame, width, height, now);
      if (shot !== null) await take(frame, width, height, now, landmarks);
      frame.close();
      self.postMessage({ type: 'done', stats: runner.stats() });
    }
  } catch (e) {
    data.frame?.close?.();
    self.postMessage({ type: 'error', message: String(e && e.message || e), fatal: data.type === 'init' });
  }
};

/** The same frame twice: as it is and with the lens. */
async function take(frame, width, height, now, landmarks) {
  const id = shot, e = runner.engine, keep = { ...e.settings };
  shot = null;
  e.set({ stamp: true, compare: false });
  e.draw(frame, width, height, landmarks, now + 0.01);
  const after = await blob();
  e.set({ compare: true, stamp: false });
  e.draw(frame, width, height, landmarks, now + 0.02);
  const before = await blob();
  e.set(keep);
  self.postMessage({ type: 'shot', id, before, after, mouth: landmarks && e.mouth() });
}

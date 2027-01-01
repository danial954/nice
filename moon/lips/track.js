// The face tracker, one instance per thread. Used by tracker.js (own worker, see lanes.js) and by runner.js (same thread as the drawing).
import { FaceLandmarker } from './vendor/vision_bundle.mjs';
import wasmFactory from './vendor/vision_wasm_module_internal.js';

/** binary: address of the wasm file, model: bytes of the face model. */
export function createTracker(binary, model, delegate) {
  globalThis.ModuleFactory = wasmFactory; // the library consumes it once per tracker and cannot load it twice in a worker
  return FaceLandmarker.createFromOptions({ wasmLoaderPath: '', wasmBinaryPath: binary }, {
    baseOptions: { modelAssetBuffer: model.slice(), delegate }, runningMode: 'VIDEO', numFaces: 1,
    // The model is unsure of any head turned more than about 60 degrees, though its points are still good enough for the chin. With 0.5 it dropped
    // every fourth to second picture there. A face that has left or is covered scores far below 0.1.
    minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.1, minTrackingConfidence: 0.2,
  });
}

// The library smooths a single face over time and so shows a quickly talking mouth only three quarters open. Its smoothing depends on the time
// between two pictures: with a clock that runs this much faster nothing of it is left, and the lens' own filter (engine.js) does the work.
const CLOCK = 1e4;

/** Landmarks of the first face as x, y, z, x, y, z ... (shares of the picture), or null. */
export function detect(tracker, frame, now) {
  const face = tracker.detectForVideo(frame, now * CLOCK).faceLandmarks[0];
  if (!face) return null;
  const flat = new Float32Array(face.length * 3);
  face.forEach((p, i) => { flat[i * 3] = p.x; flat[i * 3 + 1] = p.y; flat[i * 3 + 2] = p.z; });
  return flat;
}

export const median = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];

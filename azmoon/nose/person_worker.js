import { ImageSegmenter } from '../lips/vendor/vision_bundle.mjs';
import wasmFactory from '../lips/vendor/vision_wasm_module_internal.js';
import { reach } from './room.js';

let cut = null;
self.onmessage = async ({ data }) => {
  try {
    if (data.binary) {
      globalThis.ModuleFactory = wasmFactory;
      cut = await ImageSegmenter.createFromOptions({ wasmLoaderPath: '', wasmBinaryPath: data.binary }, { baseOptions: { modelAssetBuffer: new Uint8Array(data.model), delegate: 'CPU' }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false });
      cut.segment(new OffscreenCanvas(256, 256).getContext('2d').canvas, () => {}); // on nothing: ready now, not at the first turn of the head
      self.postMessage({ ready: true });
      return;
    }
    let out = null;
    cut.segment(data.piece, ({ confidenceMasks: all }) => { const m = all[all.length - 1]; out = reach(m.getAsFloat32Array(), m.width, m.height, data.far); });
    data.piece.close();
    self.postMessage({ reach: out });
  } catch (e) { self.postMessage({ error: String(e && e.message || e) }); }
};

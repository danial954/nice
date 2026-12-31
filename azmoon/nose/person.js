// The outline of the head as the picture shows it. The tracker's mesh puts the far cheek too far out on a turned head, so it cannot tell whether cheek or room stands behind the nose.
// The person is found in a thread of its own (person_worker.js): the drawing never waits for it.
export const SIDE = 256, WIDE = 1.5; // the piece of the picture the mask is made of: pixels, and half sides of the square

export class Person {
  /** binary: address of the wasm file, model: ArrayBuffer of selfie_segmenter (MediaPipe, Apache 2.0). */
  static async create(binary, model) {
    const p = new Person();
    p.piece = new OffscreenCanvas(SIDE, SIDE);
    p.g = p.piece.getContext('2d');
    p.worker = new Worker(new URL('person_worker.js', import.meta.url), { type: 'module' });
    await new Promise((ok, bad) => {
      p.worker.onerror = (e) => bad(new Error(e.message || 'person'));
      p.worker.onmessage = ({ data }) => (data.error ? bad(new Error(data.error)) : ok());
      p.worker.postMessage({ binary, model });
    });
    p.worker.onerror = null;
    p.worker.onmessage = ({ data }) => { const done = p.busy; p.busy = null; p.took = performance.now() - p.since; if (data.reach) done?.(data.reach); };
    return p;
  }

  /** Asks how far the head reaches in each of the heights of the square, from its middle towards the far side (1 right, -1 left), in half sides of the square; done gets it a few pictures later. While one is on its way nothing is asked. */
  ask(picture, { middle, half, right }, far, done) {
    if (this.busy) return;
    const { g } = this, k = SIDE / 2 / (half * WIDE);
    // the piece is turned like the square, so its rows are the rows of the square
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillRect(0, 0, SIDE, SIDE);
    g.setTransform(right[0] * k, -right[1] * k, right[1] * k, right[0] * k, SIDE / 2 - k * (right[0] * middle[0] + right[1] * middle[1]), SIDE / 2 - k * (right[0] * middle[1] - right[1] * middle[0]));
    g.drawImage(picture, 0, 0);
    const piece = this.piece.transferToImageBitmap();
    this.busy = done; this.since = performance.now();
    this.worker.postMessage({ piece, far }, [piece]);
  }
}

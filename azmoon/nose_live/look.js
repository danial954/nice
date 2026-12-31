// Numbers of the nose lens page.

/** Test page: the new version is always number 1 (the owner's wish), number 2 the one before it. network, and what this version does: whether the size of the nose is held; whether the room behind the head is laid beside it (room.js); whether its root is brought forward and its foot set back to the lip (placing.js); its triangles, if not MESH. */
export const TRIALS = {
  1: ['man_natural_drawn3.bin', { held: true, room: true, root: true, mesh: 'man_natural_wings.bin', wall: true, width: true }], // this file leaves the strip of cheek beside the wings to the face (wing_strip.py); its openings are those of the training
  2: ['man_natural_drawn3.bin', { held: true, room: true, root: true, mesh: 'man_natural_wings.bin' }],
};
export const EDGES = 'face_edges.json', PERSON = 'person.tflite'; // which landmarks of the tracker are neighbours; the model that finds the person in the picture (both MediaPipe, Apache 2.0)
export const WEIGHTS = TRIALS;
export const MESH = 'man_natural_mesh.bin';
export const FACE = 'face.json';
/** Sliders and ready-made forms of the new nose with their limits, and what form.js has to know of the library head (wishes.py). */
export const FORMS = 'forms.json', FRAME = 'man_natural_frame.json';
/** The ready-made noses on the triangles of man_natural_mesh.bin. */
export const MODELS = 'man_models.json', PLAIN = 'man_natural';
export const FIRST = '1';
export const SPREAD = 2; // over how many pictures one run of the network is spread: measured on the owner's phone, XL gives 23 a second this way

const FULL = 62, NONE = 70; // degrees aside; night version: the network of the training for turned heads
/** How much of the nose is shown at this turn of the head: runs out before the profile, which it has never seen. */
export const share = (yaw) => Math.min(1, Math.max(0, (NONE - Math.abs(yaw)) / (NONE - FULL)));
const EASE = 0.2;
/** The same, eased from picture to picture: the measured turn wanders by a degree, and the nose would flicker. */
export const eased = (before, yaw) => (before === null ? share(yaw) : before + (share(yaw) - before) * EASE);

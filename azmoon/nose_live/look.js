// Numbers of the nose lens page.

/** Trained weights, written by export() of tools/lab/nose_lens/model.py: natural men's nose. D: the drawn 3D nose, Dec 30 (calm8). With a second one the page shows buttons to compare them. A new training gets a new name, so that no phone keeps the old one. */
export const WEIGHTS = { D: 'man_natural_drawn2.bin', S: 'man_natural_drawn1.bin' };
/** Test page: form and network of the morning and of the night version in all four mixtures, in no order, so that the eye judges and not the name. */
export const TRIALS = [['S', 'man_classic'], ['D', 'man_classic'], ['S', 'man_natural'], ['D', 'man_natural']];
/** The 3D nose of a network that only finishes it (../nose/drawn.js), written by light_mesh.py, and the mean face that says how the head lies. */
export const MESH = { D: 'man_natural_mesh.bin', S: 'man_natural_mesh.bin' };
export const FACE = 'face.json';
/** Sliders and ready-made forms of the new nose with their limits, and what form.js has to know of the library head (wishes.py). */
export const FORMS = 'forms.json', FRAME = 'man_natural_frame.json';
/** The ready-made noses on the triangles of man_natural_mesh.bin. */
export const MODELS = 'man_models.json', PLAIN = 'man_natural';
export const FIRST = 'D';
export const SPREAD = 2; // over how many pictures one run of the network is spread: measured on the owner's phone, XL gives 23 a second this way

const FULL = 62, NONE = 70; // degrees aside; night version: the network of the training for turned heads
/** How much of the nose is shown at this turn of the head: runs out before the profile, which it has never seen. */
export const share = (yaw) => Math.min(1, Math.max(0, (NONE - Math.abs(yaw)) / (NONE - FULL)));
const EASE = 0.2;
/** The same, eased from picture to picture: the measured turn wanders by a degree, and the nose would flicker. */
export const eased = (before, yaw) => (before === null ? share(yaw) : before + (share(yaw) - before) * EASE);

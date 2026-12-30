// Numbers of the nose lens page.

/** Trained weights, written by export() of tools/lab/nose_lens/model.py: natural men's nose. D: the drawn 3D nose, Dec 30 (calm8). With a second one the page shows buttons to compare them. A new training gets a new name, so that no phone keeps the old one. */
export const WEIGHTS = { D: 'man_natural_drawn2.bin' };
/** The 3D nose of a network that only finishes it (../nose/drawn.js), written by light_mesh.py, and the mean face that says how the head lies. */
export const MESH = { D: 'man_natural_mesh.bin' };
export const FACE = 'face.json';
/** Sliders and ready-made forms of the new nose with their limits, and what form.js has to know of the library head (wishes.py). */
export const FORMS = 'forms.json', FRAME = 'man_natural_frame.json';
/** The ready-made noses on the triangles of man_natural_mesh.bin, shaped after side views of operated noses (models.py). */
export const MODELS = 'man_models.json', PLAIN = 'man_natural';
/** Slider for the strength of the light and shadow on the nose: 0 is the light as the network sees it, -100 none, 200 three times as strong. No part of the form, so a ready-made nose does not reset it. */
export const SHADING = { unit: 'percent', min: -100, max: 200, step: 10 };
export const EDGES = 'face_edges.json'; // which landmarks of the tracker are neighbours (MediaPipe, Apache 2.0)
export const ASIDE = 30; // degrees from which the room behind the head can show beside the nose
export const FIRST = 'D';
export const SPREAD = 2; // over how many pictures one run of the network is spread: measured on the owner's phone, XL gives 23 a second this way

const FULL = 62, NONE = 70; // degrees aside as the tracker says (it says less than the truth); looked at on photos: whole and clean at 52 and 60
/** How much of the nose is shown at this turn of the head: runs out before the profile, which it has never seen. */
export const share = (yaw) => Math.min(1, Math.max(0, (NONE - Math.abs(yaw)) / (NONE - FULL)));
const EASE = 0.2;
/** The same, eased from picture to picture: the measured turn wanders by a degree, and the nose would flicker. */
export const eased = (before, yaw) => (before === null ? share(yaw) : before + (share(yaw) - before) * EASE);

// Numbers of the nose lens page.

/** Trained weights, written by export() of tools/lab/nose_lens/model.py: natural men's nose. D: the drawn 3D nose, Dec 30 (calm8); XL: version 6, Dec 29, only for comparing. A new training gets a new name, so that no phone keeps the old one. */
export const WEIGHTS = { D: 'man_natural_drawn1.bin', XL: 'man_natural_xl6.bin' };
/** The 3D nose of a network that only finishes it (../nose/drawn.js), written by light_mesh.py, and the mean face that says how the head lies. */
export const MESH = { D: 'man_natural_mesh.bin' };
export const FACE = 'face.json';
export const FIRST = 'D';
export const SPREAD = 2; // over how many pictures one run of the network is spread: measured on the owner's phone, XL gives 23 a second this way

const FULL = 45, NONE = 58; // degrees aside; the network has learned heads up to about 50
/** How much of the nose is shown at this turn of the head: runs out before the profile, which it has never seen. */
export const share = (yaw) => Math.min(1, Math.max(0, (NONE - Math.abs(yaw)) / (NONE - FULL)));
const EASE = 0.2;
/** The same, eased from picture to picture: the measured turn wanders by a degree, and the nose would flicker. */
export const eased = (before, yaw) => (before === null ? share(yaw) : before + (share(yaw) - before) * EASE);

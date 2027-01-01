// Lipsticks of the lens. A colour is given as it looks next to skin of medium brightness (SKIN in engine.js);
// `own` has none: it takes the lip's own colour and only evens out spots and lines.
export const STICKS = {
  bare: null,
  own: { cover: 0.55, shine: 0.25 },
  nude: { color: [0.60, 0.37, 0.345], cover: 0.75, shine: 0.3 },
  rose: { color: [0.68, 0.31, 0.35], cover: 0.75, shine: 0.3 },
  red: { color: [0.64, 0.10, 0.13], cover: 0.88, shine: 0.3 },
  wine: { color: [0.43, 0.12, 0.19], cover: 0.88, shine: 0.3 },
};
export const CONTOUR = 0.5; // gentle shading that comes with every lipstick
export const GLOSS = 0.8;

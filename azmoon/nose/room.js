// Where the room behind the head shows beside the new nose, on a head turned so far that the old nose stood out past the cheek. No graphics here.
// The tracker's mesh is wrong about both outlines, but by nearly the same amount from picture to picture: the outline of the head in the picture (person.js) says by how much.
import { ROWS } from './behind.js';
import { WIDE } from './person.js';

const NONE = -9;
export const BELOW = [24, 28], MARGIN = 0.06, OPEN = [0.02, 0.05], TIP = [0.45, 0.6], NEAR = [0.15, 0.11], WIDER = [0.25, 0.2], HIGH = [0.6, 0.75], FAR_OUT = [0.08, 0.14]; // heights at which the head surely ends with the cheek; so far past the old nose the room is surely the room; from where to where the gap opens; only where the nose stands out by such a share of its tip, and only where the head ends this near to the tracker's nose: higher up it ends with the eye and its lashes. At the height of the tip itself (HIGH: shares of it) there is no eye, and on a lowered head the tracker is further off (WIDER); then the old nose has to stand out clearly (FAR_OUT), for the edge read there may be the cheek's own
const BESIDE = 6, SEEN = 0.03, BODY = 0.15; // so many heights above the tip the far cheek is read, too, where it stands out past the nose by SEEN; an error larger than BODY is a shoulder or a collar: for the mask they belong to the person

const middle = (a) => a.sort((x, y) => x - y)[a.length >> 1];

/** Where the outline is read, from the turn of the head: how much of the room is shown. */
export const FROM = 28, WHOLE = 34;
export const shown = (yaw) => Math.min(1, Math.max(0, (Math.abs(yaw) - FROM) / (WHOLE - FROM)));

/** How far the head reaches in each height of the square, from its middle towards the far side, in half sides of the square. mask: w x h shares of a person, of the piece WIDE times as large as the square. */
export function reach(mask, w, h, far) {
  const at = (x, y) => {
    const c = Math.min(w - 1.001, Math.max(0, x)), d = Math.min(h - 1.001, Math.max(0, y)), i = Math.floor(c), j = Math.floor(d), a = c - i, b = d - j, n = j * w + i;
    return (mask[n] * (1 - a) + mask[n + 1] * a) * (1 - b) + (mask[n + w] * (1 - a) + mask[n + w + 1] * a) * b;
  };
  return Float32Array.from({ length: ROWS }, (_, row) => {
    const y = (((row + 0.5) / ROWS * 2 - 1) / WIDE + 1) / 2 * h - 0.5, step = 2 * WIDE / w;
    let was = 1;
    for (let x = 0; x < WIDE; x += step) {
      const now = at(((x * far) / WIDE + 1) / 2 * w - 0.5, y);
      if (now < 0.5) return Math.max(0, x - step * (0.5 - now) / Math.max(1e-6, was - now));
      was = now;
    }
    return WIDE;
  });
}

/** The height of the tip on the tracker's nose. */
const height = (rims) => rims.reduce((m, v, i) => (i % 2 && v > rims[m * 2 + 1] ? i >> 1 : m), 0);
const HIDDEN = [46, 54]; // degrees
const JUMP = 0.06; // from this difference on (half sides) the new reading counts alone
/** Half way from what was believed before to what is read now: the mask trembles by a pixel. But a head that has moved on is followed at once, or the edge of the old nose stands in the room for a moment. */
export function eased(was, now) {
  if (!was || !now || was.far !== now.far) return now ?? was;
  const near = (a, b) => a + (b - a) * Math.min(1, 0.5 + 0.5 * Math.abs(b - a) / JUMP);
  return { far: now.far, cheek: near(was.cheek, now.cheek), nose: now.nose.map((v, r) => (v > NONE && was.nose[r] > NONE ? near(was.nose[r], v) : v)) };
}

/** What the tracker gets wrong: cheek (one number) and nose (per height). reach: see reach(), rims: outlines() of behind.js for the same picture. */
export function errors(reach, { far, rims }) {
  const low = [], beside = [], peak = height(rims);
  for (let r = BELOW[0]; r <= BELOW[1]; r++) if (rims[r * 2] > NONE) low.push(reach[r] - rims[r * 2]);
  for (let r = Math.max(0, peak - BESIDE); r < peak; r++) if (rims[r * 2] - rims[r * 2 + 1] > SEEN && rims[r * 2 + 1] > NONE) beside.push(reach[r] - rims[r * 2]);
  // whatever else stands in the way makes the head look larger, never smaller: the smaller error is the true one
  const cheek = Math.min(...[low, beside].filter((l) => l.length).map(middle));
  return low.length ? { far, cheek: cheek > BODY ? 0 : cheek, nose: Float32Array.from({ length: ROWS }, (_, r) => (rims[r * 2 + 1] > NONE ? reach[r] - rims[r * 2 + 1] : NONE)) } : null;
}

/** Per height: the line at which the room is mirrored, and where the room begins; the same number twice where there is none to show. */
export function room({ far, rims }, wrong, yaw = 0) {
  const peak = height(rims); // below it is the lip
  const aside = Math.min(1, Math.max(0, (Math.abs(yaw) - HIDDEN[0]) / (HIDDEN[1] - HIDDEN[0]))); // the far eye is behind the nose: the old bridge may go, too
  const tip = Math.max(...Array.from({ length: ROWS }, (_, r) => rims[r * 2 + 1])), rise = (v, [a, b]) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const raw = Array.from({ length: ROWS }, (_, r) => {
    const [face, nose] = [rims[r * 2], rims[r * 2 + 1]];
    if (!wrong || wrong.far !== far || !(face > NONE && nose > NONE && wrong.nose[r] > NONE)) return null;
    const cheek = face + wrong.cheek, old = nose + wrong.nose[r];
    const over = r < peak ? aside : 0, sure = Math.max(over, rise(nose / tip, HIGH));
    return { cheek, old: old + MARGIN, open: rise(old - cheek, OPEN) * Math.max(rise(nose / tip, TIP), over) * Math.max(rise(wrong.nose[r], NEAR), sure * rise(wrong.nose[r], WIDER) * rise(old - cheek, FAR_OUT)) };
  });
  const out = new Float32Array(ROWS * 3);
  raw.forEach((v, r) => { if (v) out.set([v.old, v.cheek, v.open], r * 3); else { const n = raw[r - 1] || raw[r + 1]; if (n) out.set([n.old, n.cheek, 0], r * 3); } });
  return { far, rims: out };
}

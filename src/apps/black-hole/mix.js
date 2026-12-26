// Which pen draws which mark. A mix turns a mark's place in the disk into a
// number from 0 to 1, and the pens are spread along it. The GLSL below mirrors
// the JavaScript, so the screen and the SVG pick the same pens.

export const MIXES = [
  { id: 'shift', label: 'Light shift' },
  { id: 'brightness', label: 'Brightness' },
  { id: 'distance', label: 'Distance' },
  { id: 'across', label: 'Left to right' },
  { id: 'down', label: 'Top to bottom' },
  { id: 'spiral', label: 'Spiral' },
  { id: 'stripes', label: 'Stripes' },
  { id: 'orbits', label: 'Random orbits', random: true },
  { id: 'random', label: 'Random dots', random: true },
];

const SPIRAL_SPEED = 0.012; // turn of the spiral pattern, radians per M of time

export const mixIndex = (id) => Math.max(0, MIXES.findIndex((m) => m.id === id));
export const spiralTurn = (time) => (time * SPIRAL_SPEED) % (2 * Math.PI);

const fract = (x) => x - Math.floor(x);
const clamp = (x) => Math.max(0, Math.min(1, x));

/**
 * m: { ring, r, phi, shift, light, x, y, jx, jy }, where shift and light run
 * from 0 to 1, x and y from -1 to 1 across the paper, and jx, jy are the mark's
 * own random numbers.
 */
export function pickPen(mix, m, pens, blend, turn, rOut) {
  const dice = fract(m.jx * 91.7 + m.jy * 37.3 + 7);
  const depth = Math.log(m.r / 6);
  let v;
  if (mix === 0) v = m.shift;
  else if (mix === 1) v = 1 - Math.sqrt(m.light);
  else if (mix === 2) v = depth / Math.log(rOut / 12);
  else if (mix === 3) v = 0.5 + 0.5 * m.x;
  else if (mix === 4) v = 0.5 - 0.5 * m.y;
  else if (mix === 5) v = fract((m.phi - turn) / (2 * Math.PI) + depth * 0.7);
  else if (mix === 6) v = fract(depth * 2.5);
  else if (mix === 7) v = fract(m.ring * 0.754877);
  else v = dice;
  v = clamp(v);
  let i;
  if (mix >= 7) i = Math.floor(v * pens);
  else if (mix >= 5) return ((Math.floor(v * pens + blend * (dice - 0.5)) % pens) + pens) % pens;
  else i = Math.floor(v * pens + blend * (dice - v));
  return Math.max(0, Math.min(pens - 1, i));
}

export const PICK_PEN_GLSL = `
uniform int mixMode;
uniform float blend, turn, rOut;
int pickPen(float ring, float r, float phi, float shift, float light, vec2 at, vec2 j, float pens) {
  float dice = fract(j.x * 91.7 + j.y * 37.3 + 7.0);
  float depth = log(r / 6.0);
  float v = dice;
  if (mixMode == 0) v = shift;
  else if (mixMode == 1) v = 1.0 - sqrt(light);
  else if (mixMode == 2) v = depth / log(rOut / 12.0);
  else if (mixMode == 3) v = 0.5 + 0.5 * at.x;
  else if (mixMode == 4) v = 0.5 - 0.5 * at.y;
  else if (mixMode == 5) v = fract((phi - turn) / 6.28318530718 + depth * 0.7);
  else if (mixMode == 6) v = fract(depth * 2.5);
  else if (mixMode == 7) v = fract(ring * 0.754877);
  v = clamp(v, 0.0, 1.0);
  if (mixMode == 5 || mixMode == 6) return int(mod(floor(v * pens + blend * (dice - 0.5)), pens));
  float i = mixMode >= 7 ? v * pens : v * pens + blend * (dice - v);
  return int(clamp(floor(i), 0.0, pens - 1.0));
}
`;

const hslToHex = (h, s, l) => {
  const f = (n) => {
    const k = (n + h * 12) % 12;
    const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
};

/** A random set of inks that sit well together and read on the paper. */
export function randomInks(n, dark) {
  const start = Math.random();
  // Neighbouring hues, two opposites, or all around the wheel.
  const span = [0.22, 0.5, 0.85][Math.floor(Math.random() * 3)] * (Math.random() < 0.5 ? -1 : 1);
  const s = 0.55 + Math.random() * 0.4;
  return Array.from({ length: n }, (_, i) => {
    const t = n > 1 ? i / (n - 1) : 0;
    const l = dark ? 0.58 + 0.26 * Math.random() : 0.26 + 0.24 * Math.random();
    return hslToHex((start + span * t + 2) % 1, s, l);
  });
}

/** Stretch or shrink a set of inks to n, blending between neighbours. */
export function resampleInks(inks, n) {
  const rgb = inks.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  return Array.from({ length: n }, (_, i) => {
    const t = n > 1 ? (i / (n - 1)) * (inks.length - 1) : 0;
    const k = Math.min(inks.length - 1, Math.floor(t));
    const next = rgb[Math.min(inks.length - 1, k + 1)];
    return `#${rgb[k].map((v, c) => Math.round(v + (next[c] - v) * (t - k)).toString(16).padStart(2, '0')).join('')}`;
  });
}

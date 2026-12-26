import { MIXES, mixIndex } from './mix';

const STORAGE_KEY = 'black-hole-settings';

export const DEFAULTS = {
  tilt: 80, // degrees from face-on
  roll: 0,
  zoom: 1.3,
  rOut: 130,
  speed: 1,
  amount: 90000,
  pen: 0.45, // mm
  contrast: 0.75,
  scatter: 1,
  trail: 0,
  ring: true,
  paper: 'A3',
  portrait: false,
  dark: true,
  colors: 1,
  mix: 'shift',
  blend: 1,
  inks: ['#e9e4d4'],
};

export const MAX_COLORS = 8;

// Millimetres, landscape.
export const PAPERS = {
  A5: [210, 148],
  A4: [297, 210],
  A3: [420, 297],
  A2: [594, 420],
  Letter: [279.4, 215.9],
  Tabloid: [431.8, 279.4],
};

export const paperSize = (s) => {
  const [w, h] = PAPERS[s.paper] || PAPERS.A3;
  return s.portrait ? [h, w] : [w, h];
};

export const paperColor = (s) => (s.dark ? '#151412' : '#f7f5ef');

/** n pens from blue (moving toward us) to red (moving away). */
export function shiftInks(n, dark) {
  if (n === 1) return [dark ? '#e9e4d4' : '#151412'];
  const stops = dark
    ? [[108, 160, 255], [233, 228, 212], [255, 92, 58]]
    : [[24, 60, 190], [120, 40, 130], [205, 40, 20]];
  return Array.from({ length: n }, (_, i) => {
    const t = (i / (n - 1)) * 2;
    const k = Math.min(1, Math.floor(t));
    const rgb = stops[k].map((v, c) => Math.round(v + (stops[k + 1][c] - v) * (t - k)));
    return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  });
}

const NUMBERS = {
  tilt: [0, 89], roll: [-180, 180], zoom: [0.4, 12], rOut: [15, 200], speed: [0, 5], amount: [2000, 200000],
  pen: [0.1, 1.5], contrast: [0.2, 2], scatter: [0, 1], trail: [0, 60], colors: [1, MAX_COLORS], blend: [0, 1],
};

export function clean(raw) {
  const s = { ...DEFAULTS, ...raw };
  Object.entries(NUMBERS).forEach(([k, [lo, hi]]) => {
    s[k] = Number.isFinite(s[k]) ? Math.max(lo, Math.min(hi, s[k])) : DEFAULTS[k];
  });
  s.colors = Math.round(s.colors);
  if (!MIXES.some((m) => m.id === s.mix)) s.mix = DEFAULTS.mix;
  if (!PAPERS[s.paper]) s.paper = DEFAULTS.paper;
  const valid = Array.isArray(s.inks) && s.inks.length === s.colors && s.inks.every((c) => /^#[0-9a-f]{6}$/i.test(c));
  if (!valid) s.inks = shiftInks(s.colors, s.dark);
  return s;
}

export function loadSettings() {
  try {
    return clean(JSON.parse(localStorage.getItem(STORAGE_KEY)) || {});
  } catch (e) {
    return clean({});
  }
}

export function storeSettings(s) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch (e) {
    // storage full or blocked
  }
}

/** The camera and drawing numbers the simulation works with. */
export function viewOf(s) {
  const [w, h] = paperSize(s);
  const a = (s.tilt * Math.PI) / 180;
  const halfW = (30 * w) / Math.max(w, h) / s.zoom;
  const mmPerM = w / (2 * halfW);
  return {
    cosT: Math.cos(a),
    sinT: Math.sin(a),
    roll: (s.roll * Math.PI) / 180,
    halfW,
    halfH: (halfW * h) / w,
    mmPerM,
    contrast: s.contrast,
    scatter: s.scatter,
    trail: s.trail,
    // Longer strokes cover more paper each, so draw fewer of them.
    amount: s.amount / (1 + s.trail / 2),
    colors: s.colors,
    mix: mixIndex(s.mix),
    blend: s.blend,
    ring: s.ring,
    ringGap: (s.pen * 2.4) / mmPerM,
  };
}

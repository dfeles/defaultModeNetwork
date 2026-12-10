// Default settings and presets for the terrain app.

export const DEFAULT_LAYER = {
  enabled: true,
  type: 'lines',
  count: 90,
  angle: 0,
  cx: 0,
  cy: 0,
  inner: 0,
  amplitude: 0.02,
  frequency: 6,
  phase: 0.4,
  color: '#111111',
};

export const DEFAULT_SETTINGS = {
  version: 1,
  shape: 'square',
  resolution: 180,
  terrain: {
    type: 'mountains',
    seed: 7,
    scale: 2.2,
    octaves: 6,
    roughness: 0.5,
    sharpness: 2,
    offsetX: 0,
    offsetY: 0,
    warp: 0,
    contrast: 1.4,
    falloff: 0.6,
    seaLevel: 0,
    terraces: 0,
    terraceSharpness: 0.3,
    invert: false,
    normalize: true,
    height: 0.45,
    centerX: 0,
    centerY: 0,
    width: 0.6,
    detail: 0.25,
    craterSize: 0.3,
    craterDepth: 0.6,
    angle: 30,
    frequency: 5,
    damping: 1.5,
  },
  layers: [{ ...DEFAULT_LAYER }],
  outline: { enabled: false, color: '#111111' },
  base: { enabled: false, depth: 0.15, sideLines: 0 },
  camera: { projection: 'perspective', azimuth: 20, elevation: 28, distance: 3.6, fov: 35 },
  hidden: { enabled: true, quality: 1400 },
  fog: {
    enabled: true,
    mode: 'distance',
    start: 0.35,
    end: 0.95,
    curve: 1,
    density: 1,
    style: 'dashes',
    period: 2.5,
    growth: 1.5,
    dashLength: 0.6,
    minDash: 0.25,
    jitter: 1,
    seed: 1,
    cx: 0,
    cy: 0,
  },
  page: { size: 'A4', orientation: 'landscape', width: 210, height: 297, margin: 15, zoom: 1, offsetX: 0, offsetY: 0, penWidth: 0.3 },
  optimize: { simplify: 0.02, minLength: 0.2, join: 0.05, sort: true },
  view: { showTravel: false, layerColors: true },
};

const merge = (patch) => {
  const s = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  for (const [k, v] of Object.entries(patch)) {
    if (Array.isArray(v)) s[k] = v.map((l) => ({ ...DEFAULT_LAYER, ...l }));
    else if (v && typeof v === 'object') s[k] = { ...s[k], ...v };
    else s[k] = v;
  }
  return s;
};

export const PRESETS = [
  { name: 'Foggy range', settings: merge({}) },
  {
    name: 'Ridge lines',
    settings: merge({
      terrain: { type: 'ridges', seed: 3, scale: 1.6, octaves: 6, roughness: 0.55, contrast: 1.2, falloff: 0.4, height: 0.35 },
      layers: [{ type: 'lines', count: 70, angle: 0 }],
      camera: { azimuth: 0, elevation: 22, distance: 3.4 },
      fog: { enabled: true, mode: 'distance', start: 0.5, end: 1, style: 'dashes', period: 3, growth: 2 },
    }),
  },
  {
    name: 'Wireframe grid',
    settings: merge({
      terrain: { type: 'mountains', seed: 21, scale: 1.8, contrast: 1.6, falloff: 0.8, height: 0.5 },
      layers: [{ type: 'grid', count: 48, angle: 0 }],
      camera: { azimuth: 35, elevation: 32 },
      fog: { enabled: true, start: 0.45, end: 1, style: 'stipple', dashLength: 0.6, period: 2 },
    }),
  },
  {
    name: 'Volcano, radial',
    settings: merge({
      shape: 'circle',
      terrain: { type: 'volcano', seed: 4, width: 0.6, craterSize: 0.28, craterDepth: 0.7, detail: 0.3, falloff: 0, contrast: 1, height: 0.5 },
      layers: [{ type: 'polar', count: 36, inner: 0.02 }],
      camera: { azimuth: 0, elevation: 35, distance: 3.4 },
      fog: { enabled: true, start: 0.4, end: 1 },
    }),
  },
  {
    name: 'Contour island block',
    settings: merge({
      terrain: { type: 'mountains', seed: 12, scale: 1.7, contrast: 1.3, falloff: 1, seaLevel: 0.12, height: 0.35 },
      layers: [{ type: 'contours', count: 28 }],
      outline: { enabled: true },
      base: { enabled: true, depth: 0.12, sideLines: 0 },
      camera: { projection: 'orthographic', azimuth: 45, elevation: 35, distance: 3.6 },
      fog: { enabled: false },
    }),
  },
  {
    name: 'Valley mist',
    settings: merge({
      terrain: { type: 'ridges', seed: 9, scale: 2, octaves: 6, roughness: 0.5, contrast: 1, falloff: 0.3, height: 0.5 },
      layers: [{ type: 'lines', count: 110, angle: 0 }],
      camera: { azimuth: 10, elevation: 18, distance: 3.2 },
      fog: { enabled: true, mode: 'valley', start: 0.45, end: 0.9, style: 'dashes', period: 2, growth: 2 },
    }),
  },
  {
    name: 'Edge fade',
    settings: merge({
      terrain: { type: 'mountains', seed: 31, scale: 2, contrast: 1.5, falloff: 0.2, height: 0.45 },
      layers: [{ type: 'grid', count: 60, angle: 0 }],
      camera: { azimuth: 30, elevation: 40, distance: 3.4 },
      fog: { enabled: true, mode: 'edge', start: 0.45, end: 1, style: 'dashes', period: 2, growth: 2 },
    }),
  },
  {
    name: 'Dune spiral',
    settings: merge({
      shape: 'circle',
      terrain: { type: 'dunes', seed: 5, angle: 20, frequency: 4, detail: 0.3, contrast: 1, falloff: 0.5, height: 0.25 },
      layers: [{ type: 'spiral', count: 70 }],
      camera: { azimuth: 0, elevation: 40, distance: 3.4 },
      fog: { enabled: true, start: 0.5, end: 1 },
    }),
  },
];

// Fill in any keys missing from saved settings (older versions).
export function withDefaults(saved) {
  if (!saved || typeof saved !== 'object') return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  return merge(saved);
}

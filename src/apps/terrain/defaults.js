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
    bodies: 3,
    arms: 2,
    twist: 2.5,
    cityBlocks: 12,
    cityStreets: 0.14,
    cityDensity: 0.8,
    citySkyline: 0.6,
    cityDowntown: 0.5,
    cityMega: 0.5,
    cityHighways: 2,
    cityFloors: 0.5,
    cityWindows: 0.3,
    cityRoadLines: false,
    cityOrganic: 0,
    realLat: 45.9763,
    realLon: 7.6586,
    realSize: 8,
    realPlace: 'Matterhorn',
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
  light: {
    mode: 'none',
    colors: 3,
    palette: 'spectrum',
    colorA: '#1f43d1',
    colorB: '#d11f1f',
    amount: 1.5,
    dispersion: 0.4,
    angle: 0,
    period: 12,
    barrel: 0,
    cx: 0,
    cy: 0,
    shadow: 0.9,
    innerImage: true,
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
  {
    name: 'Black hole, lensed spectrum',
    settings: merge({
      shape: 'circle',
      terrain: { type: 'blackhole', width: 0.5, detail: 0.4, frequency: 3, contrast: 1, falloff: 0, height: 0.55 },
      layers: [{ type: 'polar', count: 32, inner: 0.12 }],
      camera: { azimuth: 0, elevation: 18, distance: 3.2 },
      fog: { enabled: false },
      light: { mode: 'gravlens', colors: 3, palette: 'spectrum', amount: 16, dispersion: 0.2, cy: -0.05, shadow: 0.9, innerImage: true },
    }),
  },
  {
    name: 'Gravity wells',
    settings: merge({
      terrain: { type: 'wells', seed: 11, bodies: 4, width: 0.5, contrast: 1, falloff: 0, height: 0.6 },
      layers: [{ type: 'grid', count: 56, angle: 0 }],
      camera: { azimuth: 25, elevation: 35, distance: 3.4 },
      fog: { enabled: true, mode: 'distance', start: 0.55, end: 1, style: 'dashes', period: 2.5, growth: 1.5 },
    }),
  },
  {
    name: 'Galaxy, prism split',
    settings: merge({
      shape: 'circle',
      terrain: { type: 'galaxy', seed: 2, width: 0.55, arms: 2, twist: 2.6, detail: 0.3, contrast: 1, falloff: 0, height: 0.5 },
      layers: [{ type: 'circles', count: 45 }],
      camera: { azimuth: 0, elevation: 40, distance: 3.4 },
      fog: { enabled: false },
      light: { mode: 'prism', colors: 3, palette: 'cmy', amount: 1.2, angle: 30 },
    }),
  },
  {
    name: 'Gravitational waves, rippled glass',
    settings: merge({
      terrain: { type: 'gwaves', arms: 2, frequency: 5, damping: 1.2, detail: 0.1, contrast: 1, falloff: 0.3, height: 0.25 },
      layers: [{ type: 'lines', count: 100, angle: 0 }],
      camera: { azimuth: 0, elevation: 40, distance: 3.4 },
      fog: { enabled: true, mode: 'distance', start: 0.5, end: 1 },
      light: { mode: 'ripple', colors: 5, palette: 'spectrum', amount: 1.2, dispersion: 0.6, angle: 90, period: 14 },
    }),
  },
  {
    name: 'Megacity',
    settings: merge({
      resolution: 60,
      terrain: {
        type: 'city', seed: 1988, height: 0.5, contrast: 1, falloff: 0, warp: 0,
        cityBlocks: 14, cityStreets: 0.14, cityDensity: 0.85, citySkyline: 0.7, cityDowntown: 0.6,
        cityMega: 0.7, cityHighways: 3, cityFloors: 0.55, cityWindows: 0.35,
      },
      layers: [{ type: 'lines', count: 60, angle: 0, enabled: false }],
      camera: { projection: 'perspective', azimuth: 30, elevation: 24, distance: 3.1, fov: 35 },
      hidden: { enabled: true, quality: 2400 },
      fog: { enabled: true, mode: 'distance', start: 0.55, end: 1, style: 'dashes', period: 2.5, growth: 1.5 },
    }),
  },
  {
    name: 'Megacity, low angle',
    settings: merge({
      resolution: 60,
      terrain: {
        type: 'city', seed: 2019, height: 0.6, contrast: 1, falloff: 0, warp: 0,
        cityBlocks: 18, cityStreets: 0.12, cityDensity: 0.9, citySkyline: 0.8, cityDowntown: 0.7,
        cityMega: 0.9, cityHighways: 4, cityFloors: 0.7, cityWindows: 0.4,
      },
      layers: [{ type: 'lines', count: 60, angle: 0, enabled: false }],
      camera: { projection: 'perspective', azimuth: 38, elevation: 9, distance: 2.3, fov: 45 },
      hidden: { enabled: true, quality: 3000 },
      fog: { enabled: true, mode: 'distance', start: 0.35, end: 0.95, style: 'dashes', period: 2.5, growth: 1.5 },
    }),
  },
  {
    name: 'Organic megacity',
    settings: merge({
      resolution: 60,
      terrain: {
        type: 'city', seed: 77, height: 0.55, contrast: 1, falloff: 0, warp: 0,
        cityBlocks: 16, cityStreets: 0.13, cityDensity: 0.9, citySkyline: 0.9, cityDowntown: 0.7,
        cityMega: 0.8, cityHighways: 3, cityFloors: 0.6, cityWindows: 0.35, cityOrganic: 0.7,
      },
      layers: [{ type: 'lines', count: 60, angle: 0, enabled: false }],
      camera: { projection: 'perspective', azimuth: 25, elevation: 22, distance: 2.6, fov: 40 },
      hidden: { enabled: true, quality: 2600 },
      fog: { enabled: true, mode: 'distance', start: 0.5, end: 1, style: 'dashes', period: 2.5, growth: 1.5 },
    }),
  },
];

// Fill in any keys missing from saved settings (older versions).
export function withDefaults(saved) {
  if (!saved || typeof saved !== 'object') return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  return merge(saved);
}

// All user-facing settings of the Dither app live in one flat object.
// The key names match what older versions stored in localStorage, so saved
// settings and presets keep loading.

export const SETTINGS_STORAGE_KEY = 'ditherApp_settings';
export const PRESETS_STORAGE_KEY = 'ditherApp_presets';

export const BLACK_WHITE = ['#000000', '#ffffff'];

export const DEFAULT_SETTINGS = Object.freeze({
  // Color adjustments
  contrast: 0,
  brightness: 0,
  levelsBlack: 0,
  levelsWhite: 255,
  levelsGamma: 1,

  // Canvas colors
  canvasBgColor: '#0a0a0a',
  accentColor: '#000000', // foreground; sampled from the image on load
  removeBg: false,
  removeBgThreshold: 10,
  keepFg: false,
  keepFgThreshold: 10,

  // Dithering
  applyDithering: true,
  method: 'floyd-steinberg',
  resolution: 500,
  threshold: 128,
  usePalette: false,
  paletteCount: 2,
  colorPalette: BLACK_WHITE,

  // Export
  exportOpen: true,
  exportFormat: 'svg', // 'png' | 'svg'
  exportSvgSource: 'auto', // 'auto' | 'pixels' | 'generative' (what the SVG is made of)
  exportMode: 'simple', // 'simple' | 'optimized'
  renderBackground: true,
  exportTransparentStrokeOnly: false,
  strokeColor: null, // null = no stroke
  strokeWidth: 0.5,
  pixelScale: 100, // 1–100 % of the cell, the rest is padding
  pixelShape: 'square', // 'square' | 'circle'

  // Generative
  applyGenerative: false,
  generativeMode: 'lines',
  generativeDensity: 10, // number of spirals in "spirals" mode
  generativeRegularity: 100,
  generativeDislocate: 0,
  generativeNoiseAmplitude: 0,
  generativeNoiseFrequency: 1,
  generativePerlinAmplitude: 6,
  generativePerlinFrequency: 4,
  generativeSineAmplitude: 0,
  generativeSineFrequency: 10,
  generativeMaskOn: true,
  generativeMaskCoveringLines: 'off', // 'off' | 'top-down' | 'bottom-up'
  generativeMaskCoverPadding: 0,
  generativeRotation: 0,
  generativeCenterX: 0.5,
  generativeCenterY: 0.5,
  generativeLinesPerspective: false,
  generativeRenderBackground: true,
  generativeParticleTilt: 50,
  generativeParticleGrain: 0,
  generativeParticleRotation: 0,
  generativeParticleSmoothness: 100,
  generativeParticleWindX: 0,
  generativeParticleWindY: 0,
  generativeParticlePerlinAmp: 0,
  generativeParticlePerlinFreq: 4,
  generativeSeparation: 0,
  generativeCohesion: 0,
  generativeAlignment: 0,
  generativeAvoidLines: 0,
  generativeSimulationLength: 2000,
  generativeParticleLifetime: 0,
  generativeSpawnMode: 'once', // 'once' | 'respawn' | 'drip'
  generativeSpawnInterval: 50,
  generativeMaxParticles: 2000,
  generativeTopomapSmoothness: 50,
  generativeSpiralDent: 50,
  generativeSpiralTurns: 5,
  generativeSpiralSize: 50,
  generativeSpiralSizeVariance: 50,
  generativeSpiralDepthMask: true,
  generativeSeed: 0,
  generativeTime: 0,

  // Animate page
  page: 'dither', // 'dither' | 'animate'
  animateGridEnabled: false,
  animateGridCols: 3,
  animateGridRows: 3,
  animateGridPadding: 4,
  animateGridMargin: 0,
  animateGridReverse: true,
  animateGridCorners: false, // crosses where the grid lines meet
  animateGridCornerSize: 6,
  animateGridCornerColor: '#ffffff',
  animateBgColor: '#0a0a0a',
  animateKentos: [],
});

const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS);

/** Settings that belong to the app as a whole rather than to one image layer. */
const APP_LEVEL_KEYS = new Set([
  'page',
  'exportOpen',
  'animateGridEnabled',
  'animateGridCols',
  'animateGridRows',
  'animateGridPadding',
  'animateGridMargin',
  'animateGridReverse',
  'animateGridCorners',
  'animateGridCornerSize',
  'animateGridCornerColor',
  'animateBgColor',
  'animateKentos',
]);

/** Keys that are remembered per layer when you switch between images. */
export const LAYER_KEYS = SETTING_KEYS.filter((k) => !APP_LEVEL_KEYS.has(k));

/**
 * Keys that change the rendered preview. Anything else (export options, page,
 * animate grid) can change without re-rendering the image.
 */
export const RENDER_KEYS = [
  'applyDithering', 'method', 'resolution', 'threshold', 'contrast', 'brightness',
  'levelsBlack', 'levelsWhite', 'levelsGamma', 'usePalette', 'colorPalette',
  'canvasBgColor', 'accentColor', 'removeBg', 'removeBgThreshold', 'keepFg', 'keepFgThreshold',
  'applyGenerative', 'strokeWidth',
  ...SETTING_KEYS.filter((k) => k.startsWith('generative') && k !== 'generativeRenderBackground'),
];

/**
 * Read a stored settings object (current or older format) and return only the
 * values it actually sets, under today's key names. Unknown keys are dropped.
 */
export function normalizeSettings(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const s = { ...raw };

  // Migrations from older saves
  if (s.removeBg == null && s.transparentBg != null) s.removeBg = s.transparentBg;
  if (s.canvasBgColor == null && s.previewBgWhite != null) {
    s.canvasBgColor = s.previewBgWhite ? '#ffffff' : '#0a0a0a';
  }
  if (s.generativePerlinFrequency == null) {
    if (s.generativeNoiseZoom != null) {
      s.generativePerlinFrequency = s.generativeNoiseZoom;
    } else if (s.generativeNoiseResX != null || s.generativeNoiseResY != null) {
      const x = Number(s.generativeNoiseResX);
      const y = Number(s.generativeNoiseResY);
      s.generativePerlinFrequency = s.generativeNoiseResX != null && s.generativeNoiseResY != null
        ? Math.round((x + y) / 2)
        : (s.generativeNoiseResX != null ? x : y);
    }
  }
  if (s.generativePerlinAmplitude == null && s.generativeAmplitude != null) {
    s.generativePerlinAmplitude = s.generativeAmplitude;
  }

  const out = {};
  for (const key of SETTING_KEYS) {
    const value = s[key];
    if (key === 'strokeColor') {
      if (value !== undefined) out.strokeColor = value; // null means "no stroke"
    } else if (value != null) {
      out[key] = value;
    }
  }
  if (out.colorPalette && !Array.isArray(out.colorPalette)) delete out.colorPalette;
  if (out.animateKentos) {
    out.animateKentos = Array.isArray(out.animateKentos)
      ? out.animateKentos.map((k) => ({ ...k, svgUrl: null })) // blob URLs don't survive a reload
      : [];
  }
  return out;
}

export function pickKeys(obj, keys) {
  const out = {};
  for (const k of keys) out[k] = obj[k];
  return out;
}

/** What gets written to localStorage (blob URLs stripped). */
export function serializeSettings(settings) {
  return {
    ...settings,
    animateKentos: settings.animateKentos.map(({ svgUrl: _ignored, ...rest }) => rest),
  };
}

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn(`Could not save ${key}`, e);
  }
}

export function loadSettings() {
  return { ...DEFAULT_SETTINGS, ...normalizeSettings(readJson(SETTINGS_STORAGE_KEY)) };
}

export function saveSettings(settings) {
  writeJson(SETTINGS_STORAGE_KEY, serializeSettings(settings));
}

export function loadPresets() {
  const presets = readJson(PRESETS_STORAGE_KEY);
  return Array.isArray(presets) ? presets : [];
}

export function savePresets(presets) {
  writeJson(PRESETS_STORAGE_KEY, presets);
}

export function generateRainbowColors(count) {
  if (count <= 2) return [...BLACK_WHITE];
  const colors = ['#000000'];
  for (let i = 0; i < count - 2; i++) {
    const h = i / (count - 2);
    const s = 1;
    const l = 0.5;
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const rgb = [h + 1 / 3, h, h - 1 / 3].map((t) => Math.round(hue2rgb(p, q, t) * 255));
    colors.push('#' + rgb.map((x) => x.toString(16).padStart(2, '0')).join(''));
  }
  colors.push('#ffffff');
  return colors;
}

/**
 * Apply a partial update, keeping derived values consistent
 * (the palette follows the color count, like before).
 */
export function applyPatch(prev, patch) {
  const next = { ...prev, ...patch };
  if ('paletteCount' in patch && !('colorPalette' in patch) && patch.paletteCount !== prev.paletteCount) {
    next.colorPalette = next.paletteCount === 2
      ? [...BLACK_WHITE]
      : next.colorPalette.length !== next.paletteCount
        ? generateRainbowColors(next.paletteCount)
        : next.colorPalette;
  }
  return next;
}

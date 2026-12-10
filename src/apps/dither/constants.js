export const DITHER_METHODS = [
  { value: 'floyd-steinberg', label: 'Floyd-Steinberg' },
  { value: 'atkinson', label: 'Atkinson' },
  { value: 'jarvis-judice-ninke', label: 'Jarvis-Judice-Ninke' },
  { value: 'stucki', label: 'Stucki' },
  { value: 'burkes', label: 'Burkes' },
  { value: 'sierra', label: 'Sierra' },
  { value: 'sierra-lite', label: 'Sierra Lite' },
  { value: 'two-row-sierra', label: 'Two-Row Sierra' },
  { value: 'ordered', label: 'Ordered (Bayer)' },
];

export const GENERATIVE_MODES = [
  { value: 'lines', label: 'Lines' },
  { value: 'circles', label: 'Circles' },
  { value: 'spiral', label: 'Spiral' },
  { value: 'spirals', label: 'Spirals' },
  { value: 'particles', label: 'Particles' },
  { value: 'topomap', label: 'Topomap' },
];

// Absolute zoom levels (1 = one image pixel per screen pixel)
export const ZOOM_STEPS = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32];

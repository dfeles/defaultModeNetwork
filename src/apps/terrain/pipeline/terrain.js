// Height fields. Every generator maps a point (x, y) in [-1, 1]² to a height
// of roughly [0, 1]. The field is sampled once onto a grid, and every later
// step (lines, hidden-line removal) reads heights from that grid so that the
// lines lie exactly on the mesh used for occlusion.

import { createPerlin, fbm, ridged } from './noise';

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const TERRAIN_TYPES = [
  { id: 'mountains', label: 'Mountains (fbm)' },
  { id: 'ridges', label: 'Ridged range' },
  { id: 'peak', label: 'Single peak' },
  { id: 'volcano', label: 'Volcano / crater' },
  { id: 'dunes', label: 'Dunes' },
  { id: 'ripples', label: 'Ripples' },
  { id: 'waves', label: 'Sine waves' },
  { id: 'flat', label: 'Flat plane' },
  { id: 'image', label: 'Heightmap image' },
];

function sampleImage(img, x, y) {
  // x, y in [-1, 1] → bilinear sample of the grayscale image (0..1).
  const { width, height, data } = img;
  const fx = ((x + 1) / 2) * (width - 1);
  const fy = ((y + 1) / 2) * (height - 1);
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(fy)));
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const a = data[y0 * width + x0] * (1 - tx) + data[y0 * width + x1] * tx;
  const b = data[y1 * width + x0] * (1 - tx) + data[y1 * width + x1] * tx;
  return a * (1 - ty) + b * ty;
}

export function makeHeightFunction(t, image) {
  const noise = createPerlin(t.seed | 0);
  const noise2 = createPerlin((t.seed | 0) + 1013);
  const s = t.scale;
  const ox = t.offsetX;
  const oy = t.offsetY;

  const base = (x, y) => {
    const nx = x * s + ox;
    const ny = y * s + oy;
    switch (t.type) {
      case 'mountains':
        return fbm(noise, nx, ny, t.octaves, t.roughness) * 0.5 + 0.5;
      case 'ridges':
        return ridged(noise, nx, ny, t.octaves, t.roughness, t.sharpness);
      case 'peak': {
        const r = Math.hypot(x - t.centerX, y - t.centerY) / Math.max(0.05, t.width);
        const cone = Math.exp(-r * r * 2);
        const detail = fbm(noise, nx, ny, t.octaves, t.roughness);
        return cone * (1 + detail * t.detail);
      }
      case 'volcano': {
        const r = Math.hypot(x - t.centerX, y - t.centerY) / Math.max(0.05, t.width);
        const cone = Math.exp(-r * r * 1.6);
        const crater = t.craterDepth * Math.exp(-Math.pow(r / Math.max(0.02, t.craterSize), 2) * 3);
        const detail = fbm(noise, nx, ny, t.octaves, t.roughness);
        return Math.max(0, cone - crater) * (1 + detail * t.detail);
      }
      case 'dunes': {
        const a = (t.angle * Math.PI) / 180;
        const u = x * Math.cos(a) + y * Math.sin(a);
        const warp = fbm(noise, nx * 0.5, ny * 0.5, 3, 0.5) * t.detail * 2;
        const phase = (u * t.frequency + warp) % 1;
        const p = phase < 0 ? phase + 1 : phase;
        // Asymmetric dune profile: gentle windward slope, steep slip face.
        const profile = p < 0.8 ? p / 0.8 : (1 - p) / 0.2;
        const swell = fbm(noise2, nx, ny, 3, 0.5) * 0.5 + 0.5;
        return Math.pow(profile, 1.5) * (0.4 + 0.6 * swell);
      }
      case 'ripples': {
        const r = Math.hypot(x - t.centerX, y - t.centerY);
        const warp = fbm(noise, nx, ny, 3, 0.5) * t.detail;
        const damp = Math.exp(-r * t.damping);
        return (Math.cos((r + warp) * t.frequency * Math.PI * 2) * 0.5 + 0.5) * damp;
      }
      case 'waves': {
        const a = (t.angle * Math.PI) / 180;
        const u = x * Math.cos(a) + y * Math.sin(a);
        const v = -x * Math.sin(a) + y * Math.cos(a);
        const warp = fbm(noise, nx, ny, 3, 0.5) * t.detail;
        return Math.sin((u + warp) * t.frequency * Math.PI) * Math.cos(v * t.frequency * 0.5 * Math.PI) * 0.5 + 0.5;
      }
      case 'flat':
        return 0;
      case 'image':
        return image ? sampleImage(image, x, y) : 0;
      default:
        return 0;
    }
  };

  return (x, y) => {
    let wx = x;
    let wy = y;
    if (t.warp > 0) {
      wx += fbm(noise2, x * s * 0.7 + 3.1, y * s * 0.7 - 1.7, 3, 0.5) * t.warp;
      wy += fbm(noise2, x * s * 0.7 - 5.3, y * s * 0.7 + 2.9, 3, 0.5) * t.warp;
    }
    let h = base(wx, wy);
    h = Math.max(0, h);
    if (t.contrast !== 1) h = Math.pow(h, t.contrast);
    if (t.falloff > 0) {
      const r = t.shapeIsCircle ? Math.hypot(x, y) : Math.max(Math.abs(x), Math.abs(y));
      h *= 1 - t.falloff * smoothstep(0.35, 1, r);
    }
    if (t.seaLevel > 0) h = Math.max(0, h - t.seaLevel) / (1 - t.seaLevel);
    if (t.terraces > 1) {
      const k = h * t.terraces;
      const fl = Math.floor(k);
      const frac = k - fl;
      // Soft steps: flat treads, steep risers.
      h = (fl + smoothstep(1 - t.terraceSharpness, 1, frac)) / t.terraces;
    }
    if (t.invert) h = 1 - h;
    return h;
  };
}

// Sample the height function on an n×n grid covering [-1, 1]².
export function buildHeightGrid(terrain, n, image) {
  const fn = makeHeightFunction(terrain, image);
  const H = new Float32Array(n * n);
  let min = Infinity;
  let max = -Infinity;
  for (let j = 0; j < n; j++) {
    const y = -1 + (2 * j) / (n - 1);
    for (let i = 0; i < n; i++) {
      const x = -1 + (2 * i) / (n - 1);
      const h = fn(x, y);
      H[j * n + i] = h;
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }
  // Normalise to [0, 1] unless the field is flat.
  const range = max - min;
  if (terrain.normalize && range > 1e-6) {
    for (let k = 0; k < H.length; k++) H[k] = (H[k] - min) / range;
  }
  return { n, H, cell: 2 / (n - 1) };
}

// Height at (x, y) using the same triangulation the occlusion mesh uses:
// each cell is split along the (1,0)-(0,1) diagonal.
export function gridHeight(grid, x, y) {
  const { n, H } = grid;
  let fx = ((x + 1) / 2) * (n - 1);
  let fy = ((y + 1) / 2) * (n - 1);
  if (fx < 0) fx = 0;
  if (fy < 0) fy = 0;
  if (fx > n - 1) fx = n - 1;
  if (fy > n - 1) fy = n - 1;
  let i = Math.floor(fx);
  let j = Math.floor(fy);
  if (i >= n - 1) i = n - 2;
  if (j >= n - 1) j = n - 2;
  const u = fx - i;
  const v = fy - j;
  const h00 = H[j * n + i];
  const h10 = H[j * n + i + 1];
  const h01 = H[(j + 1) * n + i];
  const h11 = H[(j + 1) * n + i + 1];
  if (u + v <= 1) return h00 + u * (h10 - h00) + v * (h01 - h00);
  return h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11);
}

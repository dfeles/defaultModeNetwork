// Light effects, applied to the finished drawing on the page (millimetres).
//
// The drawing can be split into n colours. Each colour is a copy of every
// line, bent a little differently, the way a prism or a lens bends each
// wavelength by its own amount. Every colour becomes its own SVG layer, so
// each one is plotted with its own pen.

export const LIGHT_MODES = [
  { id: 'none', label: 'Off' },
  { id: 'prism', label: 'Prism (dispersion)' },
  { id: 'lens', label: 'Lens (chromatic aberration)' },
  { id: 'ripple', label: 'Rippled glass (refraction)' },
  { id: 'gravlens', label: 'Gravitational lens' },
];

export const LIGHT_PALETTES = [
  { id: 'spectrum', label: 'Spectrum' },
  { id: 'rgb', label: 'Red, green, blue' },
  { id: 'cmy', label: 'Cyan, magenta, yellow' },
  { id: 'gradient', label: 'Two-colour blend' },
  { id: 'layer', label: 'Layer colour' },
];

const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const parseHex = (h) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h || '');
  const v = m ? parseInt(m[1], 16) : 0;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};

// Approximate colour of light at wavelength `nm` (380 to 700).
function wavelengthColor(nm) {
  let r = 0;
  let g = 0;
  let b = 0;
  if (nm < 440) [r, g, b] = [(440 - nm) / 60, 0, 1];
  else if (nm < 490) [r, g, b] = [0, (nm - 440) / 50, 1];
  else if (nm < 510) [r, g, b] = [0, 1, (510 - nm) / 20];
  else if (nm < 580) [r, g, b] = [(nm - 510) / 70, 1, 0];
  else if (nm < 645) [r, g, b] = [1, (645 - nm) / 65, 0];
  else [r, g, b] = [1, 0, 0];
  // Darken a little so light colours still read as ink on white paper.
  const k = 0.85;
  return hex(r * 255 * k, g * 255 * k, b * 255 * k);
}

const NAMED = {
  rgb: [['red', '#d11f1f'], ['green', '#1f9e3a'], ['blue', '#1f43d1']],
  cmy: [['cyan', '#00a3d9'], ['magenta', '#d9008c'], ['yellow', '#e0b800']],
};

// t runs from 0 (red, bent least) to 1 (violet, bent most).
export function lightColors(L, layerColor) {
  const n = Math.max(1, Math.min(16, Math.round(L.colors)));
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    let color;
    let name;
    if (L.palette === 'spectrum') {
      const nm = 680 - t * 280;
      color = wavelengthColor(nm);
      name = `${Math.round(nm)} nm`;
    } else if (L.palette === 'rgb' || L.palette === 'cmy') {
      const list = NAMED[L.palette];
      [name, color] = list[i % list.length];
    } else if (L.palette === 'gradient') {
      const a = parseHex(L.colorA);
      const b = parseHex(L.colorB);
      color = hex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
      name = color;
    } else {
      color = layerColor;
      name = `copy ${i + 1}`;
    }
    out.push({ t, color, name });
  }
  return out;
}

// Insert points so no segment is longer than `maxSeg` mm: the warps below
// are not straight-line preserving.
function densify(p, maxSeg) {
  const out = [p[0], p[1]];
  for (let k = 2; k < p.length; k += 2) {
    const x0 = p[k - 2];
    const y0 = p[k - 1];
    const x1 = p[k];
    const y1 = p[k + 1];
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / maxSeg));
    for (let s = 1; s <= steps; s++) out.push(x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps);
  }
  return out;
}

// Build the warp for one colour. Returns a function (x, y) → [x, y] or null
// to drop the point, plus an optional second warp for the inner image of a
// gravitational lens.
function makeWarps(L, t, page) {
  const [pw, ph] = page;
  const cx = pw / 2 + (L.cx * pw) / 2;
  const cy = ph / 2 + (L.cy * ph) / 2;
  const a = (L.angle * Math.PI) / 180;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const centred = 2 * t - 1; // -1 … 1
  const k = 1 + L.dispersion * centred; // per-colour strength
  switch (L.mode) {
    case 'prism': {
      const d = L.amount * centred;
      return [(x, y) => [x + ux * d, y + uy * d]];
    }
    case 'lens': {
      // Radial: each colour focuses at a slightly different scale, plus
      // barrel (or pincushion) distortion that grows towards the rim.
      const s = 1 + (L.amount / 100) * centred;
      const R = Math.max(pw, ph) / 2;
      const barrel = L.barrel * k;
      return [
        (x, y) => {
          const dx = x - cx;
          const dy = y - cy;
          const r2 = (dx * dx + dy * dy) / (R * R);
          const f = s * (1 + barrel * r2);
          return [cx + dx * f, cy + dy * f];
        },
      ];
    }
    case 'ripple': {
      // Light through a sheet of glass with parallel sine ripples: each point
      // is pushed along the ripple slope, more for bluer light.
      const amp = L.amount * k;
      const w = (2 * Math.PI) / Math.max(1, L.period);
      return [
        (x, y) => {
          const u = (x - cx) * ux + (y - cy) * uy;
          const d = amp * Math.cos(u * w);
          return [x + ux * d, y + uy * d];
        },
      ];
    }
    case 'gravlens': {
      // Point-mass lens. A source at distance β from the lens appears at
      // θ± = (β ± √(β² + 4θE²)) / 2 along the same line, θE being the
      // Einstein radius. θ+ is the outer image, θ- the inner, flipped one.
      const thetaE = Math.max(0.01, L.amount * k);
      const shadow = L.shadow * thetaE;
      const image = (sign) => (x, y) => {
        const dx = x - cx;
        const dy = y - cy;
        const b = Math.hypot(dx, dy);
        if (b < 1e-9) return null;
        const th = (b + sign * Math.sqrt(b * b + 4 * thetaE * thetaE)) / 2;
        if (Math.abs(th) < shadow) return null;
        const f = th / b;
        return [cx + dx * f, cy + dy * f];
      };
      return L.innerImage ? [image(1), image(-1)] : [image(1)];
    }
    default:
      return [(x, y) => [x, y]];
  }
}

// Apply a warp to a polyline, splitting it where points are dropped or where
// the warped line jumps (a fold of the mapping).
function warpPath(p, warp, maxJump) {
  const out = [];
  let cur = [];
  let px = 0;
  let py = 0;
  for (let k = 0; k < p.length; k += 2) {
    const q = warp(p[k], p[k + 1]);
    if (!q || (cur.length && Math.hypot(q[0] - px, q[1] - py) > maxJump)) {
      if (cur.length >= 4) out.push(Float64Array.from(cur));
      cur = [];
    }
    if (q) {
      cur.push(q[0], q[1]);
      px = q[0];
      py = q[1];
    }
  }
  if (cur.length >= 4) out.push(Float64Array.from(cur));
  return out;
}

// Split every layer into one layer per colour and bend it.
// `clip(path)` returns the parts of a path inside the page margins.
export function applyLight(layerDefs, perLayer, L, page, clip) {
  if (!L || L.mode === 'none') return { layerDefs, perLayer };
  const defs = [];
  const map = new Map();
  for (const def of layerDefs) {
    const src = (perLayer.get(def.id) || []).map((p) => densify(p, 0.5));
    const colors = lightColors(L, def.color);
    colors.forEach((c, i) => {
      const id = colors.length > 1 ? `${def.id}-c${i + 1}` : def.id;
      const name = colors.length > 1 ? `${def.name} · ${i + 1}/${colors.length} ${c.name}` : def.name;
      defs.push({ id, name, color: L.palette === 'layer' ? def.color : c.color });
      const out = [];
      for (const warp of makeWarps(L, c.t, page)) {
        for (const p of src) {
          for (const piece of warpPath(p, warp, 6)) {
            for (const part of clip(piece)) out.push(part);
          }
        }
      }
      map.set(id, out);
    });
  }
  return { layerDefs: defs, perLayer: map };
}

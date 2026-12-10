// Fog: lines dissolve into increasingly sparse dashes, then into nothing.
// Works on page-space polylines (mm) that carry a fog amount per vertex.

import { mulberry32 } from './noise';

const smooth = (a, b, x) => {
  if (b <= a) return x >= b ? 1 : 0;
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Fog amount for a point from its normalised depth (0 near, 1 far) and
// normalised height (0 lowest, 1 highest) and distance from the centre of
// the shape (0 centre, 1 edge).
export function fogAmount(fog, depth01, height01, edge01 = 0) {
  let t;
  switch (fog.mode) {
    case 'valley':
      t = 1 - height01;
      break;
    case 'peaks':
      t = height01;
      break;
    case 'edge':
    case 'edge-square':
      t = edge01;
      break;
    case 'distance+edge':
      t = Math.max(depth01, edge01);
      break;
    case 'distance+valley':
      t = Math.max(depth01, 1 - height01);
      break;
    case 'distance':
    default:
      t = depth01;
  }
  let f = smooth(fog.start, fog.end, t);
  if (fog.curve !== 1) f = Math.pow(f, fog.curve);
  return Math.min(1, f * fog.density);
}

// pts: Float64Array [x0, y0, x1, y1, ...]; fogs: per-vertex fog in [0, 1].
// Returns an array of Float64Array dashes.
export function dashPolyline(pts, fogs, fog, seed) {
  const n = pts.length / 2;
  if (n < 2) return [];
  let maxF = 0;
  let minF = 1;
  for (let k = 0; k < n; k++) {
    if (fogs[k] > maxF) maxF = fogs[k];
    if (fogs[k] < minF) minF = fogs[k];
  }
  if (maxF < 0.002) return [pts];
  if (minF > 0.998) return [];

  const cum = new Float64Array(n);
  for (let k = 1; k < n; k++) {
    cum[k] = cum[k - 1] + Math.hypot(pts[2 * k] - pts[2 * k - 2], pts[2 * k + 1] - pts[2 * k - 1]);
  }
  const total = cum[n - 1];
  if (total <= 0) return [];

  // Segment index k with cum[k] <= s < cum[k + 1] (binary search).
  const locate = (s) => {
    let lo = 0;
    let hi = n - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (cum[mid] <= s) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const pointAt = (s, out) => {
    const k = locate(s);
    const len = cum[k + 1] - cum[k];
    const t = len > 0 ? Math.min(1, Math.max(0, (s - cum[k]) / len)) : 0;
    out[0] = pts[2 * k] + (pts[2 * k + 2] - pts[2 * k]) * t;
    out[1] = pts[2 * k + 1] + (pts[2 * k + 3] - pts[2 * k + 1]) * t;
    return fogs[k] + (fogs[k + 1] - fogs[k]) * t;
  };
  const tmp = [0, 0];
  const slice = (s0, s1) => {
    const a = Math.max(0, s0);
    const b = Math.min(total, s1);
    if (b - a <= 1e-6) return null;
    const out = [];
    pointAt(a, tmp);
    out.push(tmp[0], tmp[1]);
    let k = locate(a) + 1;
    while (k < n && cum[k] < b) {
      out.push(pts[2 * k], pts[2 * k + 1]);
      k++;
    }
    pointAt(b, tmp);
    out.push(tmp[0], tmp[1]);
    return Float64Array.from(out);
  };

  const rand = mulberry32(seed);
  const P = Math.max(0.2, fog.period);
  const dashes = [];
  // Random phase per line so neighbouring lines don't dash in step.
  let s = -rand() * P * fog.jitter;
  let guard = 0;
  while (s < total && guard++ < 200000) {
    const f = pointAt(Math.max(0, s), tmp);
    let dash;
    let period;
    if (fog.style === 'stipple') {
      dash = fog.dashLength;
      period = f >= 0.999 ? P * 4 : dash / Math.max(1e-3, 1 - f);
      period = Math.min(period, P * 40);
      if (f >= 0.999) dash = 0;
    } else {
      period = P * (1 + fog.growth * f);
      dash = (1 - f) * period;
    }
    // A little randomness in each dash keeps the fade organic.
    const wobble = 1 + (rand() - 0.5) * fog.jitter * 0.6;
    period *= wobble;
    if (f < 0.002) {
      // Fully clear: draw solid until fog starts again.
      let e = s;
      const step = P * 0.5;
      while (e < total) {
        const fe = pointAt(Math.min(total, e + step), tmp);
        e += step;
        if (fe >= 0.002) break;
      }
      const d = slice(s, Math.min(e, total));
      if (d) dashes.push(d);
      s = e;
      continue;
    }
    if (dash >= fog.minDash) {
      const d = slice(s, s + dash);
      if (d) dashes.push(d);
    }
    s += Math.max(period, 0.05);
  }
  return dashes;
}

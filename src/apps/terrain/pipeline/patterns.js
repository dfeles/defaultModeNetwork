// Wireframe patterns. Each pattern produces curves in the flat (x, y) domain
// [-1, 1]²; they are lifted onto the terrain afterwards. Curves are densely
// sampled so they follow the surface between grid vertices.

export const PATTERN_TYPES = [
  { id: 'lines', label: 'Parallel lines' },
  { id: 'grid', label: 'Grid' },
  { id: 'triangles', label: 'Triangle grid' },
  { id: 'radial', label: 'Radial spokes' },
  { id: 'circles', label: 'Concentric circles' },
  { id: 'polar', label: 'Polar grid (spokes + circles)' },
  { id: 'spiral', label: 'Spiral' },
  { id: 'wavy', label: 'Wavy lines' },
  { id: 'contours', label: 'Contours (elevation)' },
];

const DEG = Math.PI / 180;

export function makeInside(shape) {
  if (shape === 'circle') return (x, y) => x * x + y * y <= 1;
  return (x, y) => x >= -1 && x <= 1 && y >= -1 && y <= 1;
}

// Split a sampled curve into the pieces that lie inside the domain, with the
// crossing points refined by bisection so edges land exactly on the border.
function clipCurve(pts, inside, out) {
  let cur = null;
  let prev = null;
  let prevIn = false;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k];
    const isIn = inside(p[0], p[1]);
    if (k > 0 && isIn !== prevIn) {
      let a = prev;
      let b = p;
      let aIn = prevIn;
      for (let it = 0; it < 18; it++) {
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (inside(m[0], m[1]) === aIn) a = m;
        else b = m;
      }
      const edge = aIn ? a : b;
      if (isIn) {
        cur = [edge];
      } else if (cur) {
        cur.push(edge);
        if (cur.length > 1) out.push(cur);
        cur = null;
      }
    }
    if (isIn) {
      if (!cur) cur = [];
      cur.push(p);
    }
    prev = p;
    prevIn = isIn;
  }
  if (cur && cur.length > 1) out.push(cur);
}

function sampleParam(fn, t0, t1, approxLen, ds) {
  const n = Math.max(2, Math.ceil(approxLen / ds));
  const pts = new Array(n + 1);
  for (let k = 0; k <= n; k++) pts[k] = fn(t0 + ((t1 - t0) * k) / n);
  return pts;
}

// A family of parallel lines at `angleDeg`, one of them through (cx, cy).
function parallelLines(angleDeg, count, ds, wave, cx = 0, cy = 0) {
  const a = angleDeg * DEG;
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  const nx = -dy;
  const ny = dx;
  const R = Math.SQRT2 + Math.hypot(cx, cy) + 0.01;
  const spacing = 2 / Math.max(1, count);
  const curves = [];
  const kMax = Math.ceil(R / spacing);
  for (let k = -kMax; k <= kMax; k++) {
    const d = k * spacing;
    curves.push(
      sampleParam(
        (t) => {
          const off = wave ? wave.amp * Math.sin(t * wave.freq * Math.PI + k * wave.phase) : 0;
          return [cx + dx * t + nx * (d + off), cy + dy * t + ny * (d + off)];
        },
        -R,
        R,
        2 * R * (wave ? 1 + wave.amp * wave.freq : 1),
        ds
      )
    );
  }
  return curves;
}

function maxRadius(cx, cy, shape) {
  if (shape === 'circle') return 1 + Math.hypot(cx, cy);
  return Math.max(
    Math.hypot(cx - 1, cy - 1),
    Math.hypot(cx + 1, cy - 1),
    Math.hypot(cx - 1, cy + 1),
    Math.hypot(cx + 1, cy + 1)
  );
}

function radial(L, ds, shape) {
  const R = maxRadius(L.cx, L.cy, shape);
  const curves = [];
  const r0 = Math.max(0, L.inner);
  for (let k = 0; k < L.count; k++) {
    const a = L.angle * DEG + (k / L.count) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    curves.push(sampleParam((r) => [L.cx + c * r, L.cy + s * r], r0, R, R - r0, ds));
  }
  return curves;
}

function circles(L, ds, shape) {
  const R = maxRadius(L.cx, L.cy, shape);
  const curves = [];
  for (let k = 1; k <= L.count; k++) {
    const r = Math.max(L.inner, 0) + (R - Math.max(L.inner, 0)) * (k / L.count);
    if (r <= 0) continue;
    curves.push(
      sampleParam(
        (t) => [L.cx + Math.cos(t) * r, L.cy + Math.sin(t) * r],
        L.angle * DEG,
        L.angle * DEG + Math.PI * 2,
        Math.PI * 2 * r,
        ds
      )
    );
  }
  return curves;
}

function spiral(L, ds, shape) {
  const R = maxRadius(L.cx, L.cy, shape);
  const turns = Math.max(1, L.count);
  const T = turns * Math.PI * 2;
  const r0 = Math.max(0, L.inner);
  const fn = (t) => {
    const r = r0 + (R - r0) * (t / T);
    const a = t + L.angle * DEG;
    return [L.cx + Math.cos(a) * r, L.cy + Math.sin(a) * r];
  };
  // Approximate arc length: average circumference × turns.
  return [sampleParam(fn, 0, T, Math.PI * (R + r0) * turns, ds)];
}

// Marching squares over the height grid, chained into polylines.
function contours(grid, L) {
  const { n, H } = grid;
  const levels = Math.max(1, L.count);
  const segs = [];
  const P = (i, j) => [-1 + (2 * i) / (n - 1), -1 + (2 * j) / (n - 1)];
  let lo = Infinity;
  let hi = -Infinity;
  for (let k = 0; k < H.length; k++) {
    if (H[k] < lo) lo = H[k];
    if (H[k] > hi) hi = H[k];
  }
  for (let l = 1; l <= levels; l++) {
    const iso = lo + ((hi - lo) * l) / (levels + 1);
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = H[j * n + i];
        const b = H[j * n + i + 1];
        const c = H[(j + 1) * n + i + 1];
        const d = H[(j + 1) * n + i];
        const idx = (a > iso ? 1 : 0) | (b > iso ? 2 : 0) | (c > iso ? 4 : 0) | (d > iso ? 8 : 0);
        if (idx === 0 || idx === 15) continue;
        const lerp = (p, q, hp, hq) => {
          const t = (iso - hp) / (hq - hp);
          return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        };
        const pa = P(i, j);
        const pb = P(i + 1, j);
        const pc = P(i + 1, j + 1);
        const pd = P(i, j + 1);
        const eB = () => lerp(pa, pb, a, b); // bottom edge
        const eR = () => lerp(pb, pc, b, c); // right
        const eT = () => lerp(pd, pc, d, c); // top
        const eL = () => lerp(pa, pd, a, d); // left
        const add = (p, q) => segs.push([p, q]);
        switch (idx) {
          case 1: case 14: add(eL(), eB()); break;
          case 2: case 13: add(eB(), eR()); break;
          case 3: case 12: add(eL(), eR()); break;
          case 4: case 11: add(eR(), eT()); break;
          case 6: case 9: add(eB(), eT()); break;
          case 7: case 8: add(eL(), eT()); break;
          case 5: add(eL(), eT()); add(eB(), eR()); break;
          case 10: add(eL(), eB()); add(eR(), eT()); break;
          default: break;
        }
      }
    }
  }
  return chainSegments(segs);
}

function chainSegments(segs) {
  const key = (p) => `${Math.round(p[0] * 1e6)},${Math.round(p[1] * 1e6)}`;
  const ends = new Map();
  segs.forEach((s, idx) => {
    for (const e of [0, 1]) {
      const k = key(s[e]);
      if (!ends.has(k)) ends.set(k, []);
      ends.get(k).push(idx);
    }
  });
  const used = new Uint8Array(segs.length);
  const curves = [];
  const extend = (line, atEnd) => {
    for (;;) {
      const tip = atEnd ? line[line.length - 1] : line[0];
      const cands = ends.get(key(tip)) || [];
      let found = -1;
      for (const c of cands) if (!used[c]) { found = c; break; }
      if (found < 0) return;
      used[found] = 1;
      const s = segs[found];
      const next = key(s[0]) === key(tip) ? s[1] : s[0];
      if (atEnd) line.push(next);
      else line.unshift(next);
    }
  };
  for (let s = 0; s < segs.length; s++) {
    if (used[s]) continue;
    used[s] = 1;
    const line = [segs[s][0], segs[s][1]];
    extend(line, true);
    extend(line, false);
    curves.push(line);
  }
  return curves;
}

// Densify a polyline so no step is longer than ds (contours come one point
// per grid cell, which is fine, but keep the guarantee for every pattern).
function densify(pts, ds) {
  const out = [pts[0]];
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1];
    const b = pts[k];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.ceil(len / ds);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

export function buildPatternCurves(L, grid, shape, ds) {
  let raw;
  switch (L.type) {
    case 'lines':
      raw = parallelLines(L.angle, L.count, ds, null, L.cx, L.cy);
      break;
    case 'grid':
      raw = [
        ...parallelLines(L.angle, L.count, ds, null, L.cx, L.cy),
        ...parallelLines(L.angle + 90, L.count, ds, null, L.cx, L.cy),
      ];
      break;
    case 'triangles':
      raw = [
        ...parallelLines(L.angle, L.count, ds, null, L.cx, L.cy),
        ...parallelLines(L.angle + 60, L.count, ds, null, L.cx, L.cy),
        ...parallelLines(L.angle + 120, L.count, ds, null, L.cx, L.cy),
      ];
      break;
    case 'radial':
      raw = radial(L, ds, shape);
      break;
    case 'circles':
      raw = circles(L, ds, shape);
      break;
    case 'polar':
      raw = [...radial({ ...L, count: L.count * 2 }, ds, shape), ...circles(L, ds, shape)];
      break;
    case 'spiral':
      raw = spiral(L, ds, shape);
      break;
    case 'wavy':
      raw = parallelLines(L.angle, L.count, ds, {
        amp: L.amplitude,
        freq: L.frequency,
        phase: L.phase,
      }, L.cx, L.cy);
      break;
    case 'contours':
      raw = contours(grid, L).map((c) => densify(c, ds));
      break;
    default:
      raw = [];
  }
  const inside = makeInside(shape);
  const out = [];
  for (const c of raw) clipCurve(c, inside, out);
  return out;
}

// The outline of the domain (the terrain's edge), sampled.
export function boundaryCurves(shape, ds) {
  if (shape === 'circle') {
    return [sampleParam((t) => [Math.cos(t), Math.sin(t)], 0, Math.PI * 2, Math.PI * 2, ds)];
  }
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]];
  return [densify(corners, ds)];
}

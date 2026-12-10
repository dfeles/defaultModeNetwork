// Plotter path optimisation on page-space polylines (Float64Array x,y,...):
// clipping to the drawable area, simplification, dropping specks, joining
// paths whose ends touch, and ordering to cut pen-up travel.

const len = (p) => {
  let L = 0;
  for (let k = 2; k < p.length; k += 2) L += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
  return L;
};
export const polylineLength = len;

// Ramer-Douglas-Peucker, iterative.
export function simplify(p, tol) {
  const n = p.length / 2;
  if (n <= 2 || tol <= 0) return p;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  const tol2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = p[2 * a];
    const ay = p[2 * a + 1];
    const dx = p[2 * b] - ax;
    const dy = p[2 * b + 1] - ay;
    const L2 = dx * dx + dy * dy;
    let maxD = -1;
    let idx = -1;
    for (let k = a + 1; k < b; k++) {
      const px = p[2 * k] - ax;
      const py = p[2 * k + 1] - ay;
      let d2;
      if (L2 === 0) d2 = px * px + py * py;
      else {
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / L2));
        const ex = px - t * dx;
        const ey = py - t * dy;
        d2 = ex * ex + ey * ey;
      }
      if (d2 > maxD) {
        maxD = d2;
        idx = k;
      }
    }
    if (maxD > tol2 && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const out = [];
  for (let k = 0; k < n; k++) if (keep[k]) out.push(p[2 * k], p[2 * k + 1]);
  return Float64Array.from(out);
}

// Clip a polyline to an axis-aligned rectangle; returns pieces.
export function clipToRect(p, r) {
  const inside = (x, y) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
  const out = [];
  let cur = null;
  for (let k = 0; k < p.length / 2; k++) {
    const x = p[2 * k];
    const y = p[2 * k + 1];
    if (k === 0) {
      if (inside(x, y)) cur = [x, y];
      continue;
    }
    const px = p[2 * k - 2];
    const py = p[2 * k - 1];
    // Liang-Barsky on the segment.
    const dx = x - px;
    const dy = y - py;
    let t0 = 0;
    let t1 = 1;
    const edges = [
      [-dx, px - r.x0],
      [dx, r.x1 - px],
      [-dy, py - r.y0],
      [dy, r.y1 - py],
    ];
    let ok = true;
    for (const [pp, q] of edges) {
      if (pp === 0) {
        if (q < 0) ok = false;
      } else {
        const t = q / pp;
        if (pp < 0) t0 = Math.max(t0, t);
        else t1 = Math.min(t1, t);
      }
    }
    if (!ok || t0 > t1) {
      if (cur && cur.length > 2) out.push(Float64Array.from(cur));
      cur = null;
      continue;
    }
    const sx = px + dx * t0;
    const sy = py + dy * t0;
    const ex = px + dx * t1;
    const ey = py + dy * t1;
    if (!cur) cur = [sx, sy];
    cur.push(ex, ey);
    if (t1 < 1) {
      out.push(Float64Array.from(cur));
      cur = null;
    }
  }
  if (cur && cur.length > 2) out.push(Float64Array.from(cur));
  return out;
}

const reverse = (p) => {
  const out = new Float64Array(p.length);
  const n = p.length / 2;
  for (let k = 0; k < n; k++) {
    out[2 * k] = p[2 * (n - 1 - k)];
    out[2 * k + 1] = p[2 * (n - 1 - k) + 1];
  }
  return out;
};

// Greedy nearest-neighbour ordering with path reversal, using a uniform grid
// over the endpoints. Paths whose ends are within `joinDist` are joined into
// one continuous stroke.
export function orderPaths(paths, { joinDist = 0, start = [0, 0], bounds }) {
  const m = paths.length;
  if (m === 0) return { paths: [], travel: [], travelLength: 0 };
  const W = Math.max(1, bounds.x1 - bounds.x0);
  const Hh = Math.max(1, bounds.y1 - bounds.y0);
  const cells = Math.max(8, Math.min(256, Math.round(Math.sqrt(m) * 1.5)));
  const cs = Math.max(W, Hh) / cells;
  const gw = Math.ceil(W / cs) + 1;
  const gh = Math.ceil(Hh / cs) + 1;
  const grid = new Array(gw * gh);
  const cellOf = (x, y) => {
    const cx = Math.max(0, Math.min(gw - 1, Math.floor((x - bounds.x0) / cs)));
    const cy = Math.max(0, Math.min(gh - 1, Math.floor((y - bounds.y0) / cs)));
    return [cx, cy];
  };
  for (let i = 0; i < m; i++) {
    const p = paths[i];
    const n = p.length;
    for (const end of [0, 1]) {
      const x = end ? p[n - 2] : p[0];
      const y = end ? p[n - 1] : p[1];
      const [cx, cy] = cellOf(x, y);
      const k = cy * gw + cx;
      (grid[k] || (grid[k] = [])).push(i * 2 + end);
    }
  }
  const used = new Uint8Array(m);
  let remaining = m;

  const nearest = (x, y) => {
    const [cx, cy] = cellOf(x, y);
    let best = -1;
    let bestD = Infinity;
    const maxR = Math.max(gw, gh);
    for (let r = 0; r <= maxR; r++) {
      if (best >= 0 && (r - 1) * cs > Math.sqrt(bestD)) break;
      for (let yy = cy - r; yy <= cy + r; yy++) {
        if (yy < 0 || yy >= gh) continue;
        const ring = yy === cy - r || yy === cy + r;
        for (let xx = cx - r; xx <= cx + r; xx += ring ? 1 : 2 * r || 1) {
          if (xx < 0 || xx >= gw) continue;
          const list = grid[yy * gw + xx];
          if (!list) continue;
          for (let q = list.length - 1; q >= 0; q--) {
            const e = list[q];
            const i = e >> 1;
            if (used[i]) {
              // Lazy removal keeps later scans short.
              list[q] = list[list.length - 1];
              list.pop();
              continue;
            }
            const p = paths[i];
            const ex = e & 1 ? p[p.length - 2] : p[0];
            const ey = e & 1 ? p[p.length - 1] : p[1];
            const d = (ex - x) * (ex - x) + (ey - y) * (ey - y);
            if (d < bestD) {
              bestD = d;
              best = e;
            }
          }
        }
      }
    }
    return [best, bestD];
  };

  const out = [];
  const travel = [];
  let travelLength = 0;
  let x = start[0];
  let y = start[1];
  let current = null;
  const join2 = joinDist * joinDist;
  while (remaining > 0) {
    const [e, d2] = nearest(x, y);
    if (e < 0) break;
    const i = e >> 1;
    used[i] = 1;
    remaining--;
    const p = e & 1 ? reverse(paths[i]) : paths[i];
    if (current && d2 <= join2) {
      // Continue the stroke without lifting the pen.
      const merged = new Float64Array(current.length + p.length - 2);
      merged.set(current);
      merged.set(p.subarray(2), current.length);
      current = merged;
    } else {
      if (current) out.push(current);
      travel.push(x, y, p[0], p[1]);
      travelLength += Math.sqrt(d2);
      current = p;
    }
    x = p[p.length - 2];
    y = p[p.length - 1];
  }
  if (current) out.push(current);
  return { paths: out, travel, travelLength };
}

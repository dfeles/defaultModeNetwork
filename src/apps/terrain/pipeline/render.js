// The whole pipeline: terrain → wireframe curves → projection → hidden-line
// removal → page fitting → fog dashes → plotter optimisation.
// Pure functions with no DOM access, so it runs in a Web Worker.

import { buildHeightGrid, gridHeight } from './terrain';
import { buildPatternCurves, boundaryCurves, PATTERN_TYPES } from './patterns';
import { makeCamera } from './camera';
import { createDepthBuffer, rasterTriangle, isVisible } from './zbuffer';
import { fogAmount, dashPolyline } from './fog';
import { simplify, clipToRect, orderPaths, polylineLength } from './optimize';
import { applyLight } from './light';
import { generateCity, CITY_GROUPS } from './city';

export const PAGE_SIZES = {
  A5: [148, 210],
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
  Letter: [215.9, 279.4],
  Tabloid: [279.4, 431.8],
  '9x12in': [228.6, 304.8],
  '11x14in': [279.4, 355.6],
  Square: [300, 300],
};

export function pageDimensions(page) {
  let [w, h] = page.size === 'Custom' ? [page.width, page.height] : PAGE_SIZES[page.size] || PAGE_SIZES.A4;
  const landscape = page.orientation === 'landscape';
  if ((landscape && w < h) || (!landscape && w > h)) [w, h] = [h, w];
  return [w, h];
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function renderScene(S, image) {
  const timings = {};
  let t = now();
  const shape = S.shape;
  const n = Math.max(16, Math.min(400, Math.round(S.resolution)));
  const grid = buildHeightGrid({ ...S.terrain, shapeIsCircle: shape === 'circle' }, n, image);
  const { H, cell } = grid;
  const hs = S.terrain.height;
  const baseOn = S.base.enabled;
  const baseY = -S.base.depth;
  timings.terrain = now() - t;

  t = now();
  let hMax = 0;
  for (let k = 0; k < H.length; k++) if (H[k] > hMax) hMax = H[k];
  const target = [0, (hMax * hs + (baseOn ? baseY : 0)) * 0.4, 0];
  const cam = makeCamera(S.camera, target);
  const perspective = !cam.ortho;
  const tmp = [0, 0, 0];

  // Project mesh vertices.
  const VS = new Float64Array(n * n * 3);
  const valid = new Uint8Array(n * n);
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  let dMin = Infinity;
  let dMax = -Infinity;
  const inShape = (x, y) => (shape === 'circle' ? x * x + y * y <= 1 + 1e-9 : true);
  const grow = (sx, sy) => {
    if (sx < bounds.minX) bounds.minX = sx;
    if (sx > bounds.maxX) bounds.maxX = sx;
    if (sy < bounds.minY) bounds.minY = sy;
    if (sy > bounds.maxY) bounds.maxY = sy;
  };
  for (let j = 0; j < n; j++) {
    const y = -1 + j * cell;
    for (let i = 0; i < n; i++) {
      const x = -1 + i * cell;
      const k = j * n + i;
      if (cam.project(x, H[k] * hs, y, tmp)) {
        valid[k] = 1;
        VS[3 * k] = tmp[0];
        VS[3 * k + 1] = tmp[1];
        VS[3 * k + 2] = tmp[2];
        if (inShape(x, y)) {
          grow(tmp[0], tmp[1]);
          if (tmp[2] < dMin) dMin = tmp[2];
          if (tmp[2] > dMax) dMax = tmp[2];
        }
      }
    }
  }

  // City: boxes standing on the (flat) ground.
  let city = null;
  if (S.terrain.type === 'city') {
    city = generateCity(S.terrain, hs, shape === 'circle');
    city.proj = city.quads.map((q) => {
      const corners = [];
      for (const [x, y, z] of q) {
        const out = [0, 0, 0];
        if (!cam.project(x, y, z, out)) return null;
        grow(out[0], out[1]);
        if (out[2] < dMin) dMin = out[2];
        if (out[2] > dMax) dMax = out[2];
        corners.push(out);
      }
      return corners;
    });
  }

  // Skirt (the sides of the block) when the base is on.
  const skirt = [];
  const boundary = boundaryCurves(shape, cell)[0];
  if (baseOn) {
    for (const p of boundary) {
      const top = [p[0], gridHeight(grid, p[0], p[1]) * hs, p[1]];
      const bot = [p[0], baseY, p[1]];
      const a = [0, 0, 0];
      const b = [0, 0, 0];
      const okA = cam.project(top[0], top[1], top[2], a);
      const okB = cam.project(bot[0], bot[1], bot[2], b);
      skirt.push(okA && okB ? [a, b] : null);
      if (okB) grow(b[0], b[1]);
      if (okB && b[2] > dMax) dMax = b[2];
    }
  }
  if (!isFinite(bounds.minX)) {
    return { empty: true, page: pageDimensions(S.page), layers: [], travel: new Float64Array(0), stats: {}, timings };
  }

  // Depth buffer.
  const zbuf = createDepthBuffer(bounds, Math.round(S.hidden.quality));
  if (S.hidden.enabled) {
    const A = [0, 0, 0];
    const B = [0, 0, 0];
    const C = [0, 0, 0];
    const tri = (ka, kb, kc) => {
      if (!valid[ka] || !valid[kb] || !valid[kc]) return;
      A[0] = VS[3 * ka]; A[1] = VS[3 * ka + 1]; A[2] = VS[3 * ka + 2];
      B[0] = VS[3 * kb]; B[1] = VS[3 * kb + 1]; B[2] = VS[3 * kb + 2];
      C[0] = VS[3 * kc]; C[1] = VS[3 * kc + 1]; C[2] = VS[3 * kc + 2];
      let mask = null;
      if (shape === 'circle') {
        const xy = (k) => [-1 + (k % n) * cell, -1 + Math.floor(k / n) * cell];
        const pa = xy(ka);
        const pb = xy(kb);
        const pc = xy(kc);
        const r = (p) => Math.hypot(p[0], p[1]);
        const ra = r(pa);
        const rb = r(pb);
        const rc = r(pc);
        if (Math.min(ra, rb, rc) > 1 + cell * 1.5) return;
        if (Math.max(ra, rb, rc) > 1) {
          mask = (q0, q1, q2) => {
            const x = q0 * pa[0] + q1 * pb[0] + q2 * pc[0];
            const y = q0 * pa[1] + q1 * pb[1] + q2 * pc[1];
            return x * x + y * y <= 1;
          };
        }
      }
      rasterTriangle(zbuf, A, B, C, perspective, mask);
    };
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const k00 = j * n + i;
        const k10 = k00 + 1;
        const k01 = k00 + n;
        const k11 = k01 + 1;
        tri(k00, k10, k01);
        tri(k11, k01, k10);
      }
    }
    if (city) {
      for (const Q of city.proj) {
        if (!Q) continue;
        rasterTriangle(zbuf, Q[0], Q[1], Q[2], perspective, null);
        rasterTriangle(zbuf, Q[0], Q[2], Q[3], perspective, null);
      }
    }
    for (let s = 0; s + 1 < skirt.length; s++) {
      const q0 = skirt[s];
      const q1 = skirt[s + 1];
      if (!q0 || !q1) continue;
      rasterTriangle(zbuf, q0[0], q1[0], q1[1], perspective, null);
      rasterTriangle(zbuf, q0[0], q1[1], q0[1], perspective, null);
    }
  }
  timings.depth = now() - t;

  // Build curves.
  t = now();
  const ds = cell * 0.5;
  const layerDefs = [];
  const curves = []; // { layer, kind, pts }
  S.layers.forEach((L, idx) => {
    if (!L.enabled) return;
    const label = (PATTERN_TYPES.find((p) => p.id === L.type) || {}).label || L.type;
    const id = `layer${idx + 1}`;
    layerDefs.push({ id, name: `${layerDefs.length + 1} - ${label}`, color: L.color });
    for (const c of buildPatternCurves(L, grid, shape, ds)) curves.push({ layer: id, kind: 'surface', pts: c });
  });
  if (S.outline.enabled || baseOn) {
    const id = 'edge';
    layerDefs.push({ id, name: `${layerDefs.length + 1} - outline and base`, color: S.outline.color });
    curves.push({ layer: id, kind: 'surface', pts: boundary });
    if (baseOn) {
      curves.push({ layer: id, kind: 'world', pts: boundary.map((p) => [p[0], baseY, p[1]]) });
      // Vertical side lines: evenly spaced along the edge, plus the corners.
      const cum = [0];
      for (let k = 1; k < boundary.length; k++) {
        cum.push(cum[k - 1] + Math.hypot(boundary[k][0] - boundary[k - 1][0], boundary[k][1] - boundary[k - 1][1]));
      }
      const total = cum[cum.length - 1];
      const picks = new Set();
      const count = Math.max(0, Math.round(S.base.sideLines));
      for (let q = 0; q < count; q++) {
        const target2 = (q / count) * total;
        let k = 0;
        while (k < cum.length - 1 && cum[k] < target2) k++;
        picks.add(k % (boundary.length - 1));
      }
      if (shape === 'square') {
        const per = (boundary.length - 1) / 4;
        for (let c = 0; c < 4; c++) picks.add(Math.round(c * per));
      }
      for (const k of picks) {
        const p = boundary[k];
        const top = gridHeight(grid, p[0], p[1]) * hs;
        const steps = Math.max(2, Math.ceil((top - baseY) / ds));
        const pts = [];
        for (let s = 0; s <= steps; s++) pts.push([p[0], top + ((baseY - top) * s) / steps, p[1]]);
        curves.push({ layer: id, kind: 'world', pts });
      }
    }
  }
  if (city) {
    const groups = new Set(city.curves.map((c) => c.group));
    for (const g of CITY_GROUPS) {
      if (!groups.has(g.id)) continue;
      layerDefs.push({ id: g.id, name: `${layerDefs.length + 1} - ${g.name}`, color: S.outline.color });
    }
    // Straight segments are only tested for occlusion at their points, so
    // split them finely.
    for (const c of city.curves) {
      const pts = [c.pts[0]];
      for (let k = 1; k < c.pts.length; k++) {
        const a = c.pts[k - 1];
        const b = c.pts[k];
        const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / ds));
        for (let q = 1; q <= steps; q++) {
          const u = q / steps;
          pts.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]);
        }
      }
      curves.push({ layer: c.group, kind: 'world', pts });
    }
  }
  timings.curves = now() - t;

  // Project curves and split into visible runs.
  t = now();
  const bias = (dMax - dMin) * 2e-4 + 1e-6;
  const hidden = S.hidden.enabled;
  const evalPoint = (curve, p, out) => {
    if (curve.kind === 'surface') {
      const h = gridHeight(grid, p[0], p[1]);
      out[3] = h;
      out[4] = p[0];
      out[5] = p[1];
      return cam.project(p[0], h * hs, p[1], out);
    }
    out[3] = Math.max(0, p[1] / (hs || 1));
    out[4] = p[0];
    out[5] = p[2];
    return cam.project(p[0], p[1], p[2], out);
  };
  const visAt = (curve, p, out) => {
    if (!evalPoint(curve, p, out)) return false;
    return !hidden || isVisible(zbuf, out[0], out[1], out[2], bias);
  };
  const mid = (a, b) => (a.length === 2 ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]);

  const runs = []; // { layer, sx:[], sy:[], d:[], h:[] }
  const P = [0, 0, 0, 0, 0, 0];
  const Q = [0, 0, 0, 0, 0, 0];
  for (const curve of curves) {
    const pts = curve.pts;
    let run = null;
    let prevVis = false;
    let prevP = null;
    const push = (r, o) => {
      r.sx.push(o[0]);
      r.sy.push(o[1]);
      r.d.push(o[2]);
      r.h.push(o[3]);
      r.x.push(o[4]);
      r.y.push(o[5]);
    };
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k];
      const vis = visAt(curve, p, P);
      if (k > 0 && vis !== prevVis) {
        // Refine the transition.
        let a = prevP;
        let b = p;
        for (let it = 0; it < 8; it++) {
          const m = mid(a, b);
          if (visAt(curve, m, Q) === prevVis) a = m;
          else b = m;
        }
        const edge = prevVis ? a : b;
        if (evalPoint(curve, edge, Q)) {
          if (prevVis && run) push(run, Q);
          if (vis) {
            run = { layer: curve.layer, sx: [], sy: [], d: [], h: [], x: [], y: [] };
            push(run, Q);
          }
        }
        if (prevVis && run) {
          if (run.sx.length > 1) runs.push(run);
          run = null;
        }
      }
      if (vis) {
        if (!run) run = { layer: curve.layer, sx: [], sy: [], d: [], h: [], x: [], y: [] };
        push(run, P);
      }
      prevVis = vis;
      prevP = p;
    }
    if (run && run.sx.length > 1) runs.push(run);
  }
  timings.hidden = now() - t;

  // Fit onto the page.
  t = now();
  const [pw, ph] = pageDimensions(S.page);
  const m = S.page.margin;
  let bx0 = Infinity;
  let by0 = Infinity;
  let bx1 = -Infinity;
  let by1 = -Infinity;
  for (const r of runs) {
    for (let k = 0; k < r.sx.length; k++) {
      if (r.sx[k] < bx0) bx0 = r.sx[k];
      if (r.sx[k] > bx1) bx1 = r.sx[k];
      if (r.sy[k] < by0) by0 = r.sy[k];
      if (r.sy[k] > by1) by1 = r.sy[k];
    }
  }
  if (!isFinite(bx0)) {
    bx0 = bounds.minX; bx1 = bounds.maxX; by0 = bounds.minY; by1 = bounds.maxY;
  }
  const availW = Math.max(1, pw - 2 * m);
  const availH = Math.max(1, ph - 2 * m);
  const scale = Math.min(availW / (bx1 - bx0 || 1), availH / (by1 - by0 || 1)) * S.page.zoom;
  const cx = (bx0 + bx1) / 2;
  const cy = (by0 + by1) / 2;
  const offX = pw / 2 + S.page.offsetX;
  const offY = ph / 2 + S.page.offsetY;
  const rect = { x0: m, y0: m, x1: pw - m, y1: ph - m };

  const depthRange = dMax - dMin || 1;
  const fogOn = S.fog.enabled;
  const perLayer = new Map(layerDefs.map((l) => [l.id, []]));
  let runIndex = 0;
  for (const r of runs) {
    runIndex++;
    const nPts = r.sx.length;
    const pts = new Float64Array(nPts * 2);
    for (let k = 0; k < nPts; k++) {
      pts[2 * k] = (r.sx[k] - cx) * scale + offX;
      pts[2 * k + 1] = (r.sy[k] - cy) * scale + offY;
    }
    let pieces;
    if (fogOn) {
      const fogs = new Float64Array(nPts);
      for (let k = 0; k < nPts; k++) {
        const edge01 =
          S.fog.mode === 'edge-square'
            ? Math.max(Math.abs(r.x[k]), Math.abs(r.y[k]))
            : Math.hypot(r.x[k] - S.fog.cx, r.y[k] - S.fog.cy);
        fogs[k] = fogAmount(S.fog, (r.d[k] - dMin) / depthRange, Math.min(1, Math.max(0, r.h[k] / (hMax || 1))), edge01);
      }
      pieces = dashPolyline(pts, fogs, S.fog, (S.fog.seed * 7919 + runIndex * 104729) >>> 0);
    } else {
      pieces = [pts];
    }
    const list = perLayer.get(r.layer);
    for (const piece of pieces) {
      for (const c of clipToRect(piece, rect)) list.push(c);
    }
  }
  timings.fog = now() - t;

  // Light: split into colours and bend each one.
  t = now();
  const lit = applyLight(layerDefs, perLayer, S.light, [pw, ph], (p) => clipToRect(p, rect));
  timings.light = now() - t;

  // Optimise for the plotter.
  t = now();
  const O = S.optimize;
  let drawLength = 0;
  let travelLength = 0;
  let pathCount = 0;
  let pointCount = 0;
  const travel = [];
  let pen = [0, 0];
  const layers = lit.layerDefs.map((def) => {
    let paths = lit.perLayer.get(def.id) || [];
    paths = paths.map((p) => simplify(p, O.simplify)).filter((p) => p.length >= 4 && polylineLength(p) >= O.minLength);
    let layerTravel = [];
    if (O.sort) {
      const res = orderPaths(paths, { joinDist: O.join, start: pen, bounds: { x0: 0, y0: 0, x1: pw, y1: ph } });
      paths = res.paths;
      layerTravel = res.travel;
      travelLength += res.travelLength;
    } else {
      let x = pen[0];
      let y = pen[1];
      for (const p of paths) {
        layerTravel.push(x, y, p[0], p[1]);
        travelLength += Math.hypot(p[0] - x, p[1] - y);
        x = p[p.length - 2];
        y = p[p.length - 1];
      }
    }
    for (const p of paths) {
      drawLength += polylineLength(p);
      pointCount += p.length / 2;
    }
    pathCount += paths.length;
    if (paths.length) {
      const last = paths[paths.length - 1];
      pen = [last[last.length - 2], last[last.length - 1]];
    }
    for (const v of layerTravel) travel.push(v);
    return { ...def, paths };
  });
  timings.optimize = now() - t;

  return {
    page: [pw, ph],
    layers,
    travel: Float64Array.from(travel),
    stats: { pathCount, pointCount, drawLength, travelLength, heightGrid: n },
    timings,
  };
}

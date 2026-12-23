import { createPerlin, fbm } from './noise';

// City generator: a dense, layered megacity built from boxes.
//
// The ground is the flat terrain grid. On it: a street grid with wider
// avenues, blocks cut into lots, buildings whose height follows a few
// downtown districts, stepped towers with setbacks, block-sized
// megastructures, rooftop clutter, antennas and elevated highways on pylons.
//
// Everything is returned in world units (x and z across the ground in
// [-1, 1], y up) as boxes for the depth buffer plus polylines to draw, sorted
// into pen groups: structure (box edges), floors and windows.

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const CITY_GROUPS = [
  { id: 'city-structure', name: 'city structure' },
  { id: 'city-floors', name: 'city floors' },
  { id: 'city-windows', name: 'city windows' },
  { id: 'city-roads', name: 'city highways and roads' },
];

const MAX_LINES = 50000;

export function generateCity(T, hs, shapeIsCircle) {
  const rnd = mulberry32(((T.seed | 0) + 1) * 7919);
  const range = (a, b) => a + (b - a) * rnd();
  const boxes = [];
  const curves = [];
  let lineBudget = MAX_LINES;
  const organic = Math.max(0, Math.min(1, T.cityOrganic || 0));
  // Placement of the building being generated: a turn about its centre.
  let curXf = null;
  const line = (group, pts) => curves.push({ group, pts, xf: curXf });
  const turnFor = (x0, x1, z0, z1) =>
    organic > 0 ? { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, a: organic * (rnd() - 0.5) * 0.7 } : null;
  const H = Math.max(0.01, hs); // world height of the tallest ordinary tower

  const inside = (x, z) => (shapeIsCircle ? Math.hypot(x, z) <= 0.97 : Math.abs(x) <= 1 && Math.abs(z) <= 1);

  // Downtown districts: the first near the middle, the rest scattered.
  const districts = [];
  const nD = 1 + Math.round(T.cityDowntown * 4);
  for (let d = 0; d < nD; d++) {
    const a = rnd() * Math.PI * 2;
    const r = d === 0 ? rnd() * 0.15 : range(0.3, 0.75);
    districts.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, s: range(0.22, 0.42), w: d === 0 ? 1 : range(0.55, 0.95) });
  }
  const districtAt = (x, z) => {
    let v = 0;
    for (const d of districts) v = Math.max(v, d.w * Math.exp(-((x - d.x) ** 2 + (z - d.z) ** 2) / (d.s * d.s)));
    return v;
  };

  // --- Geometry helpers -----------------------------------------------------
  const addBox = (x0, x1, z0, z1, y0, y1, { floors = true, windows = false } = {}) => {
    if (x1 - x0 < 1e-4 || z1 - z0 < 1e-4 || y1 - y0 < 1e-5) return;
    boxes.push({ b: [x0, x1, z0, z1, y0, y1], xf: curXf });
    // Edges: top and bottom loops plus four verticals.
    const loop = (y) => [
      [x0, y, z0],
      [x1, y, z0],
      [x1, y, z1],
      [x0, y, z1],
      [x0, y, z0],
    ];
    line('city-structure', loop(y1));
    line('city-structure', loop(y0));
    for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) line('city-structure', [[x, y0, z], [x, y1, z]]);
    // Floors and windows share a budget so very dense settings stay
    // plottable; the structure lines above are always drawn.
    const fs = floorStep;
    if (floors && fs > 0) {
      const n = Math.floor((y1 - y0) / fs);
      for (let k = 1; k < n && lineBudget > 0; k++) {
        line('city-floors', loop(y0 + k * fs));
        lineBudget--;
      }
    }
    if (windows && fs > 0) {
      const ws = fs * windowRatio;
      const top = y1 - fs * 0.5;
      const bot = y0 + fs * 0.5;
      if (top <= bot) return;
      const faceLines = (ax, az, bx, bz) => {
        const len = Math.hypot(bx - ax, bz - az);
        const n = Math.floor(len / ws);
        for (let k = 1; k < n && lineBudget > 0; k++) {
          const t = k / n;
          const x = ax + (bx - ax) * t;
          const z = az + (bz - az) * t;
          line('city-windows', [[x, bot, z], [x, top, z]]);
          lineBudget--;
        }
      };
      faceLines(x0, z0, x1, z0);
      faceLines(x1, z0, x1, z1);
      faceLines(x1, z1, x0, z1);
      faceLines(x0, z1, x0, z0);
    }
  };

  // --- Street grid ----------------------------------------------------------
  const nBlocks = Math.max(3, Math.round(T.cityBlocks));
  const avg = 2 / nBlocks;
  const street = avg * T.cityStreets;
  // Cut [-1, 1] into blocks of varied size; every few streets is an avenue.
  const cuts = (axisSeed) => {
    const sizes = [];
    for (let i = 0; i < nBlocks; i++) sizes.push(range(0.65, 1.35));
    const total = sizes.reduce((a, b) => a + b, 0);
    const out = [];
    let pos = -1;
    for (let i = 0; i < nBlocks; i++) {
      const w = (sizes[i] / total) * 2;
      const avenue = (i + axisSeed) % 4 === 0;
      const gapL = i === 0 ? street * 0.5 : (avenue ? street * 1.6 : street) * 0.5;
      const gapR = i === nBlocks - 1 ? street * 0.5 : (((i + 1 + axisSeed) % 4 === 0) ? street * 1.6 : street) * 0.5;
      out.push([pos + gapL, pos + w - gapR, pos + w]);
      pos += w;
    }
    return out;
  };
  const colsX = cuts(1);
  const rowsZ = cuts(3);

  const floorStep = T.cityFloors > 0 ? H * (0.05 - 0.04 * T.cityFloors) * 0.5 : 0;
  const windowRatio = 0.9;

  // --- Buildings ------------------------------------------------------------
  const roofClutter = (x0, x1, z0, z1, y) => {
    const n = rnd() < 0.65 ? 1 + Math.floor(rnd() * 3) : 0;
    const w = x1 - x0;
    const d = z1 - z0;
    for (let k = 0; k < n; k++) {
      const sw = w * range(0.12, 0.35);
      const sd = d * range(0.12, 0.35);
      const cx = range(x0 + sw / 2, x1 - sw / 2);
      const cz = range(z0 + sd / 2, z1 - sd / 2);
      addBox(cx - sw / 2, cx + sw / 2, cz - sd / 2, cz + sd / 2, y, y + H * range(0.01, 0.035), { floors: false });
    }
  };
  const antenna = (cx, cz, y, h) => {
    const r = 0.0025;
    addBox(cx - r, cx + r, cz - r, cz + r, y, y + h, { floors: false });
  };

  const tower = (x0, x1, z0, z1, h, dense) => {
    curXf = turnFor(x0, x1, z0, z1);
    let tiers = 1;
    if (h > H * 0.3 && rnd() < 0.55) tiers = 2 + Math.floor(rnd() * 2);
    let y = 0;
    let [a0, a1, b0, b1] = [x0, x1, z0, z1];
    const windows = rnd() < T.cityWindows;
    for (let t = 0; t < tiers; t++) {
      const th = t === tiers - 1 ? h - y : (h - y) * range(0.45, 0.7);
      addBox(a0, a1, b0, b1, y, y + th, { windows });
      y += th;
      if (t < tiers - 1) {
        const ix = (a1 - a0) * range(0.08, 0.2);
        const iz = (b1 - b0) * range(0.08, 0.2);
        a0 += ix; a1 -= ix; b0 += iz; b1 -= iz;
      }
    }
    if (dense) roofClutter(a0, a1, b0, b1, y);
    if (h > H * 0.45 && rnd() < 0.4) antenna((a0 + a1) / 2, (b0 + b1) / 2, y, H * range(0.06, 0.18));
    curXf = null;
  };

  // A block-filling megastructure: a wide podium, stacked offset slabs and a
  // crown of spires.
  const megastructure = (x0, x1, z0, z1, h) => {
    curXf = turnFor(x0, x1, z0, z1);
    if (curXf) curXf.a *= 0.4;
    const windows = rnd() < Math.max(0.5, T.cityWindows);
    const podium = h * range(0.12, 0.2);
    addBox(x0, x1, z0, z1, 0, podium, { windows });
    let y = podium;
    let [a0, a1, b0, b1] = [x0, x1, z0, z1];
    const tiers = 3 + Math.floor(rnd() * 4);
    for (let t = 0; t < tiers; t++) {
      const ix = (a1 - a0) * range(0.06, 0.16);
      const iz = (b1 - b0) * range(0.06, 0.16);
      a0 += ix; a1 -= ix; b0 += iz; b1 -= iz;
      const th = ((h - podium) / tiers) * range(0.8, 1.2);
      // Sometimes split a tier into twin slabs with a gap between them.
      if (t > 0 && rnd() < 0.35 && a1 - a0 > 0.04) {
        const gap = (a1 - a0) * 0.18;
        const mid = (a0 + a1) / 2;
        addBox(a0, mid - gap / 2, b0, b1, y, y + th, { windows });
        addBox(mid + gap / 2, a1, b0, b1, y, y + th, { windows });
      } else {
        addBox(a0, a1, b0, b1, y, y + th, { windows });
      }
      y += th;
    }
    const spires = 1 + Math.floor(rnd() * 3);
    for (let s = 0; s < spires; s++) {
      const cx = range(a0, a1);
      const cz = range(b0, b1);
      const r = Math.min(a1 - a0, b1 - b0) * range(0.06, 0.14);
      addBox(cx - r, cx + r, cz - r, cz + r, y, y + h * range(0.08, 0.2), { floors: true });
      antenna(cx, cz, y, h * range(0.2, 0.35));
    }
    curXf = null;
  };

  // Split a block into lots (binary space partition).
  const lots = (x0, x1, z0, z1, minSize, depth, out) => {
    const w = x1 - x0;
    const d = z1 - z0;
    if (depth > 6 || (w < minSize * 1.6 && d < minSize * 1.6)) {
      out.push([x0, x1, z0, z1]);
      return;
    }
    const alley = rnd() < 0.25 ? street * 0.3 : 0.004;
    if (w >= d) {
      const m = x0 + w * range(0.35 - 0.2 * organic, 0.65 + 0.2 * organic);
      lots(x0, m - alley / 2, z0, z1, minSize, depth + 1, out);
      lots(m + alley / 2, x1, z0, z1, minSize, depth + 1, out);
    } else {
      const m = z0 + d * range(0.35 - 0.2 * organic, 0.65 + 0.2 * organic);
      lots(x0, x1, z0, m - alley / 2, minSize, depth + 1, out);
      lots(x0, x1, m + alley / 2, z1, minSize, depth + 1, out);
    }
  };

  const megaChance = T.cityMega * 0.35;
  for (const [x0, x1] of colsX) {
    for (const [z0, z1] of rowsZ) {
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      if (!inside(cx, cz)) continue;
      const dist = districtAt(cx, cz);
      const skyline = (v) => H * (0.06 + 0.94 * Math.pow(v, 1.6)) * (1 + T.citySkyline * (rnd() - 0.4));
      if (dist > 0.45 && rnd() < megaChance * dist) {
        megastructure(x0 + 0.004, x1 - 0.004, z0 + 0.004, z1 - 0.004, skyline(dist) * range(1.4, 2.1));
        continue;
      }
      const minSize = avg * (0.18 + 0.25 * (1 - dist)) * (1.2 - T.cityDensity * 0.6);
      const list = [];
      lots(x0, x1, z0, z1, minSize, 0, list);
      for (const [a0, a1, b0, b1] of list) {
        const lx = (a0 + a1) / 2;
        const lz = (b0 + b1) / 2;
        if (!inside(lx, lz)) continue;
        if (rnd() > 0.35 + 0.65 * T.cityDensity) continue; // plaza or empty lot
        const inset = Math.min(a1 - a0, b1 - b0) * range(0.02, 0.12);
        const h = Math.max(H * 0.02, skyline(districtAt(lx, lz)) * range(0.45 - 0.25 * organic, 1.15 + 0.35 * organic));
        tower(a0 + inset, a1 - inset, b0 + inset, b1 - inset, h, true);
      }
    }
  }

  // --- Elevated highways ----------------------------------------------------
  const nHw = Math.round(T.cityHighways);
  const streetsX = colsX.slice(0, -1).map(([, x1], i) => (x1 + colsX[i + 1][0]) / 2);
  const streetsZ = rowsZ.slice(0, -1).map(([, z1], i) => (z1 + rowsZ[i + 1][0]) / 2);
  for (let k = 0; k < nHw; k++) {
    const alongX = k % 2 === 0;
    const pool = alongX ? streetsZ : streetsX;
    if (!pool.length) break;
    const c = pool[Math.floor(rnd() * pool.length)];
    const y = H * range(0.08, 0.2) + k * H * 0.03;
    const half = Math.max(0.006, street * 0.32);
    const thick = H * 0.012;
    let from = -1;
    let to = 1;
    if (shapeIsCircle) {
      const L = Math.sqrt(Math.max(0, 0.94 - c * c));
      from = -L;
      to = L;
    }
    if (alongX) addBox(from, to, c - half, c + half, y, y + thick, { floors: false });
    else addBox(c - half, c + half, from, to, y, y + thick, { floors: false });
    // Lane lines on the deck.
    const lane = (o) =>
      line('city-roads', alongX ? [[from, y + thick, c + o], [to, y + thick, c + o]] : [[c + o, y + thick, from], [c + o, y + thick, to]]);
    lane(0);
    lane(half * 0.5);
    lane(-half * 0.5);
    // Pylons.
    const step = Math.max(0.05, avg * 0.5);
    for (let p = from + step / 2; p < to; p += step) {
      const r = half * 0.35;
      if (alongX) addBox(p - r, p + r, c - r, c + r, 0, y, { floors: false });
      else addBox(c - r, c + r, p - r, p + r, 0, y, { floors: false });
    }
  }

  // Street edge lines on the ground for the main avenues.
  if (T.cityRoadLines) {
    const span = (c) => (shapeIsCircle ? Math.sqrt(Math.max(0, 0.97 * 0.97 - c * c)) : 1);
    for (const c of streetsX) line('city-roads', [[c, 0, -span(c)], [c, 0, span(c)]]);
    for (const c of streetsZ) line('city-roads', [[-span(c), 0, c], [span(c), 0, c]]);
  }

  return finalize(boxes, curves, organic, T.seed | 0);
}

// Place everything: turn each building about its centre, then bend the
// whole ground plan with a smooth noise flow (streets curve, blocks lean).
// Returns faces as quads for the depth buffer and the lines to draw.
function finalize(boxes, curves, organic, seed) {
  const noise = createPerlin(seed + 4242);
  const amp = organic * 0.14;
  const freq = 1.3;
  const place = (x, y, z, xf) => {
    if (xf) {
      const c = Math.cos(xf.a);
      const s = Math.sin(xf.a);
      const dx = x - xf.cx;
      const dz = z - xf.cz;
      x = xf.cx + dx * c - dz * s;
      z = xf.cz + dx * s + dz * c;
    }
    if (amp > 0) {
      const wx = fbm(noise, x * freq + 3.1, z * freq - 1.7, 3, 0.5);
      const wz = fbm(noise, x * freq - 5.3, z * freq + 2.9, 3, 0.5);
      x += wx * amp;
      z += wz * amp;
    }
    return [x, y, z];
  };
  // Bent space needs short pieces: split long faces and lines.
  const piece = amp > 0 ? 0.03 : Infinity;

  const quads = [];
  for (const { b, xf } of boxes) {
    const [x0, x1, z0, z1, y0, y1] = b;
    const nx = Math.min(64, Math.max(1, Math.ceil((x1 - x0) / piece)));
    const nz = Math.min(64, Math.max(1, Math.ceil((z1 - z0) / piece)));
    const X = (i) => x0 + ((x1 - x0) * i) / nx;
    const Z = (j) => z0 + ((z1 - z0) * j) / nz;
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        quads.push([place(X(i), y1, Z(j), xf), place(X(i + 1), y1, Z(j), xf), place(X(i + 1), y1, Z(j + 1), xf), place(X(i), y1, Z(j + 1), xf)]);
      }
    }
    for (let i = 0; i < nx; i++) {
      for (const z of [z0, z1]) quads.push([place(X(i), y0, z, xf), place(X(i + 1), y0, z, xf), place(X(i + 1), y1, z, xf), place(X(i), y1, z, xf)]);
    }
    for (let j = 0; j < nz; j++) {
      for (const x of [x0, x1]) quads.push([place(x, y0, Z(j), xf), place(x, y0, Z(j + 1), xf), place(x, y1, Z(j + 1), xf), place(x, y1, Z(j), xf)]);
    }
  }

  const out = [];
  for (const c of curves) {
    const pts = [];
    for (let k = 0; k < c.pts.length; k++) {
      const p = c.pts[k];
      if (k > 0 && amp > 0) {
        const a = c.pts[k - 1];
        const steps = Math.max(1, Math.ceil(Math.hypot(p[0] - a[0], p[2] - a[2]) / (piece / 3)));
        for (let q = 1; q < steps; q++) {
          const u = q / steps;
          pts.push(place(a[0] + (p[0] - a[0]) * u, a[1] + (p[1] - a[1]) * u, a[2] + (p[2] - a[2]) * u, c.xf));
        }
      }
      pts.push(place(p[0], p[1], p[2], c.xf));
    }
    out.push({ group: c.group, pts });
  }
  return { quads, curves: out };
}

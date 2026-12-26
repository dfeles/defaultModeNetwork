// The dots that make up the disk, and how many of them to show where.
//
// Dots sit on rings that each turn as a rigid circle, so spacing stays even
// however long the inner disk outruns the outer one. Each dot carries two rank
// numbers (its ring's and its own, both golden-ratio sequences). Showing only
// ranks below a limit thins rings and dots evenly, so brightness can be drawn
// as dot density without clumps or flicker.
import { pickPen, spiralTurn } from './mix';
import { R_IN, FLUX_PEAK, diskFlux, impact, omega, project, redshift } from './physics';

const GOLDEN = 0.6180339887498949;
const SEEDS = 1000000;
export const MIN_ON_RING = 60; // rings that would show fewer dots stay empty
const SOFT = 0.12; // share of the rank range over which a dot shrinks away

// Small repeatable random generator (mulberry32).
function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (x) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/**
 * Brightness of the disk at radius r (0 to 1), fading out toward the outer rim.
 * The nearly dark inner lip is cleared so no stray dots float in the shadow.
 */
const glow = (r, rOut) => (diskFlux(r) / FLUX_PEAK) * smooth((rOut - r) / (rOut * 0.25)) * smooth((r - 6.15) / 0.6);

/** Candidates to prepare: fewer for longer strokes, which cost more to draw. */
export const seedCount = (trail) => (trail > 0 ? SEEDS / 2 ** (1 + Math.floor(Math.log2(1 + trail / 2))) : SEEDS);

/** Fill the disk with candidate dots, denser where the disk glows more. */
export function buildDots(rOut, seeds = SEEDS) {
  const weight = (r) => 0.004 + Math.pow(diskFlux(r) / FLUX_PEAK, 0.6);
  let total = 0;
  const step = (rOut - R_IN) / 2000;
  for (let i = 0; i < 2000; i++) {
    const r = R_IN + (i + 0.5) * step;
    total += weight(r) * 2 * Math.PI * r * step;
  }
  const c = seeds / total;
  const rings = [];
  let count = 0;
  for (let r = R_IN; r < rOut; ) {
    const h = 1 / Math.sqrt(c * weight(r));
    const mid = r + h / 2;
    const n = Math.max(3, Math.round((2 * Math.PI * mid) / h));
    rings.push({ r: mid, h, n });
    count += n;
    r += h;
  }

  const rnd = random(1979);
  const nr = rings.length;
  const ringR = new Float32Array(nr);
  const ringH = new Float32Array(nr);
  const ringRho = new Float32Array(nr);
  const ringFlux = new Float32Array(nr);
  const ringPhase = new Float64Array(nr);
  const ringSpeed = new Float64Array(nr);

  // Counting sort by the larger rank, so that a prefix of the buffer holds
  // every dot that can be visible at a given limit.
  const buckets = 4096;
  const key = new Uint16Array(count);
  const starts = new Uint32Array(buckets + 1);
  const raw = new Float32Array(count * 4);
  let k = 0;
  rings.forEach((ring, j) => {
    ringR[j] = ring.r;
    ringH[j] = ring.h;
    ringRho[j] = ring.n / (2 * Math.PI * ring.r * ring.h);
    ringFlux[j] = glow(ring.r, rOut);
    ringPhase[j] = rnd() * 2 * Math.PI;
    ringSpeed[j] = omega(ring.r);
    const a = ((j + 0.5) * GOLDEN) % 1;
    const shift = rnd();
    for (let i = 0; i < ring.n; i++, k++) {
      const c1 = (shift + i * GOLDEN) % 1;
      raw[4 * k] = j;
      raw[4 * k + 1] = (i / ring.n) * 2 * Math.PI;
      raw[4 * k + 2] = a;
      raw[4 * k + 3] = c1;
      const b = Math.min(buckets - 1, (Math.max(a, c1) * buckets) | 0);
      key[k] = b;
      starts[b + 1]++;
    }
  });
  for (let b = 0; b < buckets; b++) starts[b + 1] += starts[b];
  const fill = starts.slice();
  const data = new Float32Array(count * 4);
  const jitter = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const o = fill[key[i]]++;
    data[4 * o] = raw[4 * i];
    data[4 * o + 1] = raw[4 * i + 1];
    data[4 * o + 2] = raw[4 * i + 2];
    data[4 * o + 3] = raw[4 * i + 3];
    jitter[2 * o] = rnd() - 0.5;
    jitter[2 * o + 1] = rnd() - 0.5;
  }
  const prefix = (limit) => starts[Math.min(buckets, Math.ceil(Math.max(0, limit) * buckets))];
  return { count, data, jitter, nr, rOut, seeds, ringR, ringH, ringRho, ringFlux, ringPhase, ringSpeed, prefix };
}

const wrap = (a) => a - 2 * Math.PI * Math.floor(a / (2 * Math.PI));

/** Ring rows for the renderer: angle now, flux, spacing, density. */
export function ringState(dots, time, out) {
  for (let j = 0; j < dots.nr; j++) {
    out[8 * j] = dots.ringR[j];
    out[8 * j + 1] = wrap(dots.ringPhase[j] + dots.ringSpeed[j] * time);
    out[8 * j + 2] = dots.ringFlux[j];
    out[8 * j + 3] = dots.ringRho[j];
    out[8 * j + 4] = dots.ringH[j];
    out[8 * j + 5] = dots.ringSpeed[j];
  }
  return out;
}

const D = 0.012; // finite-difference step (relative in r, radians in phi)

/** Image footprint of a disk patch: position, stretch along r and along phi. */
function footprint(r, phi, cosT, sinT, order, o) {
  const p = o.p;
  project(r * (1 + D), phi, cosT, sinT, order, p);
  const ax = p[0];
  const ay = p[1];
  project(r * (1 - D), phi, cosT, sinT, order, p);
  const rx = (ax - p[0]) / (2 * D * r);
  const ry = (ay - p[1]) / (2 * D * r);
  project(r, phi + D, cosT, sinT, order, p);
  const bx = p[0];
  const by = p[1];
  project(r, phi - D, cosT, sinT, order, p);
  const fx = (bx - p[0]) / (2 * D * r);
  const fy = (by - p[1]) / (2 * D * r);
  project(r, phi, cosT, sinT, order, p);
  o.area = Math.abs(rx * fy - ry * fx);
  o.lr = Math.hypot(rx, ry) + 1e-6;
  o.lf = Math.hypot(fx, fy) + 1e-6;
  return o;
}

/**
 * Rank limits for rings and for dots, giving an even spread on the image.
 * `most` keeps strokes that follow each other on a ring from overlapping.
 */
function limits(p, lr, lf, most, o) {
  const q = Math.max(1e-12, Math.min(1, p));
  o.sf = Math.min(most, Math.max(q, Math.sqrt(q) * Math.min(6, Math.sqrt(lf / lr))));
  o.sr = Math.min(1, q / o.sf);
  return o;
}

/**
 * Per-view numbers shared by the screen and the SVG: how bright the brightest
 * spot is, how many dots per unit area that takes, and how far into the dot
 * buffer the renderer has to look.
 */
export function measureView(dots, view) {
  const { cosT, sinT, contrast, amount, halfW, halfH, roll, trail } = view;
  const o = { p: [0, 0, 0] };
  const NR = 40;
  const NF = 48;
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const samples = [];
  let peak = 0;
  let zLo = Infinity;
  let zHi = 0;
  const logSpan = Math.log(dots.rOut / R_IN);
  for (let i = 0; i < NR; i++) {
    const r = R_IN * Math.exp((logSpan * (i + 0.5)) / NR);
    const flux = glow(r, dots.rOut);
    for (let k = 0; k < NF; k++) {
      const phi = ((k + 0.5) / NF) * 2 * Math.PI;
      footprint(r, phi, cosT, sinT, 0, o);
      const z = redshift(r, o.p[0], sinT);
      const light = flux / z ** 4;
      peak = Math.max(peak, light);
      zLo = Math.min(zLo, z);
      zHi = Math.max(zHi, z);
      samples.push([r, light, o.area, o.lr, o.lf, 0]);
      if (i % 2 || k % 2) continue;
      footprint(r, phi, cosT, sinT, 1, o);
      samples.push([r, flux / redshift(r, o.p[0], sinT) ** 4, o.area, o.lr, o.lf, 1]);
    }
  }
  // Average drawn density over the frame, sampled on the image itself so it
  // stays steady at any zoom.
  let sum = 0;
  const GX = 36;
  const GY = 26;
  for (let y = 0; y < GY; y++) {
    for (let x = 0; x < GX; x++) {
      const px = (((x + 0.5) / GX) * 2 - 1) * halfW;
      const py = (((y + 0.5) / GY) * 2 - 1) * halfH;
      const X = px * cr + py * sr;
      const Y = -px * sr + py * cr;
      const b = Math.hypot(X, Y);
      const g = Math.atan2(cosT, (-Y / b) * sinT);
      if (b < impact(R_IN, g) || b > impact(dots.rOut, g)) continue;
      let lo = R_IN;
      let hi = dots.rOut;
      for (let n = 0; n < 12; n++) {
        const m = (lo + hi) / 2;
        if (impact(m, g) < b) lo = m;
        else hi = m;
      }
      const light = glow(lo, dots.rOut) / redshift(lo, X, sinT) ** 4;
      sum += Math.pow(light / peak, contrast);
    }
  }
  const cell = (4 * halfW * halfH) / (GX * GY);
  const sigma = amount / Math.max(1e-6, sum * cell);
  const reach = [0, 0];
  let pSum = 0;
  let pW = 0;
  let j = 0;
  for (const [r, light, area, lr, lf, order] of samples) {
    while (j < dots.nr - 1 && dots.ringR[j] < r) j++;
    while (j > 0 && dots.ringR[j] > r) j--;
    const d = Math.pow(Math.max(0, light / peak), contrast);
    const p = (d * area * sigma) / dots.ringRho[j];
    limits(p, lr, lf, strokeCap(dots.ringH[j], r, trail), o);
    reach[order] = Math.max(reach[order], o.sr, o.sf);
    if (order) continue;
    pSum += Math.min(1, p) * d;
    pW += d;
  }
  return {
    peak,
    sigma,
    // How far into the dot buffer to look, for the direct image and the ghost.
    reach: reach.map((x) => Math.min(1, x * 1.25)),
    // Typical gap between shown rings, in steps of the full set.
    gap: 1 / Math.sqrt(Math.max(1e-4, pSum / pW)),
    zLo: Math.log(zLo),
    zHi: Math.log(zHi),
  };
}

/** Largest share of a ring's dots whose strokes still leave gaps between them. */
function strokeCap(h, r, trail) {
  return Math.min(1, (0.7 * h) / Math.max(1e-6, r * omega(r) * trail));
}

/** Size (0 to 1) of a dot given its ranks and the limits at its position. */
function presence(a, c, sr, sf) {
  const t = Math.min((sr - a) / (SOFT * sr), (sf - c) / (SOFT * sf));
  return t <= 0 ? 0 : Math.min(1, t);
}

/**
 * Everything visible right now, computed the same way as the shader. Calls
 * emit(points, colorIndex) with image-plane coordinates in units of M.
 */
export function eachVisibleDot(dots, view, m, time, emit) {
  const { cosT, sinT, contrast, scatter, trail, colors } = view;
  const rings = ringState(dots, time, new Float64Array(dots.nr * 8));
  const o = { p: [0, 0, 0] };
  const turn = spiralTurn(time);
  const cr = Math.cos(view.roll);
  const sr = Math.sin(view.roll);
  const counts = m.reach.map(dots.prefix);
  const count = Math.max(...counts);
  const segs = trail > 0 ? 16 : 0;
  for (let i = 0; i < count; i++) {
    const ring = dots.data[4 * i] * 8;
    const a = dots.data[4 * i + 2];
    const c = dots.data[4 * i + 3];
    const spread = 1.6 * scatter * m.gap * rings[ring + 4];
    const r = Math.max(R_IN, rings[ring] + dots.jitter[2 * i] * spread);
    const phi = dots.data[4 * i + 1] + rings[ring + 1] + (dots.jitter[2 * i + 1] * spread) / r;
    for (let order = 0; order < 2; order++) {
      if (i >= counts[order]) continue;
      footprint(r, phi, cosT, sinT, order, o);
      const x = o.p[0];
      const y = o.p[1];
      const z = redshift(r, x, sinT);
      const d = Math.pow(Math.max(0, rings[ring + 2] / z ** 4 / m.peak), contrast);
      limits((d * o.area * m.sigma) / rings[ring + 3], o.lr, o.lf, strokeCap(rings[ring + 4], r, trail), o);
      if (presence(a, c, o.sr, o.sf) < 0.5) continue;
      if (!order && !segs && (o.sf * 2 * Math.PI * r) / rings[ring + 4] < MIN_ON_RING) continue;
      if (order && Math.hypot(x, y) > impact(R_IN, Math.PI - o.p[2])) continue;
      const mark = {
        ring: dots.data[4 * i],
        r,
        phi,
        shift: (Math.log(z) - m.zLo) / Math.max(1e-4, m.zHi - m.zLo),
        light: Math.min(1, d),
        x: (x * cr - y * sr) / view.halfW,
        y: (x * sr + y * cr) / view.halfH,
        jx: dots.jitter[2 * i],
        jy: dots.jitter[2 * i + 1],
      };
      const color = pickPen(view.mix, mark, colors, view.blend, turn, dots.rOut);
      const pts = [x, y];
      for (let s = 1; s <= segs; s++) {
        project(r, phi - (rings[ring + 5] * trail * s) / segs, cosT, sinT, order, o.p);
        if (order && Math.hypot(o.p[0], o.p[1]) > impact(R_IN, Math.PI - o.p[2])) break;
        pts.push(o.p[0], o.p[1]);
      }
      emit(pts, color);
    }
  }
}

/** Angles of the photon ring's dots that are not hidden behind the disk. */
export function photonRing(cosT, sinT, spacing, b) {
  const n = Math.max(12, Math.round((2 * Math.PI * b) / spacing));
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n) * 2 * Math.PI;
    const g = Math.atan2(cosT, -Math.sin(t) * sinT);
    if (b < impact(R_IN, g) - 0.12) out.push(b * Math.cos(t), b * Math.sin(t));
  }
  return out;
}

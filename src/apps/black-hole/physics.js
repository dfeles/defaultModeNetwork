// Light around a Schwarzschild black hole with a thin accretion disk, after
// J.-P. Luminet, "Image of a spherical black hole with thin accretion disk"
// (1979). Lengths are in units of the hole's mass M (G = c = 1).

export const R_IN = 6; // innermost stable orbit, where the disk ends
export const R_MAX = 220; // largest radius in the lookup table
export const B_CRIT = Math.sqrt(27); // impact parameter of the photon ring

export const TABLE_R = 192;
export const TABLE_G = 768;
const LOG_R = Math.log(R_MAX / R_IN);

/** Orbital angular speed at radius r. */
export const omega = (r) => Math.pow(r, -1.5);

/** Energy radiated by the disk at radius r (Page & Thorne, non-rotating hole). */
export function diskFlux(r) {
  if (r <= R_IN) return 0;
  const x = Math.sqrt(r);
  const x0 = Math.sqrt(R_IN);
  const s3 = Math.sqrt(3);
  const log = Math.log(((x + s3) * (x0 - s3)) / ((x - s3) * (x0 + s3)));
  return (x - x0 + (s3 / 2) * log) / ((r - 3) * Math.pow(r, 2.5));
}

export const FLUX_PEAK = (() => {
  let m = 0;
  for (let r = 6; r < 20; r += 0.01) m = Math.max(m, diskFlux(r));
  return m;
})();

function impactSamples() {
  const list = [];
  for (let i = 1; i <= 500; i++) list.push(5 * (i / 500) ** 2);
  const lo = Math.log(1e-7);
  for (let i = 0; i <= 700; i++) list.push(B_CRIT - Math.exp(lo + ((Math.log(B_CRIT - 5) - lo) * i) / 701));
  for (let i = 0; i <= 1500; i++) list.push(B_CRIT + Math.exp(lo + ((Math.log(R_MAX * 1.3) - lo) * i) / 1500));
  return Float64Array.from(list).sort();
}

/**
 * Where does light from radius r land on the observer's image plane? A ray that
 * leaves the disk at an angle g from the line of sight (g > pi: it went around
 * the back of the hole) arrives at impact parameter b. Rays are integrated
 * backwards from the observer once; the result is stored as b / r on a
 * (log r, g) grid, which covers every viewing angle.
 */
function buildTable() {
  const bs = impactSamples();
  const nb = bs.length;
  const dg = (2 * Math.PI) / (TABLE_G - 1);
  const u = new Float64Array(nb); // 1 / r along each ray
  const v = new Float64Array(nb); // du / dg
  const state = new Uint8Array(nb); // 0 flying, 1 escaped, 2 swallowed
  for (let i = 0; i < nb; i++) v[i] = 1 / bs[i];
  const table = new Float32Array(TABLE_R * TABLE_G);
  const acc = (x) => 3 * x * x - x;

  for (let g = 1; g < TABLE_G; g++) {
    for (let i = 0; i < nb; i++) {
      if (state[i] === 2) continue;
      if (state[i] === 1) {
        u[i] += v[i] * dg;
        continue;
      }
      const u0 = u[i];
      const v0 = v[i];
      const a1 = acc(u0);
      const v2 = v0 + (dg / 2) * a1;
      const a2 = acc(u0 + (dg / 2) * v0);
      const v3 = v0 + (dg / 2) * a2;
      const a3 = acc(u0 + (dg / 2) * v2);
      const v4 = v0 + dg * a3;
      const a4 = acc(u0 + dg * v3);
      u[i] = u0 + (dg / 6) * (v0 + 2 * v2 + 2 * v3 + v4);
      v[i] = v0 + (dg / 6) * (a1 + 2 * a2 + 2 * a3 + a4);
      if (u[i] > 0.6) {
        state[i] = 2;
        u[i] = 1;
      } else if (u[i] < 0) state[i] = 1;
    }
    // At a fixed angle u falls as b grows: walk both lists together.
    let i = 0;
    for (let k = 0; k < TABLE_R; k++) {
      const r = R_IN * Math.exp((LOG_R * k) / (TABLE_R - 1));
      const target = 1 / r;
      while (i < nb - 1 && u[i] > target) i++;
      let b = bs[i];
      if (i > 0) {
        const t = (u[i - 1] - target) / (u[i - 1] - u[i] || 1);
        b = bs[i - 1] + (bs[i] - bs[i - 1]) * Math.max(0, Math.min(1, t));
      } else {
        b = (bs[0] * u[0]) / target;
      }
      table[g * TABLE_R + k] = b / r;
    }
  }
  return table;
}

let cached = null;
export function lensTable() {
  if (!cached) cached = buildTable();
  return cached;
}

/** Impact parameter for light from radius r at bending angle g (0 to 2 pi). */
export function impact(r, g) {
  const T = lensTable();
  const x = Math.max(0, Math.min(TABLE_R - 1.001, (Math.log(r / R_IN) / LOG_R) * (TABLE_R - 1)));
  const y = Math.max(0, Math.min(TABLE_G - 1.001, (g / (2 * Math.PI)) * (TABLE_G - 1)));
  const i = x | 0;
  const j = y | 0;
  const fx = x - i;
  const fy = y - j;
  const o = j * TABLE_R + i;
  const lo = T[o] + (T[o + 1] - T[o]) * fx;
  const hi = T[o + TABLE_R] + (T[o + TABLE_R + 1] - T[o + TABLE_R]) * fx;
  return r * (lo + (hi - lo) * fy);
}

/**
 * Image position of the disk point (r, phi). order 0 is the direct image,
 * order 1 the ghost of the disk's underside seen around the hole.
 */
export function project(r, phi, cosT, sinT, order, out) {
  const cg = Math.max(-1, Math.min(1, sinT * Math.cos(phi)));
  const g = Math.acos(cg);
  const sg = Math.max(1e-5, Math.sqrt(1 - cg * cg));
  let b = impact(r, order ? 2 * Math.PI - g : g);
  if (order) b = -b;
  out[0] = (b * Math.sin(phi)) / sg;
  out[1] = (-b * cosT * Math.cos(phi)) / sg;
  out[2] = g;
  return out;
}

/** 1 + redshift of light from radius r arriving at horizontal position x. */
export const redshift = (r, x, sinT) => (1 + Math.pow(r, -1.5) * x * sinT) / Math.sqrt(1 - 3 / r);

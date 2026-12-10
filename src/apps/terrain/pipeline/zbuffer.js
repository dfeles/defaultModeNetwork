// A software depth buffer used for hidden-line removal. Triangles are
// rasterised in screen space; a line point is visible when it is no deeper
// than the nearest surface around its pixel.

export function createDepthBuffer(bounds, longSide) {
  const w0 = bounds.maxX - bounds.minX || 1;
  const h0 = bounds.maxY - bounds.minY || 1;
  const pad = 2;
  const scale = (longSide - 2 * pad) / Math.max(w0, h0);
  const width = Math.ceil(w0 * scale) + 2 * pad;
  const height = Math.ceil(h0 * scale) + 2 * pad;
  const depth = new Float32Array(width * height).fill(Infinity);
  const ox = bounds.minX - pad / scale;
  const oy = bounds.minY - pad / scale;
  return { width, height, depth, scale, ox, oy };
}

// Rasterise one triangle given screen coordinates (sx, sy) and view depth z.
// `perspective` selects 1/z interpolation. `mask`, when given, receives the
// perspective-correct barycentrics and may reject the pixel (used to cut the
// mesh to a circular domain).
export function rasterTriangle(buf, a, b, c, perspective, mask) {
  const { width, height, depth, scale, ox, oy } = buf;
  const ax = (a[0] - ox) * scale;
  const ay = (a[1] - oy) * scale;
  const bx = (b[0] - ox) * scale;
  const by = (b[1] - oy) * scale;
  const cx = (c[0] - ox) * scale;
  const cy = (c[1] - oy) * scale;
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (Math.abs(area) < 1e-12) return;
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
  const x1 = Math.min(width - 1, Math.ceil(Math.max(ax, bx, cx)));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)));
  const y1 = Math.min(height - 1, Math.ceil(Math.max(ay, by, cy)));
  if (x0 > x1 || y0 > y1) return;
  const za = perspective ? 1 / a[2] : a[2];
  const zb = perspective ? 1 / b[2] : b[2];
  const zc = perspective ? 1 / c[2] : c[2];
  const inv = 1 / area;
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) * inv;
      const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) * inv;
      const w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const zi = w0 * za + w1 * zb + w2 * zc;
      const z = perspective ? 1 / zi : zi;
      if (mask) {
        let q0 = w0;
        let q1 = w1;
        let q2 = w2;
        if (perspective) {
          q0 *= za;
          q1 *= zb;
          q2 *= zc;
          const s = q0 + q1 + q2;
          q0 /= s;
          q1 /= s;
          q2 /= s;
        }
        if (!mask(q0, q1, q2)) continue;
      }
      const k = y * width + x;
      if (z < depth[k]) depth[k] = z;
    }
  }
}

// True when a point at screen (sx, sy) with view depth z is not hidden.
// Takes the deepest surface within one pixel, which keeps lines that sit on
// the surface from flickering in and out where the surface is steep.
export function isVisible(buf, sx, sy, z, bias) {
  const { width, height, depth, scale, ox, oy } = buf;
  const x = Math.floor((sx - ox) * scale);
  const y = Math.floor((sy - oy) * scale);
  if (x < 0 || y < 0 || x >= width || y >= height) return true;
  let m = -Infinity;
  for (let dy = -1; dy <= 1; dy++) {
    const yy = y + dy;
    if (yy < 0 || yy >= height) return true;
    for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx;
      if (xx < 0 || xx >= width) return true;
      const d = depth[yy * width + xx];
      if (d > m) m = d;
    }
  }
  return z <= m + bias;
}

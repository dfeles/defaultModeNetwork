// 2D affine matrices as [a, b, c, d, e, f], same layout as SVG and canvas:
// x' = a*x + c*y + e,  y' = b*x + d*y + f

export const ID = Object.freeze([1, 0, 0, 1, 0, 0]);

/** Apply n first, then m. */
export const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

export const inv = (m) => {
  const d = m[0] * m[3] - m[1] * m[2] || 1e-12;
  return [
    m[3] / d,
    -m[1] / d,
    -m[2] / d,
    m[0] / d,
    (m[2] * m[5] - m[3] * m[4]) / d,
    (m[1] * m[4] - m[0] * m[5]) / d,
  ];
};

export const translate = (x, y) => [1, 0, 0, 1, x, y];

export const scaleAt = (sx, sy, x, y) => [sx, 0, 0, sy, x - sx * x, y - sy * y];

export const rotateAt = (rad, x, y) => {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [c, s, -s, c, x - c * x + s * y, y - s * x - c * y];
};

export const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

export const scaleX = (m) => Math.hypot(m[0], m[1]);
export const scaleY = (m) => Math.hypot(m[2], m[3]);
export const meanScale = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
export const angleOf = (m) => Math.atan2(m[1], m[0]);

/** True when the matrix scales equally in every direction (no stretch, no skew). */
export const isUniform = (m) => {
  const sx = scaleX(m);
  const sy = scaleY(m);
  const eps = 1e-4 * Math.max(sx, sy);
  return Math.abs(sx - sy) < eps && Math.abs(m[0] * m[2] + m[1] * m[3]) < eps * sx;
};

// Boxes are [x0, y0, x1, y1].
export const emptyBox = () => [Infinity, Infinity, -Infinity, -Infinity];
export const isEmptyBox = (b) => !(b[2] >= b[0] && b[3] >= b[1]);
export const unionBox = (a, b) => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
];
export const boxCorners = (m, b) => [
  apply(m, b[0], b[1]),
  apply(m, b[2], b[1]),
  apply(m, b[2], b[3]),
  apply(m, b[0], b[3]),
];
export const transformBox = (m, b) => {
  const r = emptyBox();
  for (const [x, y] of boxCorners(m, b)) {
    if (x < r[0]) r[0] = x;
    if (y < r[1]) r[1] = y;
    if (x > r[2]) r[2] = x;
    if (y > r[3]) r[3] = y;
  }
  return r;
};

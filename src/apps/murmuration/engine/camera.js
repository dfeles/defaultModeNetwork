/** Column-major matrix for a flat page: `scale` world units from the middle to the top. */
export const pageMatrix = (scale, aspect) =>
  new Float32Array([
    1 / (scale * aspect), 0, 0, 0,
    0, 1 / scale, 0, 0,
    0, 0, 0, 0,
    0, 0, 0.5, 1,
  ]);

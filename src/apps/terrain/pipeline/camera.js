// A simple orbit camera with perspective or orthographic projection.
// World space: X right, Y up, Z towards the viewer at azimuth 0.

const DEG = Math.PI / 180;

export function makeCamera(cam, target) {
  const az = cam.azimuth * DEG;
  const el = Math.min(89.9, Math.max(0.5, cam.elevation)) * DEG;
  const d = cam.distance;
  const C = [
    target[0] + d * Math.cos(el) * Math.sin(az),
    target[1] + d * Math.sin(el),
    target[2] + d * Math.cos(el) * Math.cos(az),
  ];
  let f = [target[0] - C[0], target[1] - C[1], target[2] - C[2]];
  const fl = Math.hypot(f[0], f[1], f[2]);
  f = [f[0] / fl, f[1] / fl, f[2] / fl];
  // right = f × up(0,1,0)
  let r = [-f[2], 0, f[0]];
  const rl = Math.hypot(r[0], r[2]) || 1;
  r = [r[0] / rl, 0, r[2] / rl];
  // up = r × f
  const u = [
    r[1] * f[2] - r[2] * f[1],
    r[2] * f[0] - r[0] * f[2],
    r[0] * f[1] - r[1] * f[0],
  ];
  const ortho = cam.projection === 'orthographic';
  const focal = 1 / Math.tan((cam.fov * DEG) / 2);
  const orthoScale = 1 / Math.max(0.1, d * 0.4);
  const near = 0.01;

  // Writes [sx, sy, depth] into out; returns false if behind the camera.
  const project = (X, Y, Z, out) => {
    const px = X - C[0];
    const py = Y - C[1];
    const pz = Z - C[2];
    const xv = px * r[0] + py * r[1] + pz * r[2];
    const yv = px * u[0] + py * u[1] + pz * u[2];
    const zv = px * f[0] + py * f[1] + pz * f[2];
    out[2] = zv;
    if (ortho) {
      out[0] = xv * orthoScale;
      out[1] = -yv * orthoScale;
      return true;
    }
    if (zv < near) return false;
    out[0] = (xv / zv) * focal;
    out[1] = (-yv / zv) * focal;
    return true;
  };

  return { project, ortho, position: C };
}

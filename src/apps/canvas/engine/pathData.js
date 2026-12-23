// Fast parser for SVG path data. Feeds a GeometryBuilder with absolute
// move / line / cubic / close commands; quadratics and arcs become cubics.

const isDigit = (c) => c >= 48 && c <= 57;

export function parsePath(d, out) {
  const n = d.length;
  let i = 0;
  let ok = true;

  const skip = () => {
    while (i < n) {
      const c = d.charCodeAt(i);
      if (c === 32 || c === 44 || (c >= 9 && c <= 13)) i++;
      else break;
    }
  };
  const num = () => {
    skip();
    const start = i;
    let c = d.charCodeAt(i);
    let neg = false;
    if (c === 45 || c === 43) {
      neg = c === 45;
      c = d.charCodeAt(++i);
    }
    let v = 0;
    let digits = 0;
    let exp = 0;
    while (isDigit(c)) {
      v = v * 10 + (c - 48);
      digits++;
      c = d.charCodeAt(++i);
    }
    if (c === 46) {
      c = d.charCodeAt(++i);
      while (isDigit(c)) {
        v = v * 10 + (c - 48);
        digits++;
        exp--;
        c = d.charCodeAt(++i);
      }
    }
    if (!digits) {
      ok = false;
      return 0;
    }
    let slow = digits > 15;
    if (c === 101 || c === 69) {
      let j = i + 1;
      const s = d.charCodeAt(j);
      if (s === 45 || s === 43) j++;
      if (isDigit(d.charCodeAt(j))) {
        while (isDigit(d.charCodeAt(j))) j++;
        i = j;
        slow = true;
      }
    }
    if (slow) return parseFloat(d.slice(start, i));
    if (exp) v /= 10 ** -exp;
    return neg ? -v : v;
  };
  // Arc flags may be written without separators: "a1 1 0 01.5.5".
  const flag = () => {
    skip();
    const c = d.charCodeAt(i++);
    if (c !== 48 && c !== 49) ok = false;
    return c === 49;
  };
  const more = () => {
    skip();
    if (i >= n) return false;
    const c = d.charCodeAt(i);
    return isDigit(c) || c === 45 || c === 43 || c === 46;
  };

  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let cx = 0; // last control point, for S and T
  let cy = 0;
  let prev = '';
  let started = false; // is a sub path open?

  const begin = () => {
    if (!started) {
      out.moveTo(x, y);
      started = true;
    }
  };

  while (ok) {
    skip();
    if (i >= n) break;
    const letter = d[i++];
    const op = letter.toUpperCase();
    const rel = letter !== op;
    if (!'MLHVCSQTAZ'.includes(op)) break;
    if (op === 'Z') {
      if (started) out.close();
      started = false;
      x = sx;
      y = sy;
      prev = op;
      continue;
    }
    let first = true;
    do {
      const ox = rel ? x : 0;
      const oy = rel ? y : 0;
      if (op === 'M') {
        const nx = ox + num();
        const ny = oy + num();
        if (!ok) break;
        x = nx;
        y = ny;
        if (first) {
          sx = x;
          sy = y;
          out.moveTo(x, y);
          started = true;
        } else {
          out.lineTo(x, y);
        }
      } else if (op === 'L' || op === 'H' || op === 'V') {
        const nx = op === 'V' ? x : ox + num();
        const ny = op === 'H' ? y : oy + num();
        if (!ok) break;
        begin();
        x = nx;
        y = ny;
        out.lineTo(x, y);
      } else if (op === 'C' || op === 'S') {
        let x1 = x;
        let y1 = y;
        if (op === 'C') {
          x1 = ox + num();
          y1 = oy + num();
        } else if (prev === 'C' || prev === 'S') {
          x1 = 2 * x - cx;
          y1 = 2 * y - cy;
        }
        const x2 = ox + num();
        const y2 = oy + num();
        const nx = ox + num();
        const ny = oy + num();
        if (!ok) break;
        begin();
        out.curveTo(x1, y1, x2, y2, nx, ny);
        cx = x2;
        cy = y2;
        x = nx;
        y = ny;
      } else if (op === 'Q' || op === 'T') {
        let x1 = x;
        let y1 = y;
        if (op === 'Q') {
          x1 = ox + num();
          y1 = oy + num();
        } else if (prev === 'Q' || prev === 'T') {
          x1 = 2 * x - cx;
          y1 = 2 * y - cy;
        }
        const nx = ox + num();
        const ny = oy + num();
        if (!ok) break;
        begin();
        quad(out, x, y, x1, y1, nx, ny);
        cx = x1;
        cy = y1;
        x = nx;
        y = ny;
      } else {
        const rx = num();
        const ry = num();
        const rot = num();
        const large = flag();
        const sweep = flag();
        const nx = ox + num();
        const ny = oy + num();
        if (!ok) break;
        begin();
        arc(out, x, y, rx, ry, rot, large, sweep, nx, ny);
        x = nx;
        y = ny;
      }
      first = false;
      prev = op;
    } while (more());
  }
}

function quad(out, x0, y0, x1, y1, x, y) {
  out.curveTo(
    x0 + (2 / 3) * (x1 - x0), y0 + (2 / 3) * (y1 - y0),
    x + (2 / 3) * (x1 - x), y + (2 / 3) * (y1 - y),
    x, y
  );
}

/** Elliptical arc to cubics, following the SVG implementation notes. */
export function arc(out, x1, y1, rx, ry, rotDeg, large, sweep, x2, y2) {
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (x1 === x2 && y1 === y2) return;
  if (!rx || !ry) {
    out.lineTo(x2, y2);
    return;
  }
  const phi = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const px = cos * dx + sin * dy;
  const py = -sin * dx + cos * dy;
  const over = (px * px) / (rx * rx) + (py * py) / (ry * ry);
  if (over > 1) {
    rx *= Math.sqrt(over);
    ry *= Math.sqrt(over);
  }
  const den = rx * rx * py * py + ry * ry * px * px;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - den) / den));
  const cpx = (k * rx * py) / ry;
  const cpy = (-k * ry * px) / rx;
  const cx = cos * cpx - sin * cpy + (x1 + x2) / 2;
  const cy = sin * cpx + cos * cpy + (y1 + y2) / 2;
  const a0 = Math.atan2((py - cpy) / ry, (px - cpx) / rx);
  let da = Math.atan2((-py - cpy) / ry, (-px - cpx) / rx) - a0;
  if (sweep && da < 0) da += 2 * Math.PI;
  if (!sweep && da > 0) da -= 2 * Math.PI;
  const steps = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 2) - 1e-9));
  const step = da / steps;
  const h = (4 / 3) * Math.tan(step / 4);
  const at = (ux, uy) => [cx + cos * rx * ux - sin * ry * uy, cy + sin * rx * ux + cos * ry * uy];
  for (let s = 0; s < steps; s++) {
    const a = a0 + s * step;
    const b = a + step;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const cb = Math.cos(b);
    const sb = Math.sin(b);
    const [ax, ay] = at(ca - h * sa, sa + h * ca);
    const [bx, by] = at(cb + h * sb, sb - h * cb);
    const [ex, ey] = s === steps - 1 ? [x2, y2] : at(cb, sb);
    out.curveTo(ax, ay, bx, by, ex, ey);
  }
}

// Page -> plotter SVG: millimetres, strokes only, one Inkscape layer per colour
// (one pen each), everything cut off at the edge of the paper.
import { C, L, M, clipSegment, eachSegment, getBlocks, subBoxOf } from './geometry';
import { mul, transformBox } from './matrix';

const fmt = (v) => {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? '0' : String(r);
};

function wholePath(geo, sub, m) {
  const { cmds, pts } = geo;
  let p = geo.subPt[sub];
  let d = '';
  const at = (i) => {
    const x = pts[i];
    const y = pts[i + 1];
    return `${fmt(m[0] * x + m[2] * y + m[4])} ${fmt(m[1] * x + m[3] * y + m[5])}`;
  };
  for (let c = geo.subCmd[sub]; c < geo.subCmd[sub + 1]; c++) {
    const cmd = cmds[c];
    if (cmd === M || cmd === L) {
      d += (cmd === M ? 'M' : 'L') + at(p);
      p += 2;
    } else if (cmd === C) {
      d += `C${at(p)} ${at(p + 2)} ${at(p + 4)}`;
      p += 6;
    } else {
      d += 'Z';
    }
  }
  return d;
}

/** A sub path that crosses the paper edge: flattened and cut. */
function clippedPath(geo, sub, m, page) {
  const { subBlock } = getBlocks(geo);
  let d = '';
  let lx = NaN;
  let ly = NaN;
  for (let b = subBlock[sub]; b < subBlock[sub + 1]; b++) {
    eachSegment(geo, b, m, 24, (ax, ay, bx, by) => {
      const t = clipSegment(ax, ay, bx, by, page);
      if (!t || t[1] <= t[0]) return false;
      const x0 = ax + (bx - ax) * t[0];
      const y0 = ay + (by - ay) * t[0];
      const x1 = ax + (bx - ax) * t[1];
      const y1 = ay + (by - ay) * t[1];
      if (Math.abs(x0 - lx) > 1e-6 || Math.abs(y0 - ly) > 1e-6 || !d) d += `M${fmt(x0)} ${fmt(y0)}`;
      d += `L${fmt(x1)} ${fmt(y1)}`;
      lx = x1;
      ly = y1;
      return false;
    });
  }
  return d;
}

/** Returns { svg, paths, cut } where `cut` counts paths trimmed or left out. */
export function exportSvg(doc) {
  const { w, h } = doc.page;
  const page = [0, 0, w, h];
  const layers = new Map();
  let paths = 0;
  let cut = 0;
  for (const { geo, m, edits } of doc.objects) {
    for (let i = 0; i < geo.count; i++) {
      if (edits.hidden.has(i)) continue;
      const sm = edits.moved.get(i);
      const full = sm ? mul(m, sm) : m;
      const b = transformBox(full, subBoxOf(geo, i));
      let d = '';
      if (b[0] >= -1e-3 && b[1] >= -1e-3 && b[2] <= w + 1e-3 && b[3] <= h + 1e-3) {
        d = wholePath(geo, i, full);
      } else {
        cut++;
        if (b[0] < w && b[2] > 0 && b[1] < h && b[3] > 0) d = clippedPath(geo, i, full, page);
      }
      if (!d) continue;
      const color = geo.colors[geo.elemColor[geo.subElem[i]]];
      let list = layers.get(color);
      if (!list) layers.set(color, (list = []));
      list.push(`<path d="${d}"/>`);
      paths++;
    }
  }
  const out = [
    '<?xml version="1.0" encoding="UTF-8" standalone="no"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${fmt(w)}mm" height="${fmt(h)}mm" viewBox="0 0 ${fmt(w)} ${fmt(h)}">`,
  ];
  let n = 0;
  layers.forEach((list, color) => {
    n++;
    out.push(
      `<g id="layer${n}" inkscape:groupmode="layer" inkscape:label="${n} ${color}" fill="none" stroke="${color}" stroke-width="${fmt(doc.pen)}" stroke-linecap="round" stroke-linejoin="round">`
    );
    for (const p of list) out.push(p);
    out.push('</g>');
  });
  out.push('</svg>');
  return { svg: out.join('\n'), paths, cut };
}

import { B_CRIT } from './physics';
import { eachVisibleDot, photonRing } from './dots';
import { paperColor, paperSize, viewOf } from './settings';

const MARGIN = 10; // mm kept clear around the drawing

// Visit marks in narrow strips, alternately left to right and right to left,
// to keep pen-up travel short.
function plotOrder(marks, width, height) {
  const strips = Math.max(1, Math.round(Math.sqrt((marks.length * height) / width / 3)));
  const row = (m) => Math.min(strips - 1, Math.floor((m[1] / height) * strips));
  return marks
    .map((m) => ({ m, row: row(m) }))
    .sort((a, b) => a.row - b.row || (a.row % 2 ? b.m[0] - a.m[0] : a.m[0] - b.m[0]))
    .map((x) => x.m);
}

/** The current frame as an SVG in millimetres, one layer per pen. */
export function buildSvg(settings, dots, measure, time) {
  const [w, h] = paperSize(settings);
  const view = viewOf(settings);
  const cr = Math.cos(view.roll);
  const sr = Math.sin(view.roll);
  const layers = settings.inks.map(() => []);
  const inside = (x, y) => x >= MARGIN && y >= MARGIN && x <= w - MARGIN && y <= h - MARGIN;

  const add = (pts, color) => {
    let mark = [];
    const flush = () => {
      if (mark.length >= (pts.length > 2 ? 4 : 2)) layers[color].push(mark);
      mark = [];
    };
    for (let i = 0; i < pts.length; i += 2) {
      const x = w / 2 + (pts[i] * cr - pts[i + 1] * sr) * view.mmPerM;
      const y = h / 2 - (pts[i] * sr + pts[i + 1] * cr) * view.mmPerM;
      if (inside(x, y)) mark.push(x, y);
      else flush();
    }
    flush();
  };
  eachVisibleDot(dots, view, measure, time, add);
  if (view.ring) {
    const ring = photonRing(view.cosT, view.sinT, view.ringGap, B_CRIT);
    for (let i = 0; i < ring.length; i += 2) add([ring[i], ring[i + 1]], 0);
  }

  const n = (v) => +v.toFixed(2);
  const groups = layers.map((marks, i) => {
    const d = plotOrder(marks, w, h)
      .map((m) => {
        // A dot is a pen tap: a stroke too short to see, with round ends.
        if (m.length === 2) return `M${n(m[0])} ${n(m[1])}h.01`;
        let s = `M${n(m[0])} ${n(m[1])}L`;
        for (let k = 2; k < m.length; k += 2) s += `${k > 2 ? ' ' : ''}${n(m[k])} ${n(m[k + 1])}`;
        return s;
      });
    // Split long layers so that editors don't choke on one giant path.
    const paths = [];
    for (let k = 0; k < d.length; k += 2000) paths.push(`<path d="${d.slice(k, k + 2000).join('')}"/>`);
    return `<g inkscape:groupmode="layer" inkscape:label="${i + 1} pen" id="pen-${i + 1}" stroke="${settings.inks[i]}">\n${paths.join('\n')}\n</g>`;
  });
  const paper = settings.dark
    ? `<g inkscape:groupmode="layer" inkscape:label="% paper" id="paper"><rect width="${w}" height="${h}" fill="${paperColor(settings)}"/></g>\n`
    : '';
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">
${paper}<g fill="none" stroke-width="${settings.pen}" stroke-linecap="round" stroke-linejoin="round">
${groups.join('\n')}
</g>
</svg>
`;
  return { svg, marks: layers.reduce((s, l) => s + l.length, 0) };
}

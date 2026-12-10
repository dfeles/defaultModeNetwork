// Plotter-friendly SVG: millimetre units, one Inkscape layer per pen,
// stroke-only paths with no fills, coordinates rounded to 0.01 mm.

const fmt = (v) => {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function pathData(p) {
  let d = `M${fmt(p[0])} ${fmt(p[1])}`;
  for (let k = 2; k < p.length; k += 2) d += `L${fmt(p[k])} ${fmt(p[k + 1])}`;
  return d;
}

export function buildSvg(result, { penWidth = 0.3, useLayerColors = false, title = 'terrain' } = {}) {
  const [w, h] = result.page;
  const out = [];
  out.push('<?xml version="1.0" encoding="UTF-8" standalone="no"?>');
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" ` +
      `width="${fmt(w)}mm" height="${fmt(h)}mm" viewBox="0 0 ${fmt(w)} ${fmt(h)}">`
  );
  out.push(`<title>${esc(title)}</title>`);
  for (const layer of result.layers) {
    if (!layer.paths.length) continue;
    const stroke = useLayerColors ? layer.color : '#000000';
    out.push(
      `<g inkscape:groupmode="layer" inkscape:label="${esc(layer.name)}" id="${esc(layer.id)}" ` +
        `fill="none" stroke="${esc(stroke)}" stroke-width="${fmt(penWidth)}" stroke-linecap="round" stroke-linejoin="round">`
    );
    for (const p of layer.paths) out.push(`<path d="${pathData(p)}"/>`);
    out.push('</g>');
  }
  out.push('</svg>');
  return out.join('\n');
}

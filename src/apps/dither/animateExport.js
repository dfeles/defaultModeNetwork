import { hersheyPaths } from '../../shared/lib/hersheyFont';

const CELL = 200;

/** Pull the viewBox and inner markup out of an SVG document string. */
function parseSvg(text) {
  if (!text) return null;
  const vbMatch = text.match(/viewBox=["']([^"']+)["']/);
  const wMatch = text.match(/<svg[^>]+width=["']([0-9.]+)["']/);
  const hMatch = text.match(/<svg[^>]+height=["']([0-9.]+)["']/);
  let vb = vbMatch ? vbMatch[1] : null;
  if (!vb && wMatch && hMatch) vb = `0 0 ${wMatch[1]} ${hMatch[1]}`;
  if (!vb) vb = '0 0 100 100';
  const inner = text.replace(/<\?xml[^?]*\?>/g, '').replace(/<svg[^>]*>/g, '').replace(/<\/svg>/g, '').trim()
    // Control characters are not allowed in XML
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
  return { vb, inner };
}

export const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

/** The corners a kento is printed on. */
export const kentoCorners = (k) => (k.corner === 'all' ? CORNERS : CORNERS.filter((c) => c === k.corner));

const crossSvg = (x, y, arm, color) =>
  `<path d="M${x - arm} ${y}H${x + arm}M${x} ${y - arm}V${y + arm}" stroke="${color || '#ffffff'}" stroke-width="0.5" fill="none" stroke-linecap="round"/>\n`;

/** Frames in grid order. */
export const orderFrames = (layers, reverse) => (reverse ? [...layers].reverse() : layers);

/**
 * Lay the Animate frames out on grid pages with corner labels ("kentos").
 * Returns [{ svg, filename }], one per page.
 */
export async function buildAnimateGridSvgs(layers, s) {
  const pad = s.animateGridPadding;
  const margin = s.animateGridMargin;
  const cols = s.animateGridCols;
  const rows = s.animateGridRows;
  const totalW = cols * CELL + (cols - 1) * pad;
  const totalH = rows * CELL + (rows - 1) * pad;
  const inner = CELL - margin * 2;
  const cornerPos = (corner, outside, cx, cy) => {
    const inset = outside ? -pad / 2 : margin + 4;
    return {
      x: corner.endsWith('left') ? cx + inset : cx + CELL - inset,
      y: corner.startsWith('top') ? cy + inset : cy + CELL - inset,
    };
  };

  const ordered = orderFrames(layers, s.animateGridReverse);
  const texts = await Promise.all(ordered.map((l) => fetch(l.imagePreviewUrl).then((r) => r.text()).catch(() => null)));
  const frames = texts.map(parseSvg);

  const perPage = cols * rows;
  const pageCount = Math.max(1, Math.ceil(frames.length / perPage));
  const pages = [];
  for (let p = 0; p < pageCount; p++) {
    let defs = '';
    let cells = '';
    for (let i = 0; i < perPage; i++) {
      const globalIndex = p * perPage + i;
      const cx = (i % cols) * (CELL + pad);
      const cy = Math.floor(i / cols) * (CELL + pad);
      const clipId = `cell-clip-${p}-${i}`;
      defs += `<clipPath id="${clipId}"><rect x="${cx + margin}" y="${cy + margin}" width="${inner}" height="${inner}"/></clipPath>\n`;
      const frame = frames[globalIndex];
      if (frame) {
        // The clip goes on a group: on the inner <svg> it would use the frame's own coordinates
        cells += `<g clip-path="url(#${clipId})"><svg x="${cx + margin}" y="${cy + margin}" width="${inner}" height="${inner}" viewBox="${frame.vb}" preserveAspectRatio="xMidYMid meet">\n${frame.inner}\n</svg></g>\n`;
      }
      for (const k of s.animateKentos) {
        const size = k.size || 10;
        const label = k.type === 'text' ? (k.text || '') : k.type === 'number' ? String(globalIndex + 1) : null;
        for (const corner of kentoCorners(k)) {
          const pos = cornerPos(corner, k.outsidePad, cx, cy);
          if (k.type === 'cross') {
            cells += crossSvg(pos.x, pos.y, size, k.color);
          } else if (label) {
            const { paths } = hersheyPaths(label, { font: k.font || 'futural', size, x: pos.x, y: pos.y });
            cells += paths.map((d) =>
              `<path d="${d}" stroke="${k.color || '#ffffff'}" stroke-width="1" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
            ).join('\n') + '\n';
          }
        }
      }
    }
    if (s.animateGridCorners) {
      // One cross in the middle of each gap, and on the outer edges
      const line = (i, count, total) => (i === 0 ? 0 : i === count ? total : i * (CELL + pad) - pad / 2);
      for (let c = 0; c <= cols; c++) {
        for (let r = 0; r <= rows; r++) {
          cells += crossSvg(line(c, cols, totalW), line(r, rows, totalH), s.animateGridCornerSize, s.animateGridCornerColor);
        }
      }
    }
    const background = s.animateBgColor ? `<rect width="${totalW}" height="${totalH}" fill="${s.animateBgColor}"/>\n` : '';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">\n<defs>\n${defs}</defs>\n${background}${cells}</svg>`;
    const suffix = pageCount > 1 ? `-p${String(p + 1).padStart(3, '0')}` : '';
    pages.push({ svg, filename: `animate-grid${suffix}.svg` });
  }
  return pages;
}

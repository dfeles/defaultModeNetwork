// SVG text -> geometry in millimetres. Every shape becomes an outline, because
// that is all a pen can draw: fills are traced, stroke widths are dropped.
import { GeometryBuilder } from './geometry';
import { ID, mul, translate } from './matrix';
import { arc, parsePath } from './pathData';

const PX = 25.4 / 96; // one CSS pixel in mm
const UNIT = { px: 1, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, pt: 96 / 72, pc: 16, q: 96 / 101.6, em: 16, rem: 16, ex: 8 };

/** Length in px. Percentages are relative to `base`. */
function length(value, base = 0, fallback = 0) {
  if (value == null) return fallback;
  const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*([a-z%]*)/i.exec(value);
  if (!m) return fallback;
  const v = parseFloat(m[1]);
  if (m[2] === '%') return (v / 100) * base;
  return v * (UNIT[m[2].toLowerCase()] || 1);
}

const numbers = (s) => (s ? (s.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number) : []);

function parseTransform(s) {
  let m = ID;
  if (!s) return m;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let t;
  while ((t = re.exec(s))) {
    const [a = 0, b, c, d, e, f] = numbers(t[2]);
    const rad = (a * Math.PI) / 180;
    if (t[1] === 'matrix') m = mul(m, [a, b, c, d, e, f]);
    else if (t[1] === 'translate') m = mul(m, translate(a, b || 0));
    else if (t[1] === 'scale') m = mul(m, [a, 0, 0, b === undefined ? a : b, 0, 0]);
    else if (t[1] === 'skewX') m = mul(m, [1, 0, Math.tan(rad), 1, 0, 0]);
    else if (t[1] === 'skewY') m = mul(m, [1, Math.tan(rad), 0, 1, 0, 0]);
    else {
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const x = b || 0;
      const y = c || 0;
      m = mul(m, [cos, sin, -sin, cos, x - cos * x + sin * y, y - sin * x - cos * y]);
    }
  }
  return m;
}

/** viewBox + preserveAspectRatio, mapped onto a width x height viewport. */
function viewBoxMatrix(el, w, h) {
  const vb = numbers(el.getAttribute('viewBox'));
  if (vb.length !== 4 || !(vb[2] > 0) || !(vb[3] > 0)) return { m: ID, w, h };
  const par = el.getAttribute('preserveAspectRatio') || '';
  let sx = w / vb[2];
  let sy = h / vb[3];
  let x = 0;
  let y = 0;
  if (!par.includes('none')) {
    const s = par.includes('slice') ? Math.max(sx, sy) : Math.min(sx, sy);
    const at = (axis) => {
      const k = new RegExp(`${axis}(Min|Mid|Max)`).exec(par);
      return !k || k[1] === 'Mid' ? 0.5 : k[1] === 'Min' ? 0 : 1;
    };
    x = (w - vb[2] * s) * at('x');
    y = (h - vb[3] * s) * at('Y');
    sx = s;
    sy = s;
  }
  return { m: [sx, 0, 0, sy, x - vb[0] * sx, y - vb[1] * sy], w: vb[2], h: vb[3] };
}

let probe = null;
const colorCache = new Map();
/** Any CSS colour -> #rrggbb. Gradients and unknown values become black. */
function normalizeColor(value) {
  let c = colorCache.get(value);
  if (c) return c;
  if (!probe) probe = document.createElement('canvas').getContext('2d');
  probe.fillStyle = '#000000';
  probe.fillStyle = value;
  c = probe.fillStyle;
  if (c[0] !== '#') {
    const [r = 0, g = 0, b = 0] = numbers(c);
    c = `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  }
  if (colorCache.size > 5000) colorCache.clear();
  colorCache.set(value, c);
  return c;
}

const PROPS = ['stroke', 'fill', 'color', 'display', 'visibility', 'opacity', 'stroke-dasharray', 'clip-path', 'mask'];
const SKIP = new Set([
  'defs', 'symbol', 'clippath', 'mask', 'marker', 'pattern', 'lineargradient', 'radialgradient', 'filter',
  'style', 'script', 'title', 'desc', 'metadata', 'sodipodi:namedview',
]);
const SHAPES = new Set(['path', 'line', 'polyline', 'polygon', 'rect', 'circle', 'ellipse']);

function collectRules(root) {
  const rules = [];
  const add = (list) => {
    for (const r of list) {
      if (r.selectorText && r.style) {
        const decl = PROPS.map((p) => [p, r.style.getPropertyValue(p)]).filter(([, v]) => v);
        if (!decl.length) continue;
        for (const selector of r.selectorText.split(',')) {
          const weight =
            (selector.match(/#/g) || []).length * 10000 +
            (selector.match(/[.[:]/g) || []).length * 100 +
            (selector.match(/(^|[\s>+~])[a-z]/gi) || []).length;
          rules.push({ selector: selector.trim(), decl, weight });
        }
      } else if (r.cssRules && (!r.media || window.matchMedia(r.media.mediaText).matches)) {
        add(r.cssRules);
      }
    }
  };
  root.querySelectorAll('style').forEach((el) => {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(el.textContent);
      add(sheet.cssRules);
    } catch (e) {
      // Unreadable stylesheet: shapes keep their attributes.
    }
  });
  return rules.sort((a, b) => a.weight - b.weight);
}

function findRoot(text) {
  let doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  let root = doc.documentElement;
  if (doc.querySelector('parsererror') || !root || root.localName !== 'svg') {
    // Not well-formed (often a missing namespace): the HTML parser is forgiving.
    doc = new DOMParser().parseFromString(text, 'text/html');
    root = doc.querySelector('svg');
  }
  return root;
}

function drawShape(tag, el, out, vp) {
  const len = (name, base, fallback) => length(el.getAttribute(name), base, fallback);
  if (tag === 'path') {
    parsePath(el.getAttribute('d') || '', out);
  } else if (tag === 'line') {
    out.moveTo(len('x1', vp.w), len('y1', vp.h));
    out.lineTo(len('x2', vp.w), len('y2', vp.h));
  } else if (tag === 'polyline' || tag === 'polygon') {
    const p = numbers(el.getAttribute('points'));
    if (p.length < 4) return;
    out.moveTo(p[0], p[1]);
    for (let i = 2; i + 1 < p.length; i += 2) out.lineTo(p[i], p[i + 1]);
    if (tag === 'polygon') out.close();
  } else if (tag === 'rect') {
    const x = len('x', vp.w);
    const y = len('y', vp.h);
    const w = len('width', vp.w);
    const h = len('height', vp.h);
    if (!(w > 0) || !(h > 0)) return;
    let rx = len('rx', vp.w, NaN);
    let ry = len('ry', vp.h, NaN);
    if (Number.isNaN(rx)) rx = Number.isNaN(ry) ? 0 : ry;
    if (Number.isNaN(ry)) ry = rx;
    rx = Math.min(rx, w / 2);
    ry = Math.min(ry, h / 2);
    if (!(rx > 0) || !(ry > 0)) {
      out.moveTo(x, y);
      out.lineTo(x + w, y);
      out.lineTo(x + w, y + h);
      out.lineTo(x, y + h);
    } else {
      out.moveTo(x + rx, y);
      out.lineTo(x + w - rx, y);
      arc(out, x + w - rx, y, rx, ry, 0, false, true, x + w, y + ry);
      out.lineTo(x + w, y + h - ry);
      arc(out, x + w, y + h - ry, rx, ry, 0, false, true, x + w - rx, y + h);
      out.lineTo(x + rx, y + h);
      arc(out, x + rx, y + h, rx, ry, 0, false, true, x, y + h - ry);
      out.lineTo(x, y + ry);
      arc(out, x, y + ry, rx, ry, 0, false, true, x + rx, y);
    }
    out.close();
  } else {
    const cx = len('cx', vp.w);
    const cy = len('cy', vp.h);
    const rx = tag === 'circle' ? len('r', Math.hypot(vp.w, vp.h) / Math.SQRT2) : len('rx', vp.w);
    const ry = tag === 'circle' ? rx : len('ry', vp.h);
    if (!(rx > 0) || !(ry > 0)) return;
    out.moveTo(cx + rx, cy);
    arc(out, cx + rx, cy, rx, ry, 0, false, true, cx - rx, cy);
    arc(out, cx - rx, cy, rx, ry, 0, false, true, cx + rx, cy);
    out.close();
  }
}

/**
 * Returns { geo, size: [w, h] in mm, notes: string[] }. The geometry's origin is
 * the top left corner of the file's own page. Throws when nothing is drawable.
 */
export function importSvg(text) {
  const root = findRoot(text);
  if (!root) throw new Error('This is not an SVG file');

  const vb = numbers(root.getAttribute('viewBox'));
  const hasBox = vb.length === 4 && vb[2] > 0 && vb[3] > 0;
  const absolute = (v) => v != null && !/%|auto/.test(v) && length(v) > 0;
  const wa = root.getAttribute('width');
  const ha = root.getAttribute('height');
  let w = absolute(wa) ? length(wa) : 0;
  let h = absolute(ha) ? length(ha) : 0;
  if (hasBox) {
    if (!w && !h) [, , w, h] = vb;
    else if (!w) w = (h * vb[2]) / vb[3];
    else if (!h) h = (w * vb[3]) / vb[2];
  } else {
    w = w || 300;
    h = h || 150;
  }

  const out = new GeometryBuilder();
  const rules = collectRules(root);
  const skipped = { text: 0, image: 0, background: 0 };
  let clipped = false;
  let dashed = false;
  let budget = 3e6; // stops runaway nested <use>
  let ids = null;
  const byId = (href) => {
    if (!href || href[0] !== '#') return null;
    if (!ids) {
      ids = new Map();
      root.querySelectorAll('[id]').forEach((el) => ids.set(el.id, el));
    }
    return ids.get(href.slice(1));
  };

  const styleOf = (el, inherited) => {
    const own = {};
    for (const p of PROPS) {
      const v = el.getAttribute(p);
      if (v) own[p] = v;
    }
    for (const r of rules) {
      let match = false;
      try {
        match = el.matches(r.selector);
      } catch (e) {
        // selector the browser can't match
      }
      if (match) for (const [p, v] of r.decl) own[p] = v;
    }
    const inline = el.getAttribute('style');
    if (inline) {
      for (const part of inline.split(';')) {
        const k = part.indexOf(':');
        if (k < 0) continue;
        const name = part.slice(0, k).trim();
        if (PROPS.includes(name)) own[name] = part.slice(k + 1).replace('!important', '').trim();
      }
    }
    if (own['clip-path'] && own['clip-path'] !== 'none') clipped = true;
    if (own.mask && own.mask !== 'none') clipped = true;
    const pick = (p) => (own[p] && own[p] !== 'inherit' ? own[p] : inherited[p]);
    return {
      stroke: pick('stroke'),
      fill: pick('fill'),
      color: pick('color'),
      visibility: pick('visibility'),
      dash: own['stroke-dasharray'] || inherited.dash,
      gone: own.display === 'none' || (own.opacity !== undefined && parseFloat(own.opacity) === 0),
    };
  };

  const paint = (value, style) => {
    if (!value || value === 'none' || value === 'transparent') return null;
    if (/^currentcolor$/i.test(value)) return normalizeColor(style.color || '#000');
    if (value.startsWith('url(')) return '#000000';
    return normalizeColor(value);
  };

  const walk = (el, m, inherited, vp, depth, refs) => {
    if (--budget < 0) throw new Error('This SVG is too complex to import');
    const tag = el.localName.toLowerCase();
    if (SKIP.has(tag) && !(tag === 'symbol' && refs > 0 && depth === 0)) return;
    if (tag === 'text' || tag === 'image' || tag === 'foreignobject') {
      skipped[tag === 'image' ? 'image' : 'text']++;
      return;
    }
    const style = styleOf(el, inherited);
    if (style.gone) return;
    const isRoot = el === root;
    let local = isRoot ? m : mul(m, parseTransform(el.getAttribute('transform')));

    if (SHAPES.has(tag)) {
      if (style.visibility === 'hidden' || style.visibility === 'collapse') return;
      const stroke = paint(style.stroke, style);
      const fill = tag === 'line' ? null : paint(style.fill, style);
      if (!stroke && !fill) return;
      if (tag === 'rect' && !stroke) {
        // A page-sized filled rectangle is a background, not a drawing.
        const rw = length(el.getAttribute('width'), vp.w) * Math.abs(local[0]);
        const rh = length(el.getAttribute('height'), vp.h) * Math.abs(local[3]);
        if (rw >= w * PX * 0.98 && rh >= h * PX * 0.98) {
          skipped.background++;
          return;
        }
      }
      if (stroke && style.dash && /[1-9]/.test(style.dash)) dashed = true;
      out.element(stroke || fill, local);
      drawShape(tag, el, out, vp);
      return;
    }

    if (tag === 'use') {
      if (refs > 16) return;
      const target = byId(el.getAttribute('href') || el.getAttribute('xlink:href'));
      if (!target) return;
      local = mul(local, translate(length(el.getAttribute('x'), vp.w), length(el.getAttribute('y'), vp.h)));
      let inner = vp;
      if (target.localName === 'symbol') {
        const uw = length(el.getAttribute('width') || '100%', vp.w);
        const uh = length(el.getAttribute('height') || '100%', vp.h);
        const v = viewBoxMatrix(target, uw, uh);
        local = mul(local, v.m);
        inner = { w: v.w, h: v.h };
      }
      walk(target, local, style, inner, 0, refs + 1);
      return;
    }

    let inner = vp;
    if (tag === 'svg' && !isRoot) {
      const sw = length(el.getAttribute('width') || '100%', vp.w);
      const sh = length(el.getAttribute('height') || '100%', vp.h);
      const v = viewBoxMatrix(el, sw, sh);
      local = mul(mul(local, translate(length(el.getAttribute('x'), vp.w), length(el.getAttribute('y'), vp.h))), v.m);
      inner = { w: v.w, h: v.h };
    }
    for (let c = el.firstElementChild; c; c = c.nextElementSibling) walk(c, local, style, inner, depth + 1, refs);
  };

  const v = viewBoxMatrix(root, w, h);
  walk(root, mul([PX, 0, 0, PX, 0, 0], v.m), { fill: '#000', color: '#000' }, { w: v.w, h: v.h }, 0, 0);
  const geo = out.build();

  const notes = [];
  if (skipped.text) notes.push('text was skipped, convert it to outlines first');
  if (skipped.image) notes.push('embedded images were skipped');
  if (skipped.background) notes.push('the background rectangle was left out');
  if (clipped) notes.push('clipping masks are ignored');
  if (dashed) notes.push('dashed lines became solid');
  if (!geo.count) {
    throw new Error(skipped.text ? 'Only text found. Convert it to outlines first' : 'No paths found in this SVG');
  }
  return { geo, size: [w * PX, h * PX], notes };
}

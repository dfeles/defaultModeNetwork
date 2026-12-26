// The Notebook: one person's path, drawn as a single line from the start of the
// observation to now, using the marks from the sketchbook legend. The line is
// handwriting, not a map: its shape comes from what the person is going through.

import { hersheyPaths } from '../../shared/lib/hersheyFont';

const RATE = 20; // samples a second
const WINDOW = 1500; // points kept on the page
const TAU = Math.PI * 2;

export const LEGEND = [
  { id: 'individual', label: 'individual' },
  { id: 'path', label: 'memory / path' },
  { id: 'event', label: 'event (size)' },
  { id: 'turn', label: 'change of mind' },
  { id: 'harmony', label: 'harmony' },
  { id: 'conflict', label: 'conflict' },
  { id: 'indecision', label: 'indecision' },
  { id: 'connection', label: 'event connection' },
];

export class Notebook {
  constructor() {
    this.reset();
  }

  reset() {
    this.points = [];
    this.marks = [];
    this.pen = { x: 0, y: 0, angle: -0.5 };
    this.count = 0; // samples since the start of the observation
    this.clock = null;
    this.last = null;
    this.lean = 0;
    this.torn = 0;
    this.calm = 0;
    this.harmony = null;
    this.quiet = { event: 0, conflict: 0, turn: 0 };
    this.side = 0;
  }

  /** Feed one reading of the followed person. `mind` comes from the engine. */
  observe(mind) {
    const { person, time } = mind;
    if (this.id !== person.id || (this.clock !== null && time < this.clock)) {
      this.reset();
      this.id = person.id;
    }
    if (this.clock === null) this.clock = time;
    // Readings arrive at whatever rate the GPU manages; the pen moves at its own.
    let budget = 8;
    while (time - this.clock >= 1 / RATE && budget > 0) {
      this.clock += 1 / RATE;
      budget -= 1;
      this.advance(person, mind);
    }
    if (budget === 0) this.clock = time;
  }

  advance(person, mind) {
    const heading = Math.atan2(person.vel[1], person.vel[0]);
    let turn = 0;
    if (this.last !== null) {
      turn = heading - this.last;
      turn -= Math.round(turn / TAU) * TAU;
    }
    this.last = heading;
    this.lean = this.lean * 0.9 + turn * RATE * 0.1;

    const unsure = Math.abs(person.opinion) < 0.35 ? 1 : 0;
    const lost = person.accord < 0.45 ? 1 : 0;
    this.torn += ((unsure || lost ? 1 : 0) - this.torn) * 0.05;
    const inHarmony = person.accord > 0.93 && person.clash < 0.12;
    this.calm = inHarmony ? this.calm + 1 : 0;
    Object.keys(this.quiet).forEach((k) => { this.quiet[k] = Math.max(0, this.quiet[k] - 1); });

    // Handwriting: calm makes long waves, being torn makes loops that go nowhere.
    const pen = this.pen;
    const t = this.count / RATE;
    const knot = Math.max(0, this.torn - 0.45) / 0.55;
    const wave = 0.95 * Math.sin(t * 0.8) + 0.55 * Math.sin(t * 0.33 + 1) + Math.max(-0.9, Math.min(0.9, this.lean * 0.5));
    const pullHome = -pen.y * 0.011;
    if (knot > 0.05) {
      pen.angle += (0.28 + 0.16 * Math.sin(t * 2.1)) * knot * (Math.sin(t * 0.5) > -0.2 ? 1 : -1);
    } else {
      const aim = wave + pullHome;
      let d = aim - pen.angle;
      d -= Math.round(d / TAU) * TAU;
      pen.angle += d * 0.14;
    }
    const stride = 2.1 - knot * 0.7;
    pen.x += Math.cos(pen.angle) * stride + knot * 0.35;
    pen.y += Math.sin(pen.angle) * stride;
    this.count += 1;
    this.points.push([pen.x, pen.y, pen.angle]);

    this.notice(person, mind);
    this.trim();
  }

  mark(type, extra) {
    this.marks.push({ type, at: this.count - 1, ...extra });
  }

  notice(person, mind) {
    if (person.arousal > 0.8 && !this.quiet.event) {
      // One, two or three ticks, by how much of the group is caught up in it.
      const size = mind.arousal > 0.2 ? 3 : mind.arousal > 0.06 ? 2 : 1;
      this.mark('event', { size });
      this.mark('connection', { up: this.pen.y > 0 });
      this.quiet.event = RATE * 4;
    }
    if (person.clash > 0.45 && !this.quiet.conflict) {
      this.mark('conflict');
      this.quiet.conflict = RATE * 7;
    }
    const side = person.opinion > 0.3 ? 1 : person.opinion < -0.3 ? -1 : 0;
    if (side && this.side && side !== this.side && !this.quiet.turn) {
      this.mark('turn');
      this.quiet.turn = RATE * 3;
    }
    if (side) this.side = side;
    if (this.calm === RATE * 3) {
      const recent = this.marks.some((m) => m.type === 'harmony' && this.count - m.to < RATE * 6);
      if (!recent) {
        this.harmony = { type: 'harmony', at: this.count - 1, to: this.count - 1 };
        this.marks.push(this.harmony);
      }
    }
    if (this.harmony) {
      this.harmony.to = this.count - 1;
      if (this.calm === 0 || this.harmony.to - this.harmony.at > RATE * 5) this.harmony = null;
    }
  }

  trim() {
    const extra = this.points.length - WINDOW;
    if (extra <= 0) return;
    this.points.splice(0, extra);
    const first = this.count - this.points.length;
    this.marks = this.marks.filter((m) => (m.to ?? m.at) >= first);
  }

  /**
   * The page as plain strokes, for both the screen and SVG.
   * Returns [{ d: [[x, y], ...], width, accent, dots }]
   */
  strokes({ width, height, scale = 1 }) {
    const out = [];
    const pts = this.points;
    if (pts.length < 2) return out;
    const first = this.count - pts.length;
    const margin = 56 * scale;
    const tip = pts[pts.length - 1];
    const endX = Math.min(width - margin * 1.4, margin + (tip[0] - pts[0][0]) * scale);
    const place = (x, y) => [endX + (x - tip[0]) * scale, height * 0.5 + y * scale];
    const line = pts.map((p) => place(p[0], p[1]));
    const seen = line.findIndex((p) => p[0] > -20);
    const push = (d, w = 1.2, more = {}) => out.push({ d, width: w * scale, ...more });
    push(line.slice(Math.max(0, seen)), 2);

    const at = (index) => {
      const i = Math.min(pts.length - 1, Math.max(0, index - first));
      return { p: line[i], a: pts[i][2] };
    };
    const local = ({ p, a }, x, y) => [
      p[0] + (Math.cos(a) * x - Math.sin(a) * y) * scale,
      p[1] + (Math.sin(a) * x + Math.cos(a) * y) * scale,
    ];
    const circle = (o, cx, cy, r) => Array.from({ length: 21 }, (_, i) => local(o, cx + Math.cos((i / 20) * TAU) * r, cy + Math.sin((i / 20) * TAU) * r));

    if (first === 0) {
      const o = { p: line[0], a: 0 };
      push([local(o, -9, 0), local(o, 9, 0)], 2);
    }

    this.marks.forEach((m) => {
      if (m.at < first && m.type !== 'harmony') return;
      const o = at(m.at);
      if (o.p[0] < -40) return;
      if (m.type === 'event') {
        for (let k = 0; k < m.size; k++) {
          const x = (k - (m.size - 1) / 2) * 6;
          const s = 8 + m.size * 2;
          push([local(o, x - 2, -s), local(o, x + 2, s)], 1.8);
        }
      } else if (m.type === 'turn') {
        push(circle(o, 0, 0, 6.5), 1.6, { accent: true });
      } else if (m.type === 'conflict') {
        const c = { p: [o.p[0], o.p[1]], a: 0 };
        push([[5, 12], [-1, 21], [4, 20], [-3, 32]].map(([x, y]) => local(c, x, y)), 1.8, { accent: true });
      } else if (m.type === 'connection') {
        const up = m.up ? -1 : 1;
        const c = { p: o.p, a: 0 };
        const other = Array.from({ length: 24 }, (_, i) => local(c, -26 + i * 2.6, up * (30 + 9 * Math.sin(i * 0.33) + i * 0.35)));
        push(other, 1.1);
        push([local(c, 0, up * 5), local(c, 0, up * 38)], 1.2, { dots: true });
      } else if (m.type === 'harmony') {
        const inner = [];
        const outer = [];
        for (let i = Math.max(first, m.at); i <= m.to; i += 1) {
          inner.push(local(at(i), 0, 5));
          if ((i - m.at) % 4 === 0) outer.push(local(at(i), 0, 11));
        }
        if (inner.length > 1) push(inner, 1.2);
        outer.forEach((p) => push([p, [p[0] + 0.01, p[1]]], 2.2, { round: true }));
      }
    });

    // The individual, always at now
    const now = { p: line[line.length - 1], a: tip[2] };
    push([local(now, -7, -7), local(now, 2, 0), local(now, -7, 7)], 2);
    return out;
  }
}

const toPath = (d) => `M${d.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('L')}`;

export function drawStrokes(ctx, strokes, ink, accent) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  strokes.forEach((s) => {
    ctx.strokeStyle = s.accent ? accent : ink;
    ctx.lineWidth = s.width;
    ctx.setLineDash(s.dots ? [0.1, s.width * 3.2] : []);
    ctx.stroke(new Path2D(toPath(s.d)));
  });
  ctx.setLineDash([]);
}

/** Small example strokes for the legend, in a 34x22 box. */
export function legendStrokes(id) {
  const wave = (f, n = 24) => Array.from({ length: n }, (_, i) => f(i / (n - 1)));
  switch (id) {
    case 'individual': return [{ d: [[11, 4], [21, 11], [11, 18]] }];
    case 'path': return [{ d: wave((t) => [3 + t * 28, 12 - Math.sin(t * 5) * 6]) }];
    case 'event': return [{ d: [[3, 13], [31, 9]] }, ...[13, 17, 21].map((x) => ({ d: [[x - 1, 4], [x + 1, 18]] }))];
    case 'turn': return [{ d: [[4, 17], [30, 5]] }, { d: wave((t) => [17 + Math.cos(t * TAU) * 5, 11 + Math.sin(t * TAU) * 5]), accent: true }];
    case 'harmony': {
      const arc = (r) => (t) => [17 - Math.cos(t * Math.PI) * r, 19 - Math.sin(t * Math.PI) * r * 1.05];
      return [{ d: wave(arc(8)) }, { d: wave(arc(11)) }, { d: wave(arc(15)), dots: true }];
    }
    case 'conflict': return [{ d: [[20, 2], [14, 11], [20, 10], [13, 20]], accent: true }];
    case 'indecision': return [{ d: wave((t) => [5 + t * 22 + Math.cos(t * 24) * 5, 11 + Math.sin(t * 24) * (3 + t * 5)], 70) }];
    default: return [
      { d: wave((t) => [3 + t * 27, 5 + Math.sin(t * 4) * 2.5]) },
      { d: wave((t) => [3 + t * 27, 18 - Math.sin(t * 4) * 2.5]) },
      { d: [[17, 8], [17, 16]], dots: true },
    ];
  }
}

/** The page as a plotter-ready SVG: single strokes, lettering included. */
export function notebookSvg(notebook, { width, height, ink, accent, paper }) {
  const body = notebook.strokes({ width, height: height - 60 });
  const path = (s, extra = '') =>
    `<path d="${toPath(s.d)}" stroke-width="${(s.width || 1.4).toFixed(2)}"${s.dots ? ' stroke-dasharray="0.1 4"' : ''}${extra}/>`;
  const text = (words, x, y, size) =>
    hersheyPaths(words, { font: 'futural', size, x, y, letterSpacing: size * 0.14 }).paths.map((d) => `<path d="${d}" stroke-width="1"/>`).join('');
  const step = (width - 80) / LEGEND.length;
  const legend = LEGEND.map((item, i) => {
    const x = 40 + i * step;
    const marks = legendStrokes(item.id);
    const group = (accented) => marks.filter((s) => !!s.accent === accented).map((s) => path(s)).join('');
    return {
      ink: `<g transform="translate(${x.toFixed(1)} ${height - 64})">${group(false)}</g>${text(item.label, x, height - 34, 11)}`,
      accent: `<g transform="translate(${x.toFixed(1)} ${height - 64})">${group(true)}</g>`,
    };
  });
  const layer = (id, color, content) =>
    `<g id="${id}" fill="none" stroke="${color}" stroke-linecap="round" stroke-linejoin="round">${content}</g>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect id="paper" width="${width}" height="${height}" fill="${paper}"/>`,
    layer('ink', ink, body.filter((s) => !s.accent).map((s) => path(s)).join('') + legend.map((l) => l.ink).join('')),
    layer('accent', accent, body.filter((s) => s.accent).map((s) => path(s)).join('') + legend.map((l) => l.accent).join('')),
    '</svg>',
  ].join('\n');
}

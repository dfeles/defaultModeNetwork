// Draws the scene into off-screen buffers and composites them on screen.
//
// Three layers: `base` (everything at rest), `lift` (what is being dragged) and
// `sel` (highlighted sub paths). Panning, zooming and dragging only move the
// finished buffers around, which costs the same for 10 lines or a million. Sharp
// re-renders happen in small time slices in between, so input never waits.
import { chunkPath } from './geometry';
import { ID, emptyBox, inv, isUniform, meanScale, mul, transformBox, unionBox } from './matrix';

const PAD = 96; // extra CSS pixels rendered around the viewport
const BUDGET = 9; // ms of drawing per frame
const MIN_QUOTA = 2000;
const MAX_QUOTA = 1e6;

const makeLayer = () => ({ items: [], rev: 0, D: ID, buf: null });
const isIdentityScale = (t) =>
  Math.abs(t[0] - 1) < 1e-6 && Math.abs(t[3] - 1) < 1e-6 && Math.abs(t[1]) < 1e-6 && Math.abs(t[2]) < 1e-6;

export default class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.layers = { base: makeLayer(), lift: makeLayer(), sel: makeLayer() };
    this.spare = [];
    this.job = null;
    this.pen = 0.3;
    // Browsers rasterise after our code returns, so time spent here says little.
    // The quota (blocks per frame) follows the real frame rate instead.
    this.quota = 20000;
    this.worked = false;
    this.lastFrame = 0;
    this.resize();
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    this.dpr = dpr;
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    this.canvas.width = Math.max(1, Math.round(this.width * dpr));
    this.canvas.height = Math.max(1, Math.round(this.height * dpr));
    this.pad = Math.round(PAD * dpr);
    this.bw = this.canvas.width + 2 * this.pad;
    this.bh = this.canvas.height + 2 * this.pad;
    this.spare = [];
    this.job = null;
    Object.values(this.layers).forEach((l) => l.rev++);
  }

  /** World (mm) -> device pixels, snapped so that panning stays pixel exact. */
  deviceView(view) {
    const s = view.s * this.dpr;
    return [s, 0, 0, s, Math.round(view.x * this.dpr), Math.round(view.y * this.dpr)];
  }

  /** items: [{ m, chunks, color? }] */
  setLayer(name, items) {
    const layer = this.layers[name];
    layer.items = items;
    layer.rev++;
    layer.D = ID;
    if (!items.length) this.release(layer);
  }

  release(layer) {
    if (layer.buf) this.recycle(layer.buf.canvas);
    layer.buf = null;
  }

  recycle(canvas) {
    if (this.spare.length < 2 && canvas.width === this.bw && canvas.height === this.bh) this.spare.push(canvas);
  }

  takeCanvas() {
    const canvas = this.spare.pop() || document.createElement('canvas');
    if (canvas.width !== this.bw || canvas.height !== this.bh) {
      canvas.width = this.bw;
      canvas.height = this.bh;
    } else {
      const ctx = canvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.bw, this.bh);
    }
    return canvas;
  }

  /** Everything is about to be dragged: the finished base becomes the lift. */
  liftAll(items) {
    const { base, lift } = this.layers;
    this.release(lift);
    lift.items = items;
    lift.D = ID;
    lift.rev++;
    if (base.buf) {
      lift.buf = base.buf;
      lift.buf.rev = base.buf.rev === base.rev ? lift.rev : -1;
      base.buf = null;
    }
    base.items = [];
    base.rev++;
    this.job = null;
  }

  /**
   * The drag is over and the document now contains its result. Keep showing the
   * same pixels until the sharp version is ready.
   */
  settle(view, asSelection) {
    const { base, lift, sel } = this.layers;
    this.job = null;
    if (lift.buf) {
      if (asSelection) {
        this.release(sel);
        sel.buf = { ...lift.buf, A: mul(lift.buf.A, inv(lift.D)), rev: -1 };
        lift.buf = null;
      } else {
        const V = this.deviceView(view);
        const canvas = this.takeCanvas();
        const ctx = canvas.getContext('2d');
        this.blit(ctx, base, V, this.pad);
        this.blit(ctx, lift, V, this.pad);
        this.release(base);
        base.buf = { canvas, A: mul([1, 0, 0, 1, this.pad, this.pad], V), rev: -1, full: false };
      }
    }
    this.release(lift);
    lift.items = [];
    lift.D = ID;
    lift.rev++;
  }

  blit(ctx, layer, V, offset = 0) {
    if (!layer.buf) return;
    const t = mul(mul(V, layer.D), inv(layer.buf.A));
    if (isIdentityScale(t)) ctx.setTransform(1, 0, 0, 1, t[4] + offset, t[5] + offset);
    else ctx.setTransform(t[0], t[1], t[2], t[3], t[4] + offset, t[5] + offset);
    ctx.drawImage(layer.buf.canvas, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  isStale(layer, V) {
    if (!layer.items.length) return false;
    const { buf } = layer;
    if (!buf || buf.rev !== layer.rev) return true;
    const t = mul(mul(V, layer.D), inv(buf.A));
    if (!isIdentityScale(t)) return true;
    if (buf.full) return false;
    return !(
      t[4] <= 0.5 && t[5] <= 0.5 &&
      t[4] + this.bw >= this.canvas.width - 0.5 && t[5] + this.bh >= this.canvas.height - 0.5
    );
  }

  startJob(layer, V) {
    const A = mul([1, 0, 0, 1, this.pad, this.pad], mul(V, layer.D));
    const list = [];
    let bounds = emptyBox();
    for (const item of layer.items) {
      const m = mul(A, item.m);
      const uniform = isUniform(m);
      const scale = meanScale(m);
      for (const chunk of item.chunks) {
        const b = transformBox(m, chunk.box);
        bounds = unionBox(bounds, b);
        if (b[0] > this.bw || b[1] > this.bh || b[2] < 0 || b[3] < 0) continue;
        list.push({ chunk, m, uniform, scale, color: item.color || displayColor(chunk.color) });
      }
    }
    const canvas = this.takeCanvas();
    const ctx = canvas.getContext('2d');
    const width = Math.max(this.pen * meanScale(V), 0.7, 0.5 * this.dpr);
    ctx.lineJoin = 'round';
    ctx.lineCap = width > 2 ? 'round' : 'butt';
    this.job = {
      layer, rev: layer.rev, A, canvas, ctx, list, width, i: 0,
      full: bounds[0] >= 2 && bounds[1] >= 2 && bounds[2] <= this.bw - 2 && bounds[3] <= this.bh - 2,
    };
  }

  stepJob(deadline) {
    const { job } = this;
    const { ctx } = job;
    while (job.i < job.list.length) {
      const { chunk, m, uniform, scale, color } = job.list[job.i++];
      ctx.strokeStyle = color;
      const path = chunkPath(chunk, 0.33 / scale);
      if (uniform) {
        ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
        ctx.lineWidth = (job.width * (color === HIGHLIGHT ? 1.6 : 1)) / scale;
        ctx.stroke(path);
      } else {
        // Stretched artwork: transform the path, not the pen.
        const p = new Path2D();
        p.addPath(path, new DOMMatrix(m));
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.lineWidth = job.width * (color === HIGHLIGHT ? 1.6 : 1);
        ctx.stroke(p);
      }
      this.left -= chunk.blocks.length + 32;
      if (this.left <= 0 || performance.now() > deadline) break;
    }
    if (job.i < job.list.length) return false;
    const { layer } = job;
    this.release(layer);
    layer.buf = { canvas: job.canvas, A: job.A, rev: job.rev, full: job.full };
    this.job = null;
    return true;
  }

  /** Render what fits in this frame. Returns true when more work is left. */
  update(view, now) {
    if (this.worked) {
      const dt = now - this.lastFrame;
      if (dt > 28) this.quota = Math.max(MIN_QUOTA, this.quota * Math.max(0.3, 20 / dt));
      else if (this.left <= 0) this.quota = Math.min(MAX_QUOTA, this.quota * 1.2);
    }
    this.lastFrame = now;
    this.left = this.quota;
    this.worked = false;
    const V = this.deviceView(view);
    const deadline = performance.now() + BUDGET;
    // A selection that keeps growing may lag a little, but has to show up.
    if (this.job && this.job.rev !== this.job.layer.rev && (this.job.layer !== this.layers.sel || !this.layers.sel.items.length)) {
      this.recycle(this.job.canvas);
      this.job = null;
    }
    const { lift, base, sel } = this.layers;
    do {
      if (!this.job) {
        const next = [lift, sel, base].find((l) => this.isStale(l, V));
        if (!next) return false;
        this.startJob(next, V);
      }
      this.stepJob(deadline);
      this.worked = true;
    } while (this.left > 0 && performance.now() < deadline);
    return !!this.job || [lift, sel, base].some((l) => this.isStale(l, V));
  }

  composite(view, drawUnder, drawOver) {
    const { ctx } = this;
    const V = this.deviceView(view);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawUnder(ctx, V, this.dpr);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.blit(ctx, this.layers.base, V);
    this.blit(ctx, this.layers.lift, V);
    this.blit(ctx, this.layers.sel, V);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    drawOver(ctx);
  }
}

export const HIGHLIGHT = '#0099ff';

const shown = new Map();
/** Near-white ink would be invisible on paper but still gets plotted: show it grey. */
function displayColor(c) {
  let v = shown.get(c);
  if (!v) {
    const n = parseInt(c.slice(1), 16);
    const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    v = lum > 0.88 ? '#b4b4b4' : c;
    shown.set(c, v);
  }
  return v;
}

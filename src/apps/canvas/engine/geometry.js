// Vector geometry in flat typed arrays, so a drawing with a million points is a
// handful of buffers instead of a million objects.
//
// A geometry is a list of "subs" (sub paths: one continuous pen stroke each).
// Everything derived from it (hit-test blocks, draw chunks) is cached on the
// side, so the geometry itself stays plain data that can go into IndexedDB.
import { ID, apply, emptyBox, inv, mul, scaleX, scaleY, transformBox, unionBox } from './matrix';

export const M = 0;
export const L = 1;
export const C = 2;
export const Z = 3;
const PTS = [2, 2, 6, 0];

const BLOCK = 64; // commands per hit-test block
const CHUNK = 2048; // commands per Path2D

let idCounter = 0;
export const newId = () => `${Date.now().toString(36)}-${(++idCounter).toString(36)}`;

class Growable {
  constructor(Type, size = 1024) {
    this.Type = Type;
    this.data = new Type(size);
    this.length = 0;
  }

  reserve(n) {
    if (this.length + n <= this.data.length) return;
    const next = new this.Type(Math.max(this.data.length * 2, this.length + n));
    next.set(this.data);
    this.data = next;
  }

  push(v) {
    if (this.length === this.data.length) this.reserve(1);
    this.data[this.length++] = v;
  }

  done() {
    return this.data.slice(0, this.length);
  }
}

/** Collects path commands and produces a geometry. */
export class GeometryBuilder {
  constructor() {
    this.cmds = new Growable(Uint8Array);
    this.pts = new Growable(Float64Array, 4096);
    this.subCmd = new Growable(Uint32Array);
    this.subPt = new Growable(Uint32Array);
    this.subElem = new Growable(Uint32Array);
    this.elemColor = new Growable(Uint16Array);
    this.colors = [];
    this.colorIndex = new Map();
    this.m = ID;
    this.open = false;
  }

  /** Start a new source element. Sub paths added next belong to it. */
  element(color, m) {
    this.endSub();
    let c = this.colorIndex.get(color);
    if (c === undefined) {
      c = this.colors.length;
      this.colors.push(color);
      this.colorIndex.set(color, c);
    }
    this.elemColor.push(c);
    this.m = m;
  }

  point(x, y) {
    const m = this.m;
    this.pts.push(m[0] * x + m[2] * y + m[4]);
    this.pts.push(m[1] * x + m[3] * y + m[5]);
  }

  moveTo(x, y) {
    this.endSub();
    this.subCmd.push(this.cmds.length);
    this.subPt.push(this.pts.length);
    this.subElem.push(this.elemColor.length - 1);
    this.cmds.push(M);
    this.point(x, y);
    this.open = true;
  }

  lineTo(x, y) {
    this.cmds.push(L);
    this.point(x, y);
  }

  curveTo(x1, y1, x2, y2, x, y) {
    this.cmds.push(C);
    this.point(x1, y1);
    this.point(x2, y2);
    this.point(x, y);
  }

  close() {
    this.cmds.push(Z);
  }

  /** Drop a sub path that never drew anything (a lone "M"). */
  endSub() {
    if (!this.open) return;
    this.open = false;
    const start = this.subCmd.data[this.subCmd.length - 1];
    if (this.cmds.length - start < 2) {
      this.cmds.length = start;
      this.pts.length = this.subPt.data[this.subPt.length - 1];
      this.subCmd.length--;
      this.subPt.length--;
      this.subElem.length--;
    }
  }

  build() {
    this.endSub();
    const count = this.subCmd.length;
    this.subCmd.push(this.cmds.length);
    this.subPt.push(this.pts.length);
    const geo = {
      id: newId(),
      count,
      cmds: this.cmds.done(),
      pts: this.pts.done(),
      subCmd: this.subCmd.done(),
      subPt: this.subPt.done(),
      subElem: this.subElem.done(),
      elemColor: this.elemColor.done(),
      colors: this.colors,
      subBox: null,
    };
    geo.subBox = computeSubBoxes(geo);
    return geo;
  }
}

// ---------------------------------------------------------------- bounds

function cubicRange(p0, p1, p2, p3, out) {
  let lo = Math.min(p0, p3);
  let hi = Math.max(p0, p3);
  if (p1 < lo || p1 > hi || p2 < lo || p2 > hi) {
    const a = -p0 + 3 * p1 - 3 * p2 + p3;
    const b = 2 * (p0 - 2 * p1 + p2);
    const c = p1 - p0;
    const at = (t) => {
      if (!(t > 0 && t < 1)) return;
      const u = 1 - t;
      const v = u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    };
    if (Math.abs(a) < 1e-12) {
      if (b) at(-c / b);
    } else {
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const s = Math.sqrt(disc);
        at((-b + s) / (2 * a));
        at((-b - s) / (2 * a));
      }
    }
  }
  out[0] = lo;
  out[1] = hi;
}

const range = [0, 0];

/** Exact bounds of one sub path after transforming it by m. */
export function subBounds(geo, sub, m = ID) {
  const { cmds, pts } = geo;
  const box = emptyBox();
  let p = geo.subPt[sub];
  let x = 0;
  let y = 0;
  const X = (i) => m[0] * pts[i] + m[2] * pts[i + 1] + m[4];
  const Y = (i) => m[1] * pts[i] + m[3] * pts[i + 1] + m[5];
  for (let c = geo.subCmd[sub]; c < geo.subCmd[sub + 1]; c++) {
    const cmd = cmds[c];
    if (cmd === Z) continue;
    if (cmd === C) {
      const nx = X(p + 4);
      const ny = Y(p + 4);
      cubicRange(x, X(p), X(p + 2), nx, range);
      if (range[0] < box[0]) box[0] = range[0];
      if (range[1] > box[2]) box[2] = range[1];
      cubicRange(y, Y(p), Y(p + 2), ny, range);
      if (range[0] < box[1]) box[1] = range[0];
      if (range[1] > box[3]) box[3] = range[1];
      x = nx;
      y = ny;
    } else {
      x = X(p);
      y = Y(p);
      if (x < box[0]) box[0] = x;
      if (x > box[2]) box[2] = x;
      if (y < box[1]) box[1] = y;
      if (y > box[3]) box[3] = y;
    }
    p += PTS[cmd];
  }
  return box;
}

function computeSubBoxes(geo) {
  const out = new Float64Array(geo.count * 4);
  for (let i = 0; i < geo.count; i++) out.set(subBounds(geo, i), i * 4);
  return out;
}

export const subBoxOf = (geo, i) => [
  geo.subBox[i * 4],
  geo.subBox[i * 4 + 1],
  geo.subBox[i * 4 + 2],
  geo.subBox[i * 4 + 3],
];

// ---------------------------------------------------------------- edits
// Per-object changes to single sub paths: which are deleted and which have been
// moved (sub index -> matrix, in the geometry's own space). Never mutated.

export const NO_EDITS = Object.freeze({ hidden: new Set(), moved: new Map() });

const boundsCache = new WeakMap(); // edits -> WeakMap(geo -> box)

/** Bounds of an object's visible sub paths, in the geometry's own space. */
export function objectBounds(obj) {
  let byGeo = boundsCache.get(obj.edits);
  if (!byGeo) boundsCache.set(obj.edits, (byGeo = new WeakMap()));
  let box = byGeo.get(obj.geo);
  if (!box) {
    const { geo, edits } = obj;
    const { subBox } = geo;
    box = emptyBox();
    const hasHidden = edits.hidden.size > 0;
    const hasMoved = edits.moved.size > 0;
    for (let i = 0, k = 0; i < geo.count; i++, k += 4) {
      if ((hasHidden && edits.hidden.has(i)) || (hasMoved && edits.moved.has(i))) continue;
      if (subBox[k] < box[0]) box[0] = subBox[k];
      if (subBox[k + 1] < box[1]) box[1] = subBox[k + 1];
      if (subBox[k + 2] > box[2]) box[2] = subBox[k + 2];
      if (subBox[k + 3] > box[3]) box[3] = subBox[k + 3];
    }
    for (const [i, m] of edits.moved) {
      if (!edits.hidden.has(i)) box = unionBox(box, subBounds(geo, i, m));
    }
    byGeo.set(geo, box);
  }
  return box;
}

/** Copy some sub paths (with their edits applied) into a geometry of their own. */
export function extractSubs(obj, subs) {
  const { geo, edits } = obj;
  const b = new GeometryBuilder();
  let lastElem = -1;
  for (const i of [...subs].sort((x, y) => x - y)) {
    if (edits.hidden.has(i)) continue;
    const elem = geo.subElem[i];
    const m = edits.moved.get(i) || ID;
    if (elem !== lastElem) b.element(geo.colors[geo.elemColor[elem]], m);
    lastElem = elem;
    b.m = m;
    let p = geo.subPt[i];
    const q = geo.pts;
    for (let c = geo.subCmd[i]; c < geo.subCmd[i + 1]; c++) {
      const cmd = geo.cmds[c];
      if (cmd === M) b.moveTo(q[p], q[p + 1]);
      else if (cmd === L) b.lineTo(q[p], q[p + 1]);
      else if (cmd === C) b.curveTo(q[p], q[p + 1], q[p + 2], q[p + 3], q[p + 4], q[p + 5]);
      else b.close();
      p += PTS[cmd];
    }
  }
  return b.build();
}

// ---------------------------------------------------------------- blocks

const blockCache = new WeakMap();

/** Runs of up to 64 commands with a bounding box each, for hit tests and culling. */
export function getBlocks(geo) {
  let blocks = blockCache.get(geo);
  if (blocks) return blocks;
  const { cmds, pts, count } = geo;
  let n = 0;
  for (let i = 0; i < count; i++) n += Math.ceil((geo.subCmd[i + 1] - geo.subCmd[i]) / BLOCK);
  const cmd = new Uint32Array(n + 1);
  const pt = new Uint32Array(n + 1);
  const sub = new Uint32Array(n);
  const box = new Float64Array(n * 4);
  const subBlock = new Uint32Array(count + 1);
  let b = 0;
  for (let i = 0; i < count; i++) {
    subBlock[i] = b;
    let p = geo.subPt[i];
    const start = geo.subPt[i];
    const end = geo.subCmd[i + 1];
    for (let c = geo.subCmd[i]; c < end; ) {
      cmd[b] = c;
      pt[b] = p;
      sub[b] = i;
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      const add = (k) => {
        const x = pts[k];
        const y = pts[k + 1];
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      };
      if (cmds[c] !== M) add(p - 2);
      const stop = Math.min(end, c + BLOCK);
      for (; c < stop; c++) {
        const k = PTS[cmds[c]];
        for (let j = 0; j < k; j += 2) add(p + j);
        if (cmds[c] === Z) add(start);
        p += k;
      }
      box[b * 4] = x0;
      box[b * 4 + 1] = y0;
      box[b * 4 + 2] = x1;
      box[b * 4 + 3] = y1;
      b++;
    }
  }
  subBlock[count] = b;
  cmd[b] = cmds.length;
  pt[b] = pts.length;
  blocks = { n: b, cmd, pt, sub, box, subBlock };
  blockCache.set(geo, blocks);
  return blocks;
}

// ---------------------------------------------------------------- draw chunks
// A chunk is about 2000 commands of one colour drawn with a single stroke()
// call. `mats` holds a matrix per block for sub paths that were moved.

function makeChunk(geo, color, blocks, mats) {
  const { box: bb } = getBlocks(geo);
  const box = emptyBox();
  for (let i = 0; i < blocks.length; i++) {
    let k = blocks[i] * 4;
    let b = bb;
    if (mats && mats[i]) {
      b = transformBox(mats[i], [bb[k], bb[k + 1], bb[k + 2], bb[k + 3]]);
      k = 0;
    }
    if (b[k] < box[0]) box[0] = b[k];
    if (b[k + 1] < box[1]) box[1] = b[k + 1];
    if (b[k + 2] > box[2]) box[2] = b[k + 2];
    if (b[k + 3] > box[3]) box[3] = b[k + 3];
  }
  return { geo, color, blocks, mats, box, paths: new Map() };
}

function buildChunks(geo, subs, matOf) {
  const blk = getBlocks(geo);
  const chunks = [];
  const open = new Map();
  const flush = (color, o) => {
    if (o.blocks.length) chunks.push(makeChunk(geo, geo.colors[color], o.blocks, matOf ? o.mats : null));
    o.blocks = [];
    o.mats = [];
    o.size = 0;
  };
  const addSub = (i) => {
    const color = geo.elemColor[geo.subElem[i]];
    let o = open.get(color);
    if (!o) open.set(color, (o = { blocks: [], mats: [], size: 0 }));
    const m = matOf ? matOf(i) : null;
    for (let b = blk.subBlock[i]; b < blk.subBlock[i + 1]; b++) {
      o.blocks.push(b);
      if (matOf) o.mats.push(m);
      o.size += blk.cmd[b + 1] - blk.cmd[b];
      if (o.size >= CHUNK) flush(color, o);
    }
  };
  if (subs) for (const i of subs) addSub(i);
  else for (let i = 0; i < geo.count; i++) addSub(i);
  open.forEach((o, color) => flush(color, o));
  return chunks;
}

const geoChunks = new WeakMap(); // geo -> { chunks, chunkOf }

function getGeoChunks(geo) {
  let g = geoChunks.get(geo);
  if (!g) {
    const chunks = buildChunks(geo, null, null);
    const chunkOf = new Uint32Array(getBlocks(geo).n);
    chunks.forEach((c, i) => c.blocks.forEach((b) => (chunkOf[b] = i)));
    g = { chunks, chunkOf };
    geoChunks.set(geo, g);
  }
  return g;
}

const editedChunks = new WeakMap(); // edits -> WeakMap(geo -> chunks)

/** Everything an object draws. Chunks without edited sub paths are shared. */
export function objectChunks(obj) {
  const { geo, edits } = obj;
  const base = getGeoChunks(geo);
  if (!edits.hidden.size && !edits.moved.size) return base.chunks;
  let byGeo = editedChunks.get(edits);
  if (!byGeo) editedChunks.set(edits, (byGeo = new WeakMap()));
  let list = byGeo.get(geo);
  if (list) return list;
  const { subBlock, sub } = getBlocks(geo);
  const touched = new Set();
  const touch = (i) => {
    for (let b = subBlock[i]; b < subBlock[i + 1]; b++) touched.add(base.chunkOf[b]);
  };
  edits.hidden.forEach(touch);
  edits.moved.forEach((m, i) => touch(i));
  list = [];
  base.chunks.forEach((chunk, i) => {
    if (!touched.has(i)) {
      list.push(chunk);
      return;
    }
    const keep = chunk.blocks.filter((b) => !edits.hidden.has(sub[b]) && !edits.moved.has(sub[b]));
    if (keep.length) list.push(makeChunk(geo, chunk.color, keep, null));
  });
  const moved = [...edits.moved.keys()].filter((i) => !edits.hidden.has(i));
  if (moved.length) list.push(...buildChunks(geo, moved, (i) => edits.moved.get(i)));
  byGeo.set(geo, list);
  return list;
}

/** Chunks for only the given sub paths of an object. */
export function subsetChunks(obj, subs) {
  const { moved, hidden } = obj.edits;
  const { geo } = obj;
  const matOf = moved.size ? (i) => moved.get(i) || null : null;
  const { chunks } = getGeoChunks(geo);
  const { sub, subBlock } = getBlocks(geo);
  let list = hidden.size ? [...subs].filter((i) => !hidden.has(i)) : subs;
  const long = subs.size > 500 || [...subs].some((i) => subBlock[i + 1] - subBlock[i] > 500);
  if (!long) return buildChunks(geo, list, matOf);
  // Large selections: reuse the finished paths of chunks that are fully selected.
  const wanted = new Uint8Array(geo.count);
  for (const i of list) if (!moved.has(i)) wanted[i] = 1;
  const out = [];
  for (const chunk of chunks) {
    const keep = chunk.blocks.filter((b) => wanted[sub[b]]);
    if (keep.length === chunk.blocks.length) out.push(chunk);
    else if (keep.length) out.push(makeChunk(geo, chunk.color, keep, null));
  }
  list = [...list].filter((i) => moved.has(i));
  if (list.length) out.push(...buildChunks(geo, list, matOf));
  return out;
}

function emitBlock(path, geo, b, m, tol) {
  const { cmds, pts } = geo;
  const blk = getBlocks(geo);
  const end = blk.cmd[b + 1];
  let c = blk.cmd[b];
  let p = blk.pt[b];
  const single = cmds[c] === M && end === geo.subCmd[blk.sub[b] + 1];
  const [ma, mb, mc, md, me, mf] = m || ID;
  const tol2 = tol * tol;
  let k = cmds[c] === M ? p : p - 2;
  let lx = ma * pts[k] + mc * pts[k + 1] + me;
  let ly = mb * pts[k] + md * pts[k + 1] + mf;
  path.moveTo(lx, ly);
  if (cmds[c] === M) {
    c++;
    p += 2;
  }
  for (; c < end; c++) {
    const cmd = cmds[c];
    if (cmd === L) {
      const x = ma * pts[p] + mc * pts[p + 1] + me;
      const y = mb * pts[p] + md * pts[p + 1] + mf;
      p += 2;
      const dx = x - lx;
      const dy = y - ly;
      if (dx * dx + dy * dy < tol2 && c !== end - 1) continue;
      path.lineTo(x, y);
      lx = x;
      ly = y;
    } else if (cmd === C) {
      const x1 = ma * pts[p] + mc * pts[p + 1] + me;
      const y1 = mb * pts[p] + md * pts[p + 1] + mf;
      const x2 = ma * pts[p + 2] + mc * pts[p + 3] + me;
      const y2 = mb * pts[p + 2] + md * pts[p + 3] + mf;
      const x = ma * pts[p + 4] + mc * pts[p + 5] + me;
      const y = mb * pts[p + 4] + md * pts[p + 5] + mf;
      p += 6;
      const far = Math.max(
        Math.abs(x1 - lx), Math.abs(y1 - ly),
        Math.abs(x2 - lx), Math.abs(y2 - ly),
        Math.abs(x - lx), Math.abs(y - ly)
      );
      if (far < tol) {
        if (c !== end - 1) continue;
        path.lineTo(x, y);
      } else {
        path.bezierCurveTo(x1, y1, x2, y2, x, y);
      }
      lx = x;
      ly = y;
    } else if (single) {
      path.closePath();
    } else {
      k = geo.subPt[blk.sub[b]];
      path.lineTo(ma * pts[k] + mc * pts[k + 1] + me, mb * pts[k] + md * pts[k + 1] + mf);
    }
  }
}

/**
 * Path2D for a chunk. `tol` is a third of a screen pixel in geometry units:
 * points closer together than that are skipped, which makes dense drawings
 * cheap to show zoomed out. Tolerances are quantised so paths get reused.
 */
export function chunkPath(chunk, tol) {
  const level = Math.floor(Math.log2(tol) / 2);
  let path = chunk.paths.get(level);
  if (!path) {
    path = new Path2D();
    const t = 4 ** level;
    for (let i = 0; i < chunk.blocks.length; i++) {
      emitBlock(path, chunk.geo, chunk.blocks[i], chunk.mats && chunk.mats[i], t);
    }
    if (chunk.paths.size > 1) chunk.paths.delete(chunk.paths.keys().next().value);
    chunk.paths.set(level, path);
  }
  return path;
}

// ---------------------------------------------------------------- hit tests

function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  let t = len ? ((px - ax) * dx + (py - ay) * dy) / len : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = ax + t * dx - px;
  const ey = ay + t * dy - py;
  return ex * ex + ey * ey;
}

/** Call fn(ax, ay, bx, by) for each straight piece of a block. Stops on true. */
export function eachSegment(geo, b, m, steps, fn) {
  const { cmds, pts } = geo;
  const blk = getBlocks(geo);
  const end = blk.cmd[b + 1];
  let p = blk.pt[b];
  const X = (i) => m[0] * pts[i] + m[2] * pts[i + 1] + m[4];
  const Y = (i) => m[1] * pts[i] + m[3] * pts[i + 1] + m[5];
  let x = 0;
  let y = 0;
  if (cmds[blk.cmd[b]] !== M) {
    x = X(p - 2);
    y = Y(p - 2);
  }
  for (let c = blk.cmd[b]; c < end; c++) {
    const cmd = cmds[c];
    if (cmd === M) {
      x = X(p);
      y = Y(p);
    } else if (cmd === L) {
      const nx = X(p);
      const ny = Y(p);
      if (fn(x, y, nx, ny)) return true;
      x = nx;
      y = ny;
    } else if (cmd === C) {
      const x0 = x;
      const y0 = y;
      const x1 = X(p);
      const y1 = Y(p);
      const x2 = X(p + 2);
      const y2 = Y(p + 2);
      const x3 = X(p + 4);
      const y3 = Y(p + 4);
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const u = 1 - t;
        const nx = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
        const ny = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
        if (fn(x, y, nx, ny)) return true;
        x = nx;
        y = ny;
      }
    } else {
      const s = geo.subPt[blk.sub[b]];
      const nx = X(s);
      const ny = Y(s);
      if (fn(x, y, nx, ny)) return true;
      x = nx;
      y = ny;
    }
    p += PTS[cmd];
  }
  return false;
}

/** Nearest sub path within `tol` world units of (x, y): { sub, dist } or null. */
export function hitSub(obj, x, y, tol) {
  const { geo, edits } = obj;
  const blk = getBlocks(geo);
  const { box, sub } = blk;
  let best = tol * tol;
  let found = -1;
  const test = (b, m) => {
    eachSegment(geo, b, m, 12, (ax, ay, bx, by) => {
      const d = segDist2(x, y, ax, ay, bx, by);
      // <= so that later (drawn on top) wins a tie.
      if (d <= best) {
        best = d;
        found = sub[b];
      }
      return false;
    });
  };
  const near = (m) => {
    const [lx, ly] = apply(inv(m), x, y);
    // The tolerance circle becomes an ellipse in local space; this box holds it.
    const i = inv(m);
    const rx = tol * Math.hypot(i[0], i[2]);
    const ry = tol * Math.hypot(i[1], i[3]);
    return [lx - rx, ly - ry, lx + rx, ly + ry];
  };
  const [x0, y0, x1, y1] = near(obj.m);
  const edited = edits.hidden.size > 0 || edits.moved.size > 0;
  for (let b = 0, k = 0; b < blk.n; b++, k += 4) {
    if (box[k] > x1 || box[k + 2] < x0 || box[k + 1] > y1 || box[k + 3] < y0) continue;
    if (edited && (edits.hidden.has(sub[b]) || edits.moved.has(sub[b]))) continue;
    test(b, obj.m);
  }
  for (const [i, sm] of edits.moved) {
    if (edits.hidden.has(i)) continue;
    const m = mul(obj.m, sm);
    const n = near(m);
    for (let b = blk.subBlock[i]; b < blk.subBlock[i + 1]; b++) {
      const k = b * 4;
      if (box[k] > n[2] || box[k + 2] < n[0] || box[k + 1] > n[3] || box[k + 3] < n[1]) continue;
      test(b, m);
    }
  }
  return found < 0 ? null : { sub: found, dist: Math.sqrt(best) };
}

/** Clip a segment to a box. Returns [t0, t1] or null when it misses. */
export function clipSegment(ax, ay, bx, by, r) {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const edge = (p, q) => {
    if (p === 0) return q >= 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return edge(-dx, ax - r[0]) && edge(dx, r[2] - ax) && edge(-dy, ay - r[1]) && edge(dy, r[3] - ay)
    ? [t0, t1]
    : null;
}

/** All sub paths of an object that touch a world-space rectangle. */
export function subsInRect(obj, rect) {
  const { geo, edits } = obj;
  const blk = getBlocks(geo);
  const out = new Set();
  const edited = edits.hidden.size > 0 || edits.moved.size > 0;
  const { subBox } = geo;
  // The rectangle in local space: exact when the object isn't rotated, and
  // otherwise still good for ruling most sub paths out.
  const local = transformBox(inv(obj.m), rect);
  const straight = !obj.m[1] && !obj.m[2];
  for (let i = 0, k = 0; i < geo.count; i++, k += 4) {
    if (edited && edits.hidden.has(i)) continue;
    const sm = edited && edits.moved.get(i);
    if (!sm) {
      const x0 = subBox[k];
      const y0 = subBox[k + 1];
      const x1 = subBox[k + 2];
      const y1 = subBox[k + 3];
      if (x0 > local[2] || x1 < local[0] || y0 > local[3] || y1 < local[1]) continue;
      if (straight && x0 >= local[0] && x1 <= local[2] && y0 >= local[1] && y1 <= local[3]) {
        out.add(i);
        continue;
      }
    }
    const m = sm ? mul(obj.m, sm) : obj.m;
    const b = transformBox(m, subBoxOf(geo, i));
    if (b[0] > rect[2] || b[2] < rect[0] || b[1] > rect[3] || b[3] < rect[1]) continue;
    if (b[0] >= rect[0] && b[2] <= rect[2] && b[1] >= rect[1] && b[3] <= rect[3]) {
      out.add(i);
      continue;
    }
    for (let j = blk.subBlock[i]; j < blk.subBlock[i + 1]; j++) {
      if (eachSegment(geo, j, m, 8, (ax, ay, bx, by) => !!clipSegment(ax, ay, bx, by, rect))) {
        out.add(i);
        break;
      }
    }
  }
  return out;
}

/** Does the transformed box overlap the rectangle? (separating axis test) */
export function boxTouchesRect(m, box, rect) {
  const w = transformBox(m, box);
  if (w[0] > rect[2] || w[2] < rect[0] || w[1] > rect[3] || w[3] < rect[1]) return false;
  if (!scaleX(m) || !scaleY(m)) return true;
  const l = transformBox(inv(m), rect);
  return !(l[0] > box[2] || l[2] < box[0] || l[1] > box[3] || l[3] < box[1]);
}

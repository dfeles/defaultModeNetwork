// The editor: document, selection, history, pointer and keyboard handling.
// React only renders the chrome around it (see App.js) and listens for changes.
import {
  NO_EDITS, boxTouchesRect, chunkPath, extractSubs, getBlocks, hitSub, newId, objectBounds,
  objectChunks, subBounds, subBoxOf, subsInRect, subsetChunks,
} from './geometry';
import { importSvg } from './importSvg';
import {
  ID, angleOf, apply, boxCorners, emptyBox, inv, isEmptyBox, meanScale, mul, rotateAt, scaleAt, scaleX,
  scaleY, transformBox, translate, unionBox,
} from './matrix';
import Renderer, { HIGHLIGHT } from './renderer';
import { loadState, saveState } from './storage';

export const isMac = /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
export const SCREEN_SCALE = 96 / 25.4; // CSS pixels per mm at 100%

const GUIDE = '#ff2d8a';
const HANDLE = 9; // px around an edge or corner that grabs it
const ROTATE = 22; // px outside a corner that rotates
const MIN_ZOOM = 0.02;
const MAX_ZOOM = 400;
const NONE = Object.freeze({ ids: new Set(), subs: null });
const CLIP_MARK = 'plotter-canvas:';

const emptyDoc = () => ({ objects: [], page: { size: 'A4', w: 210, h: 297 }, pen: 0.3 });
const selectObjects = (ids) => ({ ids: new Set(ids), subs: null });
const selectSubs = (map) => {
  const subs = new Map([...map].filter(([, set]) => set.size));
  return subs.size ? { ids: new Set(), subs } : NONE;
};

export default class Editor {
  constructor({ toast }) {
    this.toast = toast;
    this.doc = emptyDoc();
    this.sel = NONE;
    this.view = { s: 2, x: 0, y: 0 };
    this.past = [];
    this.future = [];
    this.gesture = null;
    this.keys = { space: false, mod: false, alt: false, shift: false };
    this.pointer = null;
    this.hover = null;
    this.clipboard = null;
    this.busy = null;
    this.listeners = new Set();
    this.version = 0;
    this.loaded = false;
  }

  // -------------------------------------------------------------- React glue

  subscribe = (fn) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getVersion = () => this.version;

  emit() {
    this.version++;
    this.listeners.forEach((fn) => fn());
  }

  attach(canvas) {
    this.canvas = canvas;
    this.renderer = new Renderer(canvas);
    const on = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts);
      return () => target.removeEventListener(type, fn, opts);
    };
    const observer = new ResizeObserver(() => {
      this.renderer.resize();
      if (this.pendingFit) this.zoomToPage();
      this.draw(true);
    });
    observer.observe(canvas);
    const offs = [
      on(canvas, 'pointerdown', this.onPointerDown),
      on(canvas, 'pointermove', this.onPointerMove),
      on(canvas, 'pointerup', this.onPointerUp),
      on(canvas, 'pointercancel', this.onCancel),
      on(canvas, 'pointerleave', () => {
        this.pointer = null;
        this.draw();
      }),
      on(canvas, 'dblclick', this.onDoubleClick),
      on(canvas, 'contextmenu', (e) => e.preventDefault()),
      on(canvas, 'wheel', this.onWheel, { passive: false }),
      on(canvas, 'gesturestart', this.onPinch, { passive: false }),
      on(canvas, 'gesturechange', this.onPinch, { passive: false }),
      on(window, 'keydown', this.onKeyDown),
      on(window, 'keyup', this.onKeyUp),
      on(window, 'blur', this.onBlur),
      on(document, 'copy', (e) => this.onCopy(e, false)),
      on(document, 'cut', (e) => this.onCopy(e, true)),
      on(document, 'paste', this.onPaste),
      on(window, 'pagehide', () => this.save()),
      () => observer.disconnect(),
    ];
    this.pendingFit = true;
    this.zoomToPage();
    this.sync();
    this.load();
    return () => {
      offs.forEach((off) => off());
      if (this.saveTimer) this.save(); // don't lose the last edit when switching apps
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    };
  }

  // -------------------------------------------------------------- storage

  async load() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const state = await loadState();
      if (!state || this.doc.objects.length) return;
      this.doc = state.doc;
      if (state.view && state.doc.objects.length) {
        this.view = state.view;
        this.pendingFit = false;
      } else {
        this.zoomToPage();
      }
      this.sync();
      this.emit();
    } catch (e) {
      this.storageBroken = true;
    }
  }

  saveSoon() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 500);
  }

  async save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    if (this.storageBroken) return;
    if (this.saving) {
      this.saveAgain = true;
      return;
    }
    this.saving = true;
    try {
      await saveState({ doc: this.doc, view: this.view });
    } catch (e) {
      this.storageBroken = true;
      this.toast('Autosave is not available, export before you close the tab', 'error');
    }
    this.saving = false;
    if (this.saveAgain) {
      this.saveAgain = false;
      this.save();
    }
  }

  // -------------------------------------------------------------- history

  commit(doc, sel = this.sel, tag = null) {
    const now = performance.now();
    const merge = tag && tag === this.lastTag && now - this.lastTime < 700;
    if (!merge) {
      this.past.push({ doc: this.doc, sel: this.sel });
      if (this.past.length > 200) this.past.shift();
    }
    this.lastTag = tag;
    this.lastTime = now;
    this.future = [];
    this.doc = doc;
    this.sel = sel;
    this.changed();
  }

  changed() {
    this.hover = null;
    this.sync();
    this.saveSoon();
    this.emit();
  }

  undo() {
    this.travel(this.past, this.future);
  }

  redo() {
    this.travel(this.future, this.past);
  }

  travel(from, to) {
    if (!from.length) return;
    to.push({ doc: this.doc, sel: this.sel });
    const s = from.pop();
    this.doc = s.doc;
    this.sel = s.sel;
    this.lastTag = null;
    this.changed();
  }

  // -------------------------------------------------------------- scene

  object(id) {
    return this.doc.objects.find((o) => o.id === id);
  }

  get hasSelection() {
    return this.sel.ids.size > 0 || !!this.sel.subs;
  }

  select(sel) {
    const same =
      !sel.subs && !this.sel.subs && sel.ids.size === this.sel.ids.size && [...sel.ids].every((i) => this.sel.ids.has(i));
    if (same) return;
    this.sel = sel;
    this.syncSelection();
    this.draw();
    this.emit();
  }

  /** Rebuild all layers from the document. */
  sync() {
    if (!this.renderer) return;
    this.renderer.pen = this.doc.pen;
    this.renderer.setLayer('base', this.doc.objects.map((o) => ({ m: o.m, chunks: objectChunks(o) })));
    this.syncSelection();
    this.draw();
  }

  syncSelection() {
    this.renderer.setLayer('sel', this.sel.subs ? this.subItems() : []);
  }

  subItems() {
    return [...this.sel.subs].map(([id, subs]) => {
      const o = this.object(id);
      return { m: o.m, chunks: subsetChunks(o, subs), color: HIGHLIGHT };
    });
  }

  /** Put the selection on the lift layer. With `keep` the originals stay visible. */
  lift(keep) {
    const { sel, doc, renderer } = this;
    if (sel.subs) {
      renderer.setLayer('sel', []);
      renderer.setLayer(
        'base',
        doc.objects.map((o) => {
          const subs = !keep && sel.subs.get(o.id);
          if (!subs) return { m: o.m, chunks: objectChunks(o) };
          const hidden = new Set(o.edits.hidden);
          subs.forEach((i) => hidden.add(i));
          return { m: o.m, chunks: objectChunks({ ...o, edits: { ...o.edits, hidden } }) };
        })
      );
      renderer.setLayer('lift', this.subItems());
      return;
    }
    const items = (list) => list.map((o) => ({ m: o.m, chunks: objectChunks(o) }));
    const lifted = doc.objects.filter((o) => sel.ids.has(o.id));
    const rest = keep ? doc.objects : doc.objects.filter((o) => !sel.ids.has(o.id));
    if (!rest.length) {
      renderer.liftAll(items(lifted));
    } else {
      renderer.setLayer('base', items(rest));
      renderer.setLayer('lift', items(lifted));
    }
  }

  // -------------------------------------------------------------- selection box

  /** { m, box }: an oriented box, m maps it to world space. Null when empty. */
  selectionBox() {
    const { doc, sel } = this;
    const c = this.boxCache;
    if (c && c.doc === doc && c.sel === sel) return c.value;
    let value = null;
    if (sel.subs) {
      const single = sel.subs.size === 1 && [...sel.subs][0];
      if (single && single[1].size === 1) {
        const o = this.object(single[0]);
        const [i] = single[1];
        const sm = o.edits.moved.get(i);
        value = { m: sm ? mul(o.m, sm) : o.m, box: subBoxOf(o.geo, i) };
      } else {
        let box = emptyBox();
        for (const [id, subs] of sel.subs) {
          const o = this.object(id);
          const straight = !o.m[1] && !o.m[2];
          const { subBox } = o.geo;
          const local = emptyBox();
          for (const i of subs) {
            const sm = o.edits.moved.get(i);
            if (straight && !sm) {
              const k = i * 4;
              if (subBox[k] < local[0]) local[0] = subBox[k];
              if (subBox[k + 1] < local[1]) local[1] = subBox[k + 1];
              if (subBox[k + 2] > local[2]) local[2] = subBox[k + 2];
              if (subBox[k + 3] > local[3]) local[3] = subBox[k + 3];
              continue;
            }
            const b = subBounds(o.geo, i, sm ? mul(o.m, sm) : o.m);
            if (b[0] < box[0]) box[0] = b[0];
            if (b[1] < box[1]) box[1] = b[1];
            if (b[2] > box[2]) box[2] = b[2];
            if (b[3] > box[3]) box[3] = b[3];
          }
          if (!isEmptyBox(local)) box = unionBox(box, transformBox(o.m, local));
        }
        value = { m: ID, box };
      }
    } else if (sel.ids.size === 1) {
      const o = this.object([...sel.ids][0]);
      if (o) value = { m: o.m, box: objectBounds(o) };
    } else if (sel.ids.size) {
      let box = emptyBox();
      for (const o of doc.objects) if (sel.ids.has(o.id)) box = unionBox(box, this.worldBox(o));
      value = { m: ID, box };
    }
    if (value && isEmptyBox(value.box)) value = null;
    this.boxCache = { doc, sel, value };
    return value;
  }

  worldBox(o) {
    return transformBox(o.m, objectBounds(o));
  }

  /** The selection box including the drag in progress. */
  liveBox() {
    const b = this.selectionBox();
    return b && this.gesture && this.gesture.W ? { m: mul(this.gesture.W, b.m), box: b.box } : b;
  }

  /** Numbers for the inspector, in mm and degrees. */
  metrics() {
    const b = this.liveBox();
    if (!b) return null;
    const w = transformBox(b.m, b.box);
    return {
      x: w[0],
      y: w[1],
      w: (b.box[2] - b.box[0]) * scaleX(b.m),
      h: (b.box[3] - b.box[1]) * scaleY(b.m),
      r: (angleOf(b.m) * 180) / Math.PI,
    };
  }

  // -------------------------------------------------------------- edits

  /** The document with the selection transformed by the world matrix W. */
  transformed(W, doc = this.doc, sel = this.sel) {
    const objects = doc.objects.map((o) => {
      if (sel.ids.has(o.id)) return { ...o, m: mul(W, o.m) };
      const subs = sel.subs && sel.subs.get(o.id);
      if (!subs) return o;
      const local = mul(inv(o.m), mul(W, o.m));
      const moved = new Map(o.edits.moved);
      subs.forEach((i) => moved.set(i, mul(local, moved.get(i) || ID)));
      return { ...o, edits: { ...o.edits, moved } };
    });
    return { ...doc, objects };
  }

  transform(W, tag) {
    if (this.hasSelection) this.commit(this.transformed(W), this.sel, tag);
  }

  /** Copies of the selection as new objects (sub paths become their own object). */
  copies(W = ID) {
    if (this.sel.subs) {
      return [...this.sel.subs].map(([id, subs]) => {
        const o = this.object(id);
        return { ...o, id: newId(), geo: extractSubs(o, subs), edits: NO_EDITS, m: mul(W, o.m) };
      });
    }
    return this.doc.objects
      .filter((o) => this.sel.ids.has(o.id))
      .map((o) => ({ ...o, id: newId(), m: mul(W, o.m) }));
  }

  insert(objects) {
    if (!objects.length) return;
    this.commit(
      { ...this.doc, objects: [...this.doc.objects, ...objects] },
      selectObjects(objects.map((o) => o.id))
    );
  }

  remove() {
    if (!this.hasSelection) return;
    const { sel } = this;
    const objects = [];
    for (const o of this.doc.objects) {
      if (sel.ids.has(o.id)) continue;
      const subs = sel.subs && sel.subs.get(o.id);
      if (!subs) {
        objects.push(o);
        continue;
      }
      const hidden = new Set(o.edits.hidden);
      subs.forEach((i) => hidden.add(i));
      if (hidden.size < o.geo.count) objects.push({ ...o, edits: { ...o.edits, hidden } });
    }
    this.commit({ ...this.doc, objects }, NONE);
  }

  selectAll() {
    if (this.sel.subs) {
      this.select(selectSubs([...this.sel.subs.keys()].map((id) => [id, this.visibleSubs(this.object(id))])));
    } else {
      this.select(selectObjects(this.doc.objects.map((o) => o.id)));
    }
  }

  visibleSubs(o) {
    const set = new Set();
    for (let i = 0; i < o.geo.count; i++) if (!o.edits.hidden.has(i)) set.add(i);
    return set;
  }

  selectChildren() {
    if (!this.sel.ids.size) return;
    this.select(selectSubs([...this.sel.ids].map((id) => [id, this.visibleSubs(this.object(id))])));
  }

  selectParent() {
    this.select(this.sel.subs ? selectObjects(this.sel.subs.keys()) : NONE);
  }

  /** where: 'front' | 'back' | 'forward' | 'backward' */
  reorder(where) {
    if (!this.sel.ids.size) return;
    const list = [...this.doc.objects];
    const on = (o) => this.sel.ids.has(o.id);
    let next = list;
    if (where === 'front') next = [...list.filter((o) => !on(o)), ...list.filter(on)];
    else if (where === 'back') next = [...list.filter(on), ...list.filter((o) => !on(o))];
    else if (where === 'forward') {
      for (let i = list.length - 2; i >= 0; i--) {
        if (on(list[i]) && !on(list[i + 1])) [list[i], list[i + 1]] = [list[i + 1], list[i]];
      }
    } else {
      for (let i = 1; i < list.length; i++) {
        if (on(list[i]) && !on(list[i - 1])) [list[i], list[i - 1]] = [list[i - 1], list[i]];
      }
    }
    this.commit({ ...this.doc, objects: next });
  }

  /** side: left | centerX | right | top | centerY | bottom. One item aligns to the page. */
  align(side) {
    if (!this.hasSelection) return;
    const { page } = this.doc;
    const many = this.sel.ids.size > 1;
    const b = this.selectionBox();
    const target = many ? transformBox(b.m, b.box) : [0, 0, page.w, page.h];
    const shift = (r) => {
      if (side === 'left') return [target[0] - r[0], 0];
      if (side === 'right') return [target[2] - r[2], 0];
      if (side === 'centerX') return [(target[0] + target[2] - r[0] - r[2]) / 2, 0];
      if (side === 'top') return [0, target[1] - r[1]];
      if (side === 'bottom') return [0, target[3] - r[3]];
      return [0, (target[1] + target[3] - r[1] - r[3]) / 2];
    };
    if (!many) {
      this.transform(translate(...shift(transformBox(b.m, b.box))));
      return;
    }
    const objects = this.doc.objects.map((o) =>
      this.sel.ids.has(o.id) ? { ...o, m: mul(translate(...shift(this.worldBox(o))), o.m) } : o
    );
    this.commit({ ...this.doc, objects });
  }

  fitToPage() {
    const b = this.selectionBox();
    if (!b) return;
    const { w, h } = this.doc.page;
    const r = transformBox(b.m, b.box);
    const margin = Math.min(w, h) * 0.05;
    const s = Math.min((w - 2 * margin) / (r[2] - r[0] || 1e-6), (h - 2 * margin) / (r[3] - r[1] || 1e-6));
    const cx = (r[0] + r[2]) / 2;
    const cy = (r[1] + r[3]) / 2;
    this.transform(mul(translate(w / 2 - cx, h / 2 - cy), scaleAt(s, s, cx, cy)));
  }

  /** Inspector input. `lock` keeps proportions for w and h. */
  setMetric(key, value, lock) {
    const b = this.selectionBox();
    const now = this.metrics();
    if (!b || !Number.isFinite(value)) return;
    if (key === 'x') this.transform(translate(value - now.x, 0));
    else if (key === 'y') this.transform(translate(0, value - now.y));
    else if (key === 'r') {
      const c = apply(b.m, (b.box[0] + b.box[2]) / 2, (b.box[1] + b.box[3]) / 2);
      this.transform(rotateAt(((value - now.r) * Math.PI) / 180, c[0], c[1]));
    } else if (value > 0 && now[key] > 0) {
      const s = value / now[key];
      const local = scaleAt(lock || key === 'w' ? s : 1, lock || key === 'h' ? s : 1, b.box[0], b.box[1]);
      this.transform(mul(b.m, mul(local, inv(b.m))));
    }
  }

  setPage(page) {
    this.commit({ ...this.doc, page: { ...this.doc.page, ...page } }, this.sel, 'page');
  }

  setPen(pen) {
    if (pen > 0) this.commit({ ...this.doc, pen }, this.sel, 'pen');
  }

  // -------------------------------------------------------------- import

  /** items: File objects or { name, text }. `at`: world point to drop them on. */
  async importFiles(items, at) {
    this.busy = 'Importing…';
    this.emit();
    const wasEmpty = !this.doc.objects.length;
    const made = [];
    const notes = new Set();
    const { page } = this.doc;
    const c = !at || wasEmpty ? [page.w / 2, page.h / 2] : at;
    let x = null;
    for (const item of items) {
      try {
        const text = item.text instanceof Function ? await item.text() : item.text;
        // Let the "Importing" message paint before parsing blocks the page.
        await new Promise((r) => setTimeout(r, 30));
        const { geo, size, notes: n } = importSvg(text);
        n.forEach((s) => notes.add(s));
        if (x === null) x = c[0] - size[0] / 2;
        made.push({
          id: newId(),
          name: (item.name || 'Pasted').replace(/\.svg$/i, ''),
          geo,
          m: translate(x, c[1] - size[1] / 2),
          edits: NO_EDITS,
        });
        x += size[0] + 10;
      } catch (e) {
        this.toast(`${item.name || 'Paste'}: ${e.message}`, 'error');
      }
    }
    this.busy = null;
    if (made.length) {
      this.insert(made);
      if (wasEmpty || !this.selectionVisible()) this.zoomToFit();
      if (notes.size) {
        const s = [...notes].join('; ');
        // Missing artwork stays on screen longer than a plain notice.
        this.toast(s[0].toUpperCase() + s.slice(1), /skipped|ignored|solid/.test(s) ? 'error' : 'info');
      }
    }
    this.emit();
  }

  selectionVisible() {
    const b = this.selectionBox();
    if (!b) return true;
    const r = transformBox(mul(this.viewMatrix(), b.m), b.box);
    return r[0] >= 0 && r[1] >= 0 && r[2] <= this.renderer.width && r[3] <= this.renderer.height;
  }

  // -------------------------------------------------------------- view

  viewMatrix() {
    const { s, x, y } = this.view;
    return [s, 0, 0, s, x, y];
  }

  toWorld(x, y) {
    return [(x - this.view.x) / this.view.s, (y - this.view.y) / this.view.s];
  }

  setView(view) {
    const zoomed = view.s !== this.view.s;
    this.view = view;
    this.pendingFit = false;
    this.draw();
    this.saveSoon();
    if (zoomed) this.emit();
  }

  zoomAt(factor, x = this.renderer.width / 2, y = this.renderer.height / 2) {
    const s = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.view.s * factor));
    const k = s / this.view.s;
    this.setView({ s, x: x - (x - this.view.x) * k, y: y - (y - this.view.y) * k });
  }

  zoomToBox(b) {
    if (isEmptyBox(b)) return;
    const { width, height } = this.renderer;
    const pad = 56;
    const s = Math.min(
      MAX_ZOOM,
      Math.max(20, width - 2 * pad) / (b[2] - b[0] || 1e-6),
      Math.max(20, height - 2 * pad) / (b[3] - b[1] || 1e-6)
    );
    this.setView({ s, x: width / 2 - (s * (b[0] + b[2])) / 2, y: height / 2 - (s * (b[1] + b[3])) / 2 });
  }

  zoomToPage() {
    const { w, h } = this.doc.page;
    if (!this.renderer.width) return;
    this.zoomToBox([0, 0, w, h]);
    this.pendingFit = !this.doc.objects.length;
  }

  zoomToFit() {
    const { w, h } = this.doc.page;
    this.zoomToBox(this.doc.objects.reduce((b, o) => unionBox(b, this.worldBox(o)), [0, 0, w, h]));
  }

  zoomToSelection() {
    const b = this.selectionBox();
    if (b) this.zoomToBox(transformBox(b.m, b.box));
  }

  // -------------------------------------------------------------- hit tests

  /** Nearest sub path under a screen point: { id, sub } or null. */
  subAt(x, y, onlyIds) {
    const [wx, wy] = this.toWorld(x, y);
    let tol = 7 / this.view.s;
    let found = null;
    for (const o of this.doc.objects) {
      if (onlyIds && !onlyIds.has(o.id)) continue;
      if (!boxTouchesRect(o.m, objectBounds(o), [wx - tol, wy - tol, wx + tol, wy + tol])) continue;
      const hit = hitSub(o, wx, wy, tol);
      if (hit) {
        found = { id: o.id, sub: hit.sub };
        tol = Math.max(hit.dist, 1e-9);
      }
    }
    return found;
  }

  /** The object under a point: one with ink there wins, otherwise the top box. */
  objectAt(x, y) {
    const [wx, wy] = this.toWorld(x, y);
    const p = [wx, wy, wx, wy];
    const boxed = this.doc.objects.filter((o) => boxTouchesRect(o.m, objectBounds(o), p));
    if (boxed.length === 1) return boxed[0].id;
    const ink = this.subAt(x, y);
    if (ink) return ink.id;
    return boxed.length ? boxed[boxed.length - 1].id : null;
  }

  /** What part of the selection box is under a point. */
  handleAt(x, y) {
    const b = this.selectionBox();
    if (!b) return null;
    const m = mul(this.viewMatrix(), b.m);
    const [x0, y0, x1, y1] = b.box;
    const p = boxCorners(m, b.box);
    const [lx, ly] = apply(inv(m), x, y);
    const inside = lx >= x0 && lx <= x1 && ly >= y0 && ly <= y1;
    // Small on screen: leave the inside free for moving.
    const w = (x1 - x0) * scaleX(m);
    const h = (y1 - y0) * scaleY(m);
    const tiny = inside && Math.min(w, h) < 3 * HANDLE;
    if (!tiny) {
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (let i = 0; i < 4; i++) {
        if (Math.hypot(p[i][0] - x, p[i][1] - y) < HANDLE) return { type: 'resize', h: corners[i] };
      }
      const dx = Math.max(x0 - lx, 0, lx - x1) * scaleX(m);
      const dy = Math.max(y0 - ly, 0, ly - y1) * scaleY(m);
      if (dy === 0) {
        if (Math.abs(lx - x0) * scaleX(m) < HANDLE / 2) return { type: 'resize', h: [-1, 0] };
        if (Math.abs(lx - x1) * scaleX(m) < HANDLE / 2) return { type: 'resize', h: [1, 0] };
      }
      if (dx === 0) {
        if (Math.abs(ly - y0) * scaleY(m) < HANDLE / 2) return { type: 'resize', h: [0, -1] };
        if (Math.abs(ly - y1) * scaleY(m) < HANDLE / 2) return { type: 'resize', h: [0, 1] };
      }
    }
    if (!inside) {
      for (let i = 0; i < 4; i++) {
        if (Math.hypot(p[i][0] - x, p[i][1] - y) < ROTATE) return { type: 'rotate', corner: i };
      }
    }
    return inside ? { type: 'inside' } : null;
  }

  // -------------------------------------------------------------- pointer

  readKeys(e) {
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const { keys } = this;
    const changed = keys.mod !== mod || keys.alt !== e.altKey || keys.shift !== e.shiftKey;
    keys.mod = mod;
    keys.alt = e.altKey;
    keys.shift = e.shiftKey;
    return changed;
  }

  local(e) {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  onPointerDown = (e) => {
    if (this.gesture) return;
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    this.readKeys(e);
    const [x, y] = this.local(e);
    this.pointer = [x, y];
    this.canvas.setPointerCapture(e.pointerId);
    const g = { x, y, start: this.toWorld(x, y), moved: false, sel: this.sel };
    if (e.button === 1 || (e.button === 0 && this.keys.space)) {
      this.gesture = { ...g, type: 'pan', view: this.view };
      this.draw();
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();
    const { mod, shift } = this.keys;

    if (mod) {
      this.gesture = { ...g, type: 'marquee', deep: true, hit: this.subAt(x, y) };
      return;
    }
    const handle = this.handleAt(x, y);
    if (handle && handle.type !== 'inside') {
      this.gesture = { ...g, ...handle };
      return;
    }
    const target = this.targetAt(x, y);
    if (handle || (target && this.isSelected(target))) {
      // Pressing inside the selection drags it; a click without moving picks
      // whatever is underneath.
      this.gesture = { ...g, type: 'move', click: target, toggle: shift };
    } else if (target) {
      if (shift) {
        this.toggle(target);
        this.gesture = { ...g, type: 'move' };
      } else {
        this.select(this.selectionOf(target));
        this.gesture = { ...g, type: 'move' };
      }
    } else {
      this.gesture = { ...g, type: 'marquee', deep: false };
    }
  };

  /**
   * What a plain click selects. Once inside an object (sub paths selected),
   * clicking another sub path of it stays on that level.
   */
  targetAt(x, y) {
    if (this.sel.subs) {
      const hit = this.subAt(x, y, new Set(this.sel.subs.keys()));
      if (hit) return hit;
    }
    const id = this.objectAt(x, y);
    return id ? { id } : null;
  }

  isSelected({ id, sub }) {
    if (sub === undefined) return this.sel.ids.has(id);
    return !!(this.sel.subs && this.sel.subs.has(id) && this.sel.subs.get(id).has(sub));
  }

  selectionOf({ id, sub }) {
    return sub === undefined ? selectObjects([id]) : selectSubs([[id, new Set([sub])]]);
  }

  toggle({ id, sub }) {
    if (sub === undefined) {
      const ids = new Set(this.sel.ids);
      if (!ids.delete(id)) ids.add(id);
      this.select(selectObjects(ids));
      return;
    }
    const map = new Map(this.sel.subs || []);
    const set = new Set(map.get(id));
    if (!set.delete(sub)) set.add(sub);
    map.set(id, set);
    this.select(selectSubs(map));
  }

  onPointerMove = (e) => {
    this.readKeys(e);
    this.pointer = this.local(e);
    const g = this.gesture;
    if (g && !g.moved) {
      if (Math.hypot(this.pointer[0] - g.x, this.pointer[1] - g.y) < 3) return;
      g.moved = true;
      if (g.type === 'move' && !this.hasSelection) g.type = 'none';
      if (g.type === 'move' || g.type === 'resize' || g.type === 'rotate') {
        g.W = ID;
        g.keep = g.type === 'move' && this.keys.alt;
        this.lift(g.keep);
      }
    }
    this.pointerDirty = true;
    this.draw();
  };

  /** Once per frame: apply the latest pointer position. */
  processPointer() {
    this.pointerDirty = false;
    const g = this.gesture;
    if (!this.pointer) {
      this.hover = null;
      return;
    }
    const [x, y] = this.pointer;
    if (!g) {
      this.updateHover(x, y);
      return;
    }
    if (!g.moved) return;
    const p = this.toWorld(x, y);
    if (g.type === 'pan') {
      this.setView({ ...g.view, x: g.view.x + x - g.x, y: g.view.y + y - g.y });
    } else if (g.type === 'move') this.dragMove(g, p);
    else if (g.type === 'resize') this.dragResize(g, p);
    else if (g.type === 'rotate') this.dragRotate(g, p);
    else if (g.type === 'marquee') this.dragMarquee(g, p);
    if (g.W) {
      this.renderer.layers.lift.D = g.W;
      this.emit();
    }
  }

  dragMove(g, p) {
    if (g.keep !== this.keys.alt) {
      g.keep = this.keys.alt;
      this.lift(g.keep);
    }
    let dx = p[0] - g.start[0];
    let dy = p[1] - g.start[1];
    let lockX = false;
    let lockY = false;
    if (this.keys.shift) {
      if (Math.abs(dx) > Math.abs(dy)) {
        dy = 0;
        lockY = true;
      } else {
        dx = 0;
        lockX = true;
      }
    }
    g.guides = [];
    if (!this.keys.mod) {
      const b = this.selectionBox();
      const r = transformBox(b.m, b.box);
      if (!g.snaps) g.snaps = this.snapLines();
      if (!lockX) dx += this.snap(g, 0, r[0] + dx, r[2] + dx);
      if (!lockY) dy += this.snap(g, 1, r[1] + dy, r[3] + dy);
    }
    g.W = translate(dx, dy);
  }

  snapLines() {
    const { page, objects } = this.doc;
    const lines = [[0, page.w / 2, page.w], [0, page.h / 2, page.h]];
    for (const o of objects) {
      if (this.sel.ids.has(o.id) || (this.sel.subs && this.sel.subs.has(o.id))) continue;
      const b = this.worldBox(o);
      lines[0].push(b[0], (b[0] + b[2]) / 2, b[2]);
      lines[1].push(b[1], (b[1] + b[3]) / 2, b[3]);
    }
    return lines;
  }

  snap(g, axis, lo, hi) {
    let best = 5 / this.view.s;
    let shift = 0;
    let line = null;
    for (const at of g.snaps[axis]) {
      for (const v of [lo, (lo + hi) / 2, hi]) {
        if (Math.abs(at - v) < best) {
          best = Math.abs(at - v);
          shift = at - v;
          line = at;
        }
      }
    }
    if (line !== null) g.guides.push([axis, line]);
    return shift;
  }

  dragResize(g, p) {
    const { m, box } = this.selectionBox();
    const back = inv(m);
    const w = box[2] - box[0];
    const h = box[3] - box[1];
    const mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    const handle = [mid[0] + (g.h[0] * w) / 2, mid[1] + (g.h[1] * h) / 2];
    const fixed = this.keys.alt ? mid : [mid[0] - (g.h[0] * w) / 2, mid[1] - (g.h[1] * h) / 2];
    const a = apply(back, g.start[0], g.start[1]);
    const b = apply(back, p[0], p[1]);
    const to = [handle[0] + b[0] - a[0], handle[1] + b[1] - a[1]];
    const min = 0.002;
    const ratio = (i) => {
      const span = handle[i] - fixed[i];
      return g.h[i] && Math.abs(span) > 1e-9 ? Math.max(min, (to[i] - fixed[i]) / span) : 1;
    };
    let sx = ratio(0);
    let sy = ratio(1);
    if (g.h[0] && g.h[1] && !this.keys.shift) {
      // Keep proportions: project the pointer on the box diagonal, in world units.
      const kx = scaleX(m) ** 2;
      const ky = scaleY(m) ** 2;
      const vx = handle[0] - fixed[0];
      const vy = handle[1] - fixed[1];
      const s = ((to[0] - fixed[0]) * vx * kx + (to[1] - fixed[1]) * vy * ky) / (vx * vx * kx + vy * vy * ky || 1);
      sx = Math.max(min, s);
      sy = sx;
    } else if (this.keys.shift && !(g.h[0] && g.h[1])) {
      sx = g.h[0] ? sx : sy;
      sy = sx;
    }
    g.W = mul(m, mul(scaleAt(sx, sy, fixed[0], fixed[1]), back));
  }

  dragRotate(g, p) {
    const { m, box } = this.selectionBox();
    const c = apply(m, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2);
    let a = Math.atan2(p[1] - c[1], p[0] - c[0]) - Math.atan2(g.start[1] - c[1], g.start[0] - c[0]);
    if (this.keys.shift) {
      const step = Math.PI / 12;
      const base = angleOf(m);
      a = Math.round((base + a) / step) * step - base;
    }
    g.W = rotateAt(a, c[0], c[1]);
  }

  dragMarquee(g, p) {
    const rect = [
      Math.min(p[0], g.start[0]), Math.min(p[1], g.start[1]),
      Math.max(p[0], g.start[0]), Math.max(p[1], g.start[1]),
    ];
    g.rect = rect;
    if (g.deep) {
      const map = new Map(this.keys.shift && g.sel.subs ? g.sel.subs : []);
      for (const o of this.doc.objects) {
        if (!boxTouchesRect(o.m, objectBounds(o), rect)) continue;
        const set = subsInRect(o, rect);
        const old = map.get(o.id);
        if (old) old.forEach((i) => set.add(i));
        map.set(o.id, set);
      }
      const count = (s) => (s ? [...s.values()].map((v) => v.size).join() : '');
      const next = selectSubs(map);
      if (count(next.subs) !== count(this.sel.subs) || !next.subs) this.select(next);
    } else {
      const ids = new Set(this.keys.shift ? g.sel.ids : []);
      for (const o of this.doc.objects) if (boxTouchesRect(o.m, objectBounds(o), rect)) ids.add(o.id);
      this.select(selectObjects(ids));
    }
  }

  onPointerUp = (e) => {
    const g = this.gesture;
    if (!g) return;
    this.readKeys(e);
    this.pointer = this.local(e);
    if (g.moved) this.processPointer();
    this.gesture = null;
    if (g.W) {
      this.finishTransform(g);
    } else if (!g.moved) {
      if (g.type === 'marquee' && g.deep) {
        if (g.hit && this.keys.shift) this.toggle(g.hit);
        else if (g.hit) this.select(this.selectionOf(g.hit));
        else if (!this.keys.shift) this.select(NONE);
      } else if (g.type === 'marquee') {
        if (!this.keys.shift) this.select(NONE);
      } else if (g.type === 'move' && 'click' in g) {
        if (g.toggle && g.click) this.toggle(g.click);
        else if (!g.toggle) this.select(g.click ? this.selectionOf(g.click) : NONE);
      }
    }
    this.pointerDirty = true;
    this.draw();
  };

  finishTransform(g) {
    this.renderer.settle(this.view, !!this.sel.subs && !g.keep);
    if (g.keep) this.insert(this.copies(g.W));
    else this.transform(g.W);
  }

  onCancel = () => {
    const g = this.gesture;
    this.gesture = null;
    if (g && g.W) {
      this.renderer.setLayer('lift', []);
      this.sync();
    }
    if (g && g.type === 'marquee' && g.moved) this.select(g.sel);
    this.draw();
    this.emit();
  };

  /** Double-click goes one level in: the whole <path>, with all its sub paths. */
  onDoubleClick = (e) => {
    if (this.keys.mod || this.keys.shift) return;
    const [x, y] = this.local(e);
    const hit = this.subAt(x, y);
    if (!hit) return;
    const o = this.object(hit.id);
    const elem = o.geo.subElem[hit.sub];
    const set = new Set();
    for (let i = 0; i < o.geo.count; i++) {
      if (o.geo.subElem[i] === elem && !o.edits.hidden.has(i)) set.add(i);
    }
    this.select(selectSubs([[hit.id, set]]));
  };

  onWheel = (e) => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const [x, y] = this.local(e);
    if (e.ctrlKey || e.metaKey) {
      // Pinch gestures arrive as small deltas, mouse wheels as steps of ~100.
      const d = Math.max(-60, Math.min(60, e.deltaY * unit));
      this.zoomAt(Math.exp(-d * 0.01), x, y);
    } else {
      let dx = e.deltaX * unit;
      let dy = e.deltaY * unit;
      if (e.shiftKey && !dx) [dx, dy] = [dy, 0];
      this.setView({ ...this.view, x: this.view.x - dx, y: this.view.y - dy });
    }
    this.pointerDirty = true;
  };

  // Safari reports trackpad pinches as gesture events.
  onPinch = (e) => {
    e.preventDefault();
    if (e.type === 'gesturestart') this.pinch = 1;
    this.zoomAt(e.scale / this.pinch, ...this.local(e));
    this.pinch = e.scale;
  };

  updateHover(x, y) {
    this.hover = null;
    let cursor = 'default';
    if (this.keys.space) cursor = 'grab';
    else if (this.keys.mod) {
      this.hover = this.subAt(x, y);
    } else {
      const handle = this.handleAt(x, y);
      if (handle && handle.type !== 'inside') cursor = this.cursorFor(handle);
      else {
        const target = this.targetAt(x, y);
        if (target && !this.isSelected(target)) this.hover = target;
        if (this.keys.alt && (handle || target)) cursor = 'copy';
      }
    }
    this.canvas.style.cursor = cursor;
  }

  cursorFor(handle) {
    const { m, box } = this.liveBox();
    if (handle.type === 'rotate') {
      const c = apply(m, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2);
      const p = boxCorners(m, box)[handle.corner];
      return rotateCursor(Math.round((Math.atan2(p[1] - c[1], p[0] - c[0]) * 180) / Math.PI));
    }
    const a = Math.atan2(
      handle.h[0] * m[1] + handle.h[1] * (m[3] / (scaleY(m) || 1)) * scaleX(m),
      handle.h[0] * m[0] + handle.h[1] * (m[2] / (scaleY(m) || 1)) * scaleX(m)
    );
    const k = ((Math.round((a * 4) / Math.PI) % 4) + 4) % 4;
    return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][k];
  }

  // -------------------------------------------------------------- keyboard

  onBlur = () => {
    this.keys = { space: false, mod: false, alt: false, shift: false };
    this.pointerDirty = true;
    this.draw();
  };

  onKeyUp = (e) => {
    if (e.code === 'Space') this.keys.space = false;
    this.readKeys(e);
    this.pointerDirty = true;
    this.draw();
  };

  onKeyDown = (e) => {
    if (this.readKeys(e)) {
      this.pointerDirty = true;
      this.draw();
    }
    const field = e.target instanceof Element && e.target.closest('input, textarea, select');
    if (field) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!this.keys.space) {
        this.keys.space = true;
        this.pointerDirty = true;
        this.draw();
      }
      return;
    }
    if (this.gesture) {
      if (e.key === 'Escape') this.onCancel();
      if (this.keys.mod) e.preventDefault();
      return;
    }
    if (this.shortcut(e)) e.preventDefault();
  };

  shortcut(e) {
    const { mod, alt, shift } = this.keys;
    const { code, key } = e;
    if (mod && !alt) {
      const run = {
        KeyZ: () => (shift ? this.redo() : this.undo()),
        KeyY: () => this.redo(),
        KeyA: () => this.selectAll(),
        KeyD: () => this.insert(this.copies(translate(5, 5))),
        KeyO: () => this.onOpen && this.onOpen(),
        KeyE: () => this.onExport && this.onExport(),
        Digit0: () => this.zoomAt(SCREEN_SCALE / this.view.s),
        Digit1: () => this.zoomToFit(),
        Digit2: () => this.zoomToSelection(),
        BracketRight: () => this.reorder('forward'),
        BracketLeft: () => this.reorder('backward'),
      }[code];
      if (run) run();
      else if (key === '=' || key === '+' || code === 'NumpadAdd') this.zoomAt(2);
      else if (key === '-' || code === 'NumpadSubtract') this.zoomAt(0.5);
      else return false;
      return true;
    }
    if (mod) return false;
    if (alt) {
      const side = {
        KeyA: 'left', KeyH: 'centerX', KeyD: 'right', KeyW: 'top', KeyV: 'centerY', KeyS: 'bottom',
      }[code];
      if (side) this.align(side);
      return !!side;
    }
    const step = shift ? 10 : 1;
    const nudge = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[code];
    if (nudge) {
      this.transform(translate(...nudge), 'nudge');
      return true;
    }
    if (shift && code === 'Digit1') this.zoomToFit();
    else if (shift && code === 'Digit2') this.zoomToSelection();
    else if (shift && code === 'Digit0') this.zoomAt(SCREEN_SCALE / this.view.s);
    else if (code === 'Backspace' || code === 'Delete') this.remove();
    else if (code === 'Escape') this.selectParent();
    else if (code === 'Enter') {
      if (e.target instanceof Element && e.target.closest('button, a')) return false;
      if (shift) this.selectParent();
      else this.selectChildren();
    } else if (code === 'BracketRight') this.reorder('front');
    else if (code === 'BracketLeft') this.reorder('back');
    else return false;
    return true;
  }

  // -------------------------------------------------------------- clipboard

  inField() {
    const el = document.activeElement;
    return !!(el && el.closest('input, textarea, select'));
  }

  onCopy(e, cut) {
    if (this.inField() || !this.hasSelection) return;
    e.preventDefault();
    this.clipboard = { mark: CLIP_MARK + newId(), objects: this.copies(), pasted: cut ? -1 : 0 };
    e.clipboardData.setData('text/plain', this.clipboard.mark);
    if (cut) this.remove();
  }

  onPaste = (e) => {
    if (this.inField()) return;
    const data = e.clipboardData;
    const files = [...data.files].filter(isSvgFile);
    const text = data.getData('text/plain');
    if (files.length) {
      e.preventDefault();
      this.importFiles(files);
    } else if (this.clipboard && text === this.clipboard.mark) {
      e.preventDefault();
      const d = ++this.clipboard.pasted * 5;
      this.insert(this.clipboard.objects.map((o) => ({ ...o, id: newId(), m: mul(translate(d, d), o.m) })));
    } else if (/<svg[\s>]/i.test(text)) {
      e.preventDefault();
      this.importFiles([{ name: 'Pasted', text }]);
    }
  };

  // -------------------------------------------------------------- drawing

  draw() {
    if (!this.raf && this.canvas) this.raf = requestAnimationFrame(this.frame);
  }

  frame = (now) => {
    this.raf = 0;
    if (this.pointerDirty) this.processPointer();
    const more = this.renderer.update(this.view, now);
    this.renderer.composite(this.view, this.drawPage, this.drawOverlay);
    if (more || this.pointerDirty) this.draw();
  };

  drawPage = (ctx, V, dpr) => {
    const { w, h } = this.doc.page;
    ctx.fillStyle = '#d9d9d9';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const x = V[4];
    const y = V[5];
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, w * V[0], h * V[0]);
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = dpr;
    ctx.strokeRect(x - dpr / 2, y - dpr / 2, w * V[0] + dpr, h * V[0] + dpr);
  };

  strokeBox(ctx, m, box) {
    const p = boxCorners(m, box);
    ctx.beginPath();
    p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.stroke();
    return p;
  }

  drawOverlay = (ctx) => {
    const V = this.viewMatrix();
    const g = this.gesture;
    const { width, height } = this.renderer;
    ctx.strokeStyle = HIGHLIGHT;
    ctx.lineJoin = 'round';

    const { hover } = this;
    if (hover && !g) {
      const o = this.object(hover.id);
      if (o && hover.sub === undefined) {
        ctx.lineWidth = 1.5;
        this.strokeBox(ctx, mul(V, o.m), objectBounds(o));
      } else if (o) {
        this.strokeSub(ctx, V, o, hover.sub);
      }
    }

    const live = this.liveBox();
    if (live && !(g && g.type === 'marquee' && g.moved && g.deep)) {
      ctx.lineWidth = 1;
      const W = (g && g.W) || ID;
      if (this.sel.ids.size > 1 && this.sel.ids.size < 200) {
        ctx.globalAlpha = 0.6;
        for (const o of this.doc.objects) {
          if (this.sel.ids.has(o.id)) this.strokeBox(ctx, mul(V, mul(W, o.m)), objectBounds(o));
        }
        ctx.globalAlpha = 1;
      }
      const p = this.strokeBox(ctx, mul(V, live.m), live.box);
      ctx.fillStyle = '#ffffff';
      ctx.lineWidth = 1.25;
      const a = angleOf(live.m);
      for (const [x, y] of p) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        ctx.fillRect(-3.5, -3.5, 7, 7);
        ctx.strokeRect(-3.5, -3.5, 7, 7);
        ctx.restore();
      }
      const { w, h, r } = this.metrics();
      const f = (v) => String(Math.round(v * 10) / 10);
      this.label(
        ctx,
        g && g.type === 'rotate' && g.W ? `${f(r)}°` : `${f(w)} × ${f(h)} mm`,
        (Math.min(...p.map((q) => q[0])) + Math.max(...p.map((q) => q[0]))) / 2,
        Math.max(...p.map((q) => q[1])) + 18
      );
    }

    if (g && g.guides && g.guides.length) {
      ctx.strokeStyle = GUIDE;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const [axis, at] of g.guides) {
        if (axis === 0) {
          const x = Math.round(V[0] * at + V[4]) + 0.5;
          ctx.moveTo(x, 0);
          ctx.lineTo(x, height);
        } else {
          const y = Math.round(V[3] * at + V[5]) + 0.5;
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
        }
      }
      ctx.stroke();
    }

    if (g && g.type === 'marquee' && g.rect) {
      const r = transformBox(V, g.rect);
      ctx.fillStyle = 'rgba(0,153,255,0.1)';
      ctx.strokeStyle = HIGHLIGHT;
      ctx.lineWidth = 1;
      ctx.fillRect(r[0], r[1], r[2] - r[0], r[3] - r[1]);
      ctx.strokeRect(r[0], r[1], r[2] - r[0], r[3] - r[1]);
    }
  };

  strokeSub(ctx, V, o, sub) {
    let c = this.hoverPath;
    if (!c || c.o !== o || c.sub !== sub) {
      c = { o, sub, chunks: subsetChunks(o, [sub]) };
      this.hoverPath = c;
    }
    const m = mul(V, o.m);
    const { subBlock } = getBlocks(o.geo);
    ctx.lineWidth = 2;
    if (subBlock[sub + 1] - subBlock[sub] > 2000) {
      const sm = o.edits.moved.get(sub);
      this.strokeBox(ctx, sm ? mul(m, sm) : m, subBoxOf(o.geo, sub));
      return;
    }
    const all = new Path2D();
    for (const chunk of c.chunks) all.addPath(chunkPath(chunk, 0.33 / meanScale(m)), new DOMMatrix(m));
    ctx.stroke(all);
  }

  label(ctx, text, x, y) {
    ctx.font = '500 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 12;
    ctx.fillStyle = HIGHLIGHT;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 9, w, 18, 5);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, x, y + 0.5);
  }
}

export const isSvgFile = (f) => f.type === 'image/svg+xml' || /\.svg$/i.test(f.name);

const rotateCursor = (deg) => {
  const arrow = 'M5 14 A8 8 0 0 0 5 -14 M9.5 -14 H4 M5 -19 L4 -14 L9 -11 M9.5 14 H4 M5 19 L4 14 L9 11';
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="-24 -24 48 48"><g transform="rotate(${deg}) translate(-6 0)" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="${arrow}" stroke="#fff" stroke-width="7"/><path d="${arrow}" stroke="#000" stroke-width="3"/></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 12 12, crosshair`;
};

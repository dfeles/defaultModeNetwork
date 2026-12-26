import { Params, PARAMS_BYTES } from './params';
import { INIT, BIN, SCAN, STEP, RECORD, SENSE, SENSE_FIELDS, SENSE_SAMPLE } from './simShaders';
import { TRAILS, BIRDS, TIES, BLUR, PRINT } from './drawShaders';
import { pageMatrix } from './camera';
import { Bodies, MAX_GROUPS, ROOM, SPINE, groupShares } from './bodies';

const AGENT_BYTES = 64;
const HDR = 'rgba16float';
const STEP_DT = 1 / 60;
const CELL = 5; // world units; two people looking at each other are ~1.5 apart
const TRAIL_LEN = 128;
const RECORD_EVERY = 3; // steps between remembered points, so a thread spans ~6 s
const MAX_TRAILS = 16384;
const MAX_TIES = 6000;
const FILL = 0.19; // share of the page covered by people

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class UnsupportedError extends Error {}

/** Owns the GPU: simulates the group, draws it, and reports its state of mind. */
export class Engine {
  static async create(canvas) {
    if (!navigator.gpu) throw new UnsupportedError('no-webgpu');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new UnsupportedError('no-adapter');
    const device = await adapter.requestDevice();
    return new Engine(canvas, device);
  }

  constructor(canvas, device) {
    this.canvas = canvas;
    this.device = device;
    this.context = canvas.getContext('webgpu');
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({ device, format: this.format, alphaMode: 'opaque' });

    this.params = new Params();
    this.uniform = device.createBuffer({ size: PARAMS_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });

    this.settings = null;
    this.theme = null;
    this.view = { zoom: 0 };
    this.pointer = null; // [x, y] in -1..1 while a hand is on the page
    this.synchrony = 0;
    this.yes = 0.5;
    this.followPos = null;
    this.follow = 0;
    this.time = 40;
    this.steps = 0;
    this.pendingEvent = null;
    this.reseed = 0;
    this.trailShare = 1; // lowered when the GPU can't keep up
    this.onSense = null;
    this.senseBusy = false;
    this.destroyed = false;
    this.buildPipelines();
  }

  buildPipelines() {
    const { device } = this;
    const compute = (code, entryPoint) =>
      device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint } });

    // The three binning passes share one layout so they can share a bind group.
    const binModule = device.createShaderModule({ code: BIN });
    const storage = (binding, type) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } });
    this.binLayout = device.createBindGroupLayout({
      entries: [
        storage(0, 'uniform'),
        storage(1, 'read-only-storage'),
        ...[2, 3, 4, 5, 6].map((b) => storage(b, 'storage')),
      ],
    });
    const binPipeline = (entryPoint) =>
      device.createComputePipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: [this.binLayout] }),
        compute: { module: binModule, entryPoint },
      });
    const scanModule = device.createShaderModule({ code: SCAN });
    this.scanLayout = device.createBindGroupLayout({ entries: [storage(0, 'storage'), storage(1, 'storage')] });
    const scanPipeline = (entryPoint) =>
      device.createComputePipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: [this.scanLayout] }),
        compute: { module: scanModule, entryPoint },
      });

    this.pipes = {
      init: compute(INIT, 'init'),
      count: binPipeline('count'),
      prepare: binPipeline('prepare'),
      scatter: binPipeline('scatter'),
      up: scanPipeline('up'),
      down: scanPipeline('down'),
      step: compute(STEP, 'step'),
      record: compute(RECORD, 'record'),
      sense: compute(SENSE, 'sense'),
    };

    const vertexRead = (binding, type) => ({ binding, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type } });
    this.sceneLayout = device.createBindGroupLayout({
      entries: [vertexRead(0, 'uniform'), ...[1, 2, 3].map((b) => vertexRead(b, 'read-only-storage'))],
    });
    const additive = { srcFactor: 'one', dstFactor: 'one', operation: 'add' };
    const scenePipeline = (code) => {
      const module = device.createShaderModule({ code });
      return device.createRenderPipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: [this.sceneLayout] }),
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: 'fs', targets: [{ format: HDR, blend: { color: additive, alpha: additive } }] },
        primitive: { topology: 'triangle-strip' },
      });
    };
    this.pipes.trails = scenePipeline(TRAILS);
    this.pipes.birds = scenePipeline(BIRDS);
    this.pipes.ties = scenePipeline(TIES);

    const screen = (code, entryPoint, format) => {
      const module = device.createShaderModule({ code });
      return device.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint, targets: [{ format }] },
      });
    };
    this.pipes.across = screen(BLUR, 'across', HDR);
    this.pipes.down2 = screen(BLUR, 'down', HDR);
    this.pipes.print = screen(PRINT, 'fs', this.format);
  }

  // ---- group size ---------------------------------------------------------

  setCount(count) {
    if (count === this.count) return;
    this.count = count;
    // The page grows with the group, so everyone keeps the same elbow room.
    this.side = Math.sqrt((count * ROOM) / FILL);
    this.grid = Math.max(16, Math.ceil((this.side * 1.9) / CELL));
    this.bodies = null;
    this.trailCap = Math.min(count, MAX_TRAILS);
    this.tieCount = Math.min(count, MAX_TIES);
    this.follow = Math.floor(Math.random() * Math.min(this.trailCap, this.tieCount));
    this.followPos = null;
    this.rebuildBuffers();
    this.fresh = true;
  }

  rebuildBuffers() {
    const { device, count } = this;
    Object.values(this.buffers || {}).flat().forEach((b) => b.destroy());
    const make = (size, extra = 0) => device.createBuffer({ size: Math.max(16, size), usage: GPUBufferUsage.STORAGE | extra });

    const cells = this.grid ** 2;
    const levels = [];
    let size = Math.ceil((cells + 1) / 256) * 256;
    for (;;) {
      levels.push(make(size * 4));
      const blocks = size / 256;
      if (blocks === 1) break;
      size = Math.ceil(blocks / 256) * 256;
    }
    levels.push(make(256 * 4)); // the last level's total goes nowhere

    const b = {
      agents: make(count * AGENT_BYTES, GPUBufferUsage.COPY_SRC),
      counts: make(cells * 4),
      levels,
      sortedPos: make(count * 16),
      sortedDir: make(count * 16),
      sortedId: make(count * 4),
      bodies: make(MAX_GROUPS * (1 + SPINE) * 16, GPUBufferUsage.COPY_DST),
      ties: make(this.tieCount * 16),
      trails: make(this.trailCap * TRAIL_LEN * 16, GPUBufferUsage.COPY_SRC),
      sums: make(SENSE_FIELDS * 4, GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST),
      senseRead: device.createBuffer({ size: SENSE_FIELDS * 4 + AGENT_BYTES, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }),
    };
    this.buffers = b;
    this.scanSizes = levels.slice(0, -1).map((l) => l.size / 4 / 256);

    const group = (layout, buffers) =>
      device.createBindGroup({ layout, entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })) });
    const auto = (pipe, ...buffers) => group(pipe.getBindGroupLayout(0), [this.uniform, ...buffers]);
    this.groups = {
      init: auto(this.pipes.init, b.agents, b.trails, b.bodies),
      bin: group(this.binLayout, [this.uniform, b.agents, b.counts, levels[0], b.sortedPos, b.sortedDir, b.sortedId]),
      scan: levels.slice(0, -1).map((level, i) => group(this.scanLayout, [level, levels[i + 1]])),
      step: auto(this.pipes.step, b.agents, levels[0], b.sortedPos, b.sortedDir, b.sortedId, b.ties, b.bodies),
      record: auto(this.pipes.record, b.agents, b.trails),
      sense: auto(this.pipes.sense, b.agents, b.sums),
      scene: group(this.sceneLayout, [this.uniform, b.agents, b.trails, b.ties]),
    };
  }

  // ---- canvas -------------------------------------------------------------

  resize(width, height) {
    const w = Math.max(2, Math.round(width));
    const h = Math.max(2, Math.round(height));
    if (this.canvas.width === w && this.canvas.height === h && this.hdr) return;
    this.canvas.width = w;
    this.canvas.height = h;
    [this.hdr, this.blurA, this.blurB].forEach((t) => t && t.destroy());
    const texture = (tw, th) =>
      this.device.createTexture({ size: [tw, th], format: HDR, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    this.hdr = texture(w, h);
    const qw = Math.max(1, w >> 2);
    const qh = Math.max(1, h >> 2);
    this.blurA = texture(qw, qh);
    this.blurB = texture(qw, qh);
    const bind = (pipe, resources) =>
      this.device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: resources.map((resource, binding) => ({ binding, resource })),
      });
    this.screenGroups = {
      across: bind(this.pipes.across, [this.hdr.createView(), this.sampler]),
      down: bind(this.pipes.down2, [this.blurA.createView(), this.sampler]),
      print: bind(this.pipes.print, [{ buffer: this.uniform }, this.hdr.createView(), this.blurB.createView(), this.sampler]),
    };
  }

  // ---- interaction --------------------------------------------------------

  get trailCount() {
    const s = this.settings;
    return clamp(Math.round(this.trailCap * (s ? s.threads : 1) * this.trailShare), 1, this.trailCap);
  }

  /** Someone new to follow, always one whose path is being remembered. */
  followSomeone() {
    this.follow = Math.floor(Math.random() * Math.min(this.trailCount, this.tieCount));
    this.followPos = null;
  }

  /** Something happens at a point on screen. x, y in -1..1 (y up), size 1..3. */
  strike(x, y, size) {
    const reach = lerp(this.half[1] * [0, 0.05, 0.1, 0.18][size] + 1.2, 2 * size, this.view.zoom);
    this.pendingEvent = { eventOrigin: [...this.toPage(x, y), 0, reach], eventDir: [0, 0, 0, 0.5 * size] };
  }

  /** The person followed when close up, or the middle of the page. */
  target() {
    const f = this.followPos || [0, 0, 0];
    return f.map((v) => v * this.view.zoom);
  }

  get aspect() {
    return this.canvas.width / this.canvas.height;
  }

  /** Half the page's size in world units; its shape follows the window. */
  get half() {
    const a = clamp(this.aspect, 0.4, 2.6);
    return [(this.side * Math.sqrt(a)) / 2, this.side / Math.sqrt(a) / 2];
  }

  /** World units from the middle of the screen to its top. */
  viewScale() {
    const far = Math.max(this.half[1], this.half[0] / this.aspect);
    return Math.exp(lerp(Math.log(far), Math.log(Math.min(far, 17)), this.view.zoom));
  }

  toPage(x, y) {
    const scale = this.viewScale();
    const t = this.target();
    return [x * scale * this.aspect + t[0], y * scale + t[1]];
  }

  /** How people are divided into groups right now. */
  shares() {
    const s = this.settings;
    if (s.byOpinion) return [1 - clamp(this.yes, 0.02, 0.98), clamp(this.yes, 0.02, 0.98)];
    // In a gathering, groups dissolve into one as their rhythms meet.
    const n = s.gather ? Math.max(1, Math.round(s.groups * (1 - this.synchrony * 1.1))) : s.groups;
    return groupShares(Math.max(1, n));
  }

  // ---- frame --------------------------------------------------------------

  writeParams(extra) {
    const s = this.settings;
    const t = this.theme;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const half = this.half;
    const scale = this.viewScale();
    const pxScale = h / 2 / scale;
    const unit = h / 900;

    // Ink is mixed for how much of the page the group covers, so it reads as bodies
    // with an inside at any group size.
    const covered = this.side ** 2 * FILL * pxScale ** 2;
    const birdSize = 0.95 * s.birdSize;
    const birdPx = Math.max(1.6, birdSize * pxScale * 1.5) * Math.max(1.1, birdSize * pxScale * 0.4);
    const birdAlpha = clamp((2.2 * covered) / (this.count * birdPx), 0.25, 1.6) * s.birds;
    const threadPx = 0.7 * unit * this.speed() * STEP_DT * RECORD_EVERY * TRAIL_LEN * s.memory * pxScale;
    const trailAlpha = clamp((0.9 * covered) / (this.trailCount * threadPx), 0.06, 0.55) * s.trails;

    this.params.set({
      viewProj: pageMatrix(scale, w / h),
      paperTop: [...t.paperTop, 1],
      paperBottom: [...t.paperBottom, 1],
      inkA: [...t.inkA, 1],
      inkMid: [...t.inkMid, 1],
      inkB: [...t.inkB, 1],
      inkSpark: [...t.inkSpark, 1],
      center: [0, 0, 0, 0],
      pointer: this.pointer ? [...this.toPage(...this.pointer), half[1] * lerp(0.2, 1, this.view.zoom) * (this.view.zoom > 0.5 ? 6 / half[1] : 1), 1] : [0, 0, 0, 0],
      eventOrigin: [0, 0, 0, 0],
      eventDir: [0, 0, 0, 0],
      viewport: [w, h],
      half,
      count: this.count,
      grid: this.grid,
      cell: CELL,
      sampleCap: this.count > 500000 ? 12 : 20,
      trailCount: this.trailCap,
      trailLen: TRAIL_LEN,
      trailHead: this.trailHead || 0,
      trailFill: this.trailFill || 0,
      tieCount: this.tieCount,
      follow: this.follow,
      reseed: 0,
      frame: this.steps,
      colorMode: s.colorMode,
      dashed: s.dashed ? 1 : 0,
      time: this.time,
      dt: STEP_DT,
      speed: this.speed(),
      seek: s.seek,
      align: s.align,
      spread: s.spread,
      wander: s.wander,
      groups: s.groups,
      byOpinion: s.byOpinion ? 1 : 0,
      influence: s.influence,
      tolerance: s.tolerance,
      committed: s.committed,
      contagion: s.contagion,
      sync: s.sync,
      pulse: s.pulse,
      zoom: this.view.zoom,
      trailAlpha,
      trailWidth: s.brush,
      birdAlpha,
      birdSize,
      tieAlpha: s.ties * lerp(0.35, 0.9, this.view.zoom),
      pxScale,
      memory: s.memory,
      glow: t.glow,
      grain: t.grain,
      ...extra,
    });
    this.device.queue.writeBuffer(this.uniform, 0, this.params.buffer);
  }

  speed() {
    return clamp(this.side / 24, 3, 42) * this.settings.pace;
  }

  simulate() {
    const { device, groups, pipes } = this;
    this.steps += 1;
    this.time += STEP_DT;
    this.moveBodies();
    const recording = this.steps % RECORD_EVERY === 0;
    if (recording) {
      this.trailHead = ((this.trailHead || 0) + 1) % TRAIL_LEN;
      this.trailFill = Math.min(TRAIL_LEN, (this.trailFill || 0) + 1);
    }
    this.writeParams({ ...(this.pendingEvent || {}), reseed: this.reseed });
    this.pendingEvent = null;
    this.reseed = 0;

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    const run = (pipe, group, n) => {
      pass.setPipeline(pipe);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(n);
    };
    const people = Math.ceil(this.count / 64);
    run(pipes.count, groups.bin, people);
    run(pipes.prepare, groups.bin, this.scanSizes[0] * 4);
    this.scanSizes.forEach((n, i) => run(pipes.up, groups.scan[i], n));
    for (let i = this.scanSizes.length - 2; i >= 0; i--) run(pipes.down, groups.scan[i], this.scanSizes[i]);
    run(pipes.scatter, groups.bin, people);
    run(pipes.step, groups.step, people);
    if (recording) run(pipes.record, groups.record, Math.ceil(this.trailCap / 64));
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  moveBodies() {
    const s = this.settings;
    this.bodies.half = this.half;
    this.bodies.shape(this.shares(), s.stretch);
    this.bodies.step(STEP_DT, this.speed() * 0.92, s.wander);
    this.device.queue.writeBuffer(this.buffers.bodies, 0, this.bodies.pack());
  }

  begin() {
    this.fresh = false;
    this.synchrony = 0;
    this.yes = 0.5;
    this.bodies = new Bodies(this.count, this.half);
    this.bodies.shape(this.shares(), this.settings.stretch);
    this.bodies.warmUp(this.speed() * 0.92, this.settings.wander);
    this.moveBodies();
    this.trailHead = 0;
    this.trailFill = 1;
    this.writeParams();
    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipes.init);
    pass.setBindGroup(0, this.groups.init);
    pass.dispatchWorkgroups(Math.ceil(this.count / 64));
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  /** Advance `steps` simulation steps and draw once. */
  frame(steps) {
    if (this.destroyed || !this.settings || !this.theme || !this.hdr) return;
    if (this.fresh) this.begin();
    for (let i = 0; i < steps; i++) this.simulate();
    this.draw();
    this.sense();
  }

  draw() {
    this.writeParams();
    const { pipes } = this;
    const encoder = this.device.createCommandEncoder();
    const pass = (view, fn) => {
      const p = encoder.beginRenderPass({
        colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }],
      });
      fn(p);
      p.end();
    };
    const s = this.settings;
    pass(this.hdr.createView(), (p) => {
      p.setBindGroup(0, this.groups.scene);
      if (s.trails > 0) {
        p.setPipeline(pipes.trails);
        p.draw((Math.ceil(TRAIL_LEN * s.memory) + 1) * 2, this.trailCount);
      }
      if (s.ties > 0 || this.view.zoom > 0.02) {
        p.setPipeline(pipes.ties);
        p.draw(4, this.tieCount * 3);
      }
      if (s.birds > 0) {
        p.setPipeline(pipes.birds);
        p.draw(4, this.count);
      }
    });
    const screen = (view, pipe, group) =>
      pass(view, (p) => {
        p.setPipeline(pipe);
        p.setBindGroup(0, group);
        p.draw(3);
      });
    screen(this.blurA.createView(), pipes.across, this.screenGroups.across);
    screen(this.blurB.createView(), pipes.down2, this.screenGroups.down);
    screen(this.context.getCurrentTexture().createView(), pipes.print, this.screenGroups.print);
    this.device.queue.submit([encoder.finish()]);
  }

  // ---- state of mind ------------------------------------------------------

  async sense() {
    if (this.senseBusy) return;
    this.senseBusy = true;
    const { device, buffers } = this;
    const follow = this.follow;
    const encoder = device.createCommandEncoder();
    encoder.clearBuffer(buffers.sums);
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipes.sense);
    pass.setBindGroup(0, this.groups.sense);
    pass.dispatchWorkgroups(Math.ceil(Math.min(this.count, SENSE_SAMPLE) / 64));
    pass.end();
    encoder.copyBufferToBuffer(buffers.sums, 0, buffers.senseRead, 0, SENSE_FIELDS * 4);
    encoder.copyBufferToBuffer(buffers.agents, follow * AGENT_BYTES, buffers.senseRead, SENSE_FIELDS * 4, AGENT_BYTES);
    device.queue.submit([encoder.finish()]);
    try {
      await buffers.senseRead.mapAsync(GPUMapMode.READ);
      const data = buffers.senseRead.getMappedRange();
      const i = new Int32Array(data, 0, SENSE_FIELDS);
      const f = new Float32Array(data, SENSE_FIELDS * 4, AGENT_BYTES / 4);
      const n = Math.max(1, i[0]);
      const mean = (k, scale) => i[k] / n / scale;
      const opinion = mean(4, 4096);
      const mind = {
        time: this.steps * STEP_DT,
        order: Math.hypot(mean(1, 4096), mean(2, 4096)),
        opinion,
        division: Math.sqrt(Math.max(0, mean(5, 4096) - opinion * opinion)),
        synchrony: Math.hypot(mean(6, 4096), mean(7, 4096)),
        arousal: mean(8, 4096),
        accord: mean(9, 4096),
        yes: mean(10, 4096),
        person: {
          id: follow,
          pos: [f[0], f[1], f[2]],
          arousal: f[3],
          vel: [f[4], f[5], f[6]],
          opinion: f[8],
          clash: f[11],
          accord: f[15],
        },
      };
      buffers.senseRead.unmap();
      if (buffers === this.buffers) {
        this.synchrony = lerp(this.synchrony, mind.synchrony, 0.03);
        this.yes = lerp(this.yes, mind.yes, 0.03);
        if (follow === this.follow) this.followPos = mind.person.pos;
        if (this.onSense) this.onSense(mind);
      }
    } catch (e) {
      if (!this.destroyed && buffers === this.buffers) throw e; // a resize drops the old buffers mid-read
    } finally {
      this.senseBusy = false;
    }
  }

  // ---- export -------------------------------------------------------------

  /** Remembered paths, oldest point first, projected to canvas pixels. */
  async readThreads(limit) {
    const { device } = this;
    const n = Math.min(limit, this.trailCount);
    const bytes = n * TRAIL_LEN * 16;
    const read = device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.buffers.trails, 0, read, 0, bytes);
    const head = this.trailHead;
    const fill = Math.min(this.trailFill, Math.ceil(TRAIL_LEN * this.settings.memory));
    const w = this.canvas.width;
    const h = this.canvas.height;
    const m = pageMatrix(this.viewScale(), w / h);
    const target = this.target();
    device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const data = new Float32Array(read.getMappedRange());
    const threads = [];
    for (let id = 0; id < n; id++) {
      const points = [];
      let opinion = 0;
      for (let back = fill - 1; back >= 0; back--) {
        const at = (id * TRAIL_LEN + ((head + TRAIL_LEN - back) % TRAIL_LEN)) * 4;
        const cx = m[0] * (data[at] - target[0]);
        const cy = m[5] * (data[at + 1] - target[1]);
        points.push([((cx + 1) / 2) * w, ((1 - cy) / 2) * h]);
        opinion = data[at + 3];
      }
      if (points.length > 1) threads.push({ id, points, opinion });
    }
    read.unmap();
    read.destroy();
    return { threads, width: w, height: h };
  }

  /** The current moment as a PNG, at `scale` times the size on screen. */
  async toPng(scale) {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const max = this.device.limits.maxTextureDimension2D;
    const k = Math.min(scale, max / w, max / h);
    this.resize(w * k, h * k);
    this.draw();
    const blob = await new Promise((resolve) => this.canvas.toBlob(resolve, 'image/png'));
    this.resize(w, h);
    this.draw();
    return blob;
  }

  destroy() {
    this.destroyed = true;
    this.device.destroy();
  }
}

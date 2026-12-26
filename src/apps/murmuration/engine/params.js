// The uniform block shared by every shader. Listing the fields once here keeps
// the WGSL struct and the JavaScript writer in step.
// Order matters: mat4 first, then vec4, then scalars (WGSL alignment).

const FIELDS = [
  ['viewProj', 'mat4x4f'],
  ['paperTop', 'vec4f'],
  ['paperBottom', 'vec4f'],
  ['inkA', 'vec4f'],
  ['inkMid', 'vec4f'],
  ['inkB', 'vec4f'],
  ['inkSpark', 'vec4f'],
  ['center', 'vec4f'], // xyz: where the camera looks
  ['pointer', 'vec4f'], // xy + reach of the visitor's hand, w: 1 while it is there
  ['eventOrigin', 'vec4f'], // xyz + radius; the event is a circle
  ['eventDir', 'vec4f'], // xyz + strength (0 = no event this step)
  ['viewport', 'vec2f'],
  ['half', 'vec2f'], // half the size of the page, in world units
  ['count', 'u32'],
  ['grid', 'u32'],
  ['cell', 'f32'],
  ['sampleCap', 'u32'],
  ['trailCount', 'u32'],
  ['trailLen', 'u32'],
  ['trailHead', 'u32'],
  ['trailFill', 'u32'],
  ['tieCount', 'u32'],
  ['follow', 'u32'],
  ['reseed', 'u32'],
  ['frame', 'u32'],
  ['colorMode', 'u32'],
  ['dashed', 'u32'],
  ['time', 'f32'],
  ['dt', 'f32'],
  ['speed', 'f32'],
  ['seek', 'f32'],
  ['align', 'f32'],
  ['spread', 'f32'],
  ['wander', 'f32'],
  ['groups', 'u32'], // 0: everyone for themselves
  ['byOpinion', 'u32'], // opinion decides which of two groups you are in
  ['influence', 'f32'],
  ['tolerance', 'f32'],
  ['committed', 'f32'],
  ['contagion', 'f32'],
  ['sync', 'f32'],
  ['pulse', 'f32'],
  ['zoom', 'f32'], // 0 collective .. 1 individual
  ['trailAlpha', 'f32'],
  ['trailWidth', 'f32'],
  ['birdAlpha', 'f32'],
  ['birdSize', 'f32'],
  ['tieAlpha', 'f32'],
  ['pxScale', 'f32'], // pixels per world unit at distance 1
  ['memory', 'f32'], // how much of the remembered path is drawn
  ['glow', 'f32'],
  ['grain', 'f32'],
];

const SIZE = { mat4x4f: 16, vec4f: 4, vec2f: 2, u32: 1, f32: 1 };

const offsets = {};
let cursor = 0;
FIELDS.forEach(([name, type]) => {
  offsets[name] = { at: cursor, type };
  cursor += SIZE[type];
});

/** Uniform buffer size in bytes, rounded up to the struct's 16-byte alignment. */
export const PARAMS_BYTES = Math.ceil(cursor / 4) * 16;

export const PARAMS_WGSL = `struct Params {\n${FIELDS.map(([n, t]) => `  ${n}: ${t},`).join('\n')}\n}\n`;

export class Params {
  constructor() {
    this.buffer = new ArrayBuffer(PARAMS_BYTES);
    this.f32 = new Float32Array(this.buffer);
    this.u32 = new Uint32Array(this.buffer);
  }

  set(values) {
    Object.entries(values).forEach(([name, value]) => {
      const field = offsets[name];
      if (!field) throw new Error(`Unknown shader parameter: ${name}`);
      if (field.type === 'u32') this.u32[field.at] = value;
      else if (field.type === 'f32') this.f32[field.at] = value;
      else this.f32.set(value, field.at);
    });
  }
}

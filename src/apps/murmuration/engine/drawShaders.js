import { COMMON, TEMPERAMENT_WGSL } from './simShaders';

const SCENE = /* wgsl */ `
${COMMON}
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var<storage, read> agents: array<Agent>;
@group(0) @binding(2) var<storage, read> trails: array<vec4f>;
@group(0) @binding(3) var<storage, read> ties: array<vec4u>;
${TEMPERAMENT_WGSL}

struct Out {
  @builtin(position) at: vec4f,
  @location(0) ink: vec4f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) shape: vec2f,
}

// The page lies still, or rides along with one person.
fn relative(p: vec3f) -> vec3f { return p - mix(U.center.xyz, agents[U.follow].pos, U.zoom); }
fn project(p: vec3f) -> vec4f { return U.viewProj * vec4f(relative(p), 1.0); }

fn three(v: f32) -> vec3f {
  let x = clamp(v, -1.0, 1.0);
  return select(mix(U.inkMid.rgb, U.inkA.rgb, -x), mix(U.inkMid.rgb, U.inkB.rgb, x), x > 0.0);
}

fn inkOf(id: u32, opinion: f32) -> vec3f {
  if (U.colorMode == 1u) { return three(temperament(id).y * 1.4); }
  if (U.colorMode == 2u) { return mix(U.inkMid.rgb, U.inkB.rgb, clamp(agents[id].clash * 2.0, 0.0, 1.0)); }
  if (U.colorMode == 3u) {
    let g = u32(agents[id].group);
    let ink = select(select(U.inkMid.rgb, U.inkA.rgb, g % 3u == 1u), U.inkB.rgb, g % 3u == 0u);
    return mix(ink, U.inkMid.rgb, f32(g / 3u) * 0.22);
  }
  return three(opinion);
}

fn beat(phase: f32) -> f32 { return pow(0.5 + 0.5 * cos(phase * TAU), 10.0); }

const NOWHERE = vec4f(2.0, 2.0, 2.0, 1.0);
`;

export const TRAILS = /* wgsl */ `
${SCENE}

fn point(id: u32, j: u32) -> vec4f {
  if (j == 0u) { return vec4f(agents[id].pos, agents[id].opinion); }
  let back = min(j - 1u, max(U.trailFill, 1u) - 1u);
  return trails[id * U.trailLen + (U.trailHead + U.trailLen - back) % U.trailLen];
}

@vertex
fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) id: u32) -> Out {
  var o: Out;
  let j = v / 2u;
  let side = f32(v & 1u) * 2.0 - 1.0;
  let here = point(id, j);
  let c = project(here.xyz);
  let a = project(point(id, max(j, 1u) - 1u).xyz);
  let b = project(point(id, min(j + 1u, U.trailLen)).xyz);
  var along = (a.xy / a.w - b.xy / b.w) * U.viewport;
  let len = length(along);
  if (len < 1e-4) { along = vec2f(1.0, 0.0); } else { along /= len; }

  let age = min(1.0, f32(j) / (f32(U.trailLen) * U.memory));
  let me = agents[id];
  let chosen = id == U.follow && U.zoom > 0.02;
  // Many hairlines and a rare brush stroke.
  let brush = pow(hash(id, 53u), 46.0);
  let unit = U.viewport.y / 900.0;
  var width = unit * (0.7 + U.trailWidth * brush) * mix(1.0, 0.45, age);
  var alpha = U.trailAlpha * (1.0 + 5.0 * brush * f32(U.trailFill) / f32(U.trailLen));
  alpha *= pow(1.0 - age, 1.25);
  alpha *= mix(1.0, 0.4, U.zoom);

  var ink = inkOf(id, here.w);
  // The pulse and the shock both run back along the thread, like news.
  let light = beat(me.phase + age * 1.6) * U.pulse;
  let shock = me.arousal * (1.0 - age);
  ink = mix(ink, U.inkSpark.rgb, clamp(light + shock * 0.85, 0.0, 1.0));
  alpha *= 1.0 + light * 1.5 + shock * 2.5;
  if (chosen) {
    width = max(width, unit * mix(1.0, 3.4, U.zoom) * mix(1.0, 0.6, age));
    ink = mix(ink, U.inkSpark.rgb, U.zoom);
    alpha = max(alpha, 7.0 * U.zoom * pow(1.0 - age, 0.7));
  }
  if (width < 1.0) { alpha *= width; width = 1.0; }

  let full = width + 1.0; // one pixel of feather
  let n = vec2f(-along.y, along.x) * side * full / U.viewport;
  o.at = vec4f(c.xy + n * c.w, c.zw);
  o.ink = vec4f(ink, alpha);
  o.uv = vec2f(side * full * 0.5, age * f32(U.trailLen));
  o.shape = vec2f(width * 0.5, 0.0);
  return o;
}

@fragment
fn fs(i: Out) -> @location(0) vec4f {
  var a = i.ink.a * clamp(i.shape.x + 0.5 - abs(i.uv.x), 0.0, 1.0);
  if (U.dashed == 1u) { a *= smoothstep(0.42, 0.5, abs(fract(i.uv.y * 0.32) - 0.5) + 0.2); }
  return vec4f(i.ink.rgb * a, a);
}
`;

export const BIRDS = /* wgsl */ `
${SCENE}

@vertex
fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) id: u32) -> Out {
  var o: Out;
  let me = agents[id];
  let c = project(me.pos);
  let ahead = project(me.pos + normalize(me.vel) * 0.4);
  var along = (ahead.xy / ahead.w - c.xy / c.w) * U.viewport * 0.5;
  let unit = U.viewport.y / 900.0;
  // Apparent size in pixels. Marks stay marks: they never grow into shapes.
  let size = min(U.birdSize * U.pxScale / c.w, unit * mix(11.0, 20.0, U.zoom) * max(U.birdSize / 0.55, 1.0));
  let foreshort = clamp(length(along) / max(0.4 * U.pxScale / c.w, 1e-3), 0.3, 1.0);
  along = normalize(along + vec2f(1e-5, 0.0));

  let chevron = smoothstep(9.0 * unit, 13.0 * unit, size);
  var half2 = vec2f(size * foreshort * 0.75, size * 0.2);
  half2 = mix(half2, vec2f(size, size) * 0.75, chevron);
  let drawn = max(half2, vec2f(0.8, 0.55));
  var alpha = U.birdAlpha;
  alpha *= (half2.x * half2.y) / (drawn.x * drawn.y) * mix(1.0, 3.0, U.zoom);

  let light = beat(me.phase) * U.pulse;
  var ink = mix(inkOf(id, me.opinion), U.inkSpark.rgb, clamp(light + me.arousal, 0.0, 1.0));
  alpha *= 1.0 + light * 2.0 + me.arousal * 2.0;
  if (id == U.follow) { ink = mix(ink, U.inkSpark.rgb, U.zoom); alpha = mix(alpha, 9.0, U.zoom); }

  let corner = vec2f(f32(v & 1u), f32(v >> 1u)) * 2.0 - 1.0;
  let px = drawn + 0.7;
  let off = along * corner.x * px.x + vec2f(-along.y, along.x) * corner.y * px.y;
  o.at = vec4f(c.xy + off * 2.0 / U.viewport * c.w, c.zw);
  o.ink = vec4f(ink, alpha);
  o.uv = corner * px;
  o.shape = vec2f(size, chevron);
  return o;
}

@fragment
fn fs(i: Out) -> @location(0) vec4f {
  // From afar a person is a small drop, blunt in front and thin behind
  let h2 = vec2f(max(i.shape.x * 0.75, 0.8), max(i.shape.x * 0.2, 0.55));
  let along01 = clamp(i.uv.x / h2.x * 0.5 + 0.5, 0.0, 1.0);
  let thick = h2.y * sqrt(max(0.0, along01 * (1.0 - along01 * along01 * along01))) * 1.35;
  var a = mix(1.0, clamp(thick + 0.5 - abs(i.uv.y), 0.0, 1.0), smoothstep(1.5, 4.0, i.shape.x));
  if (i.shape.y > 0.0) {
    // ">" , the notebook's mark for an individual
    let s = i.shape.x * 0.5;
    let p = vec2f(i.uv.x, abs(i.uv.y));
    let tip = vec2f(s * 0.9, 0.0);
    let tail = vec2f(-s * 0.7, s * 0.95);
    let e = tail - tip;
    let h = clamp(dot(p - tip, e) / dot(e, e), 0.0, 1.0);
    let d = length(p - tip - e * h);
    let mark = clamp(max(0.6, s * 0.1) + 0.5 - d, 0.0, 1.0);
    a = mix(a, mark, i.shape.y);
  }
  a *= i.ink.a;
  return vec4f(i.ink.rgb * a, a);
}
`;

export const TIES = /* wgsl */ `
${SCENE}

@vertex
fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) n: u32) -> Out {
  var o: Out;
  let id = n / 3u;
  let other = ties[id][n % 3u];
  if (other == id) { o.at = NOWHERE; return o; }
  let end = v >> 1u;
  let a = project(agents[id].pos);
  let b = project(agents[other].pos);
  let along = normalize((b.xy / b.w - a.xy / a.w) * U.viewport + vec2f(1e-5, 0.0));
  let c = select(a, b, end == 1u);
  let side = f32(v & 1u) * 2.0 - 1.0;
  let mine = id == U.follow && U.zoom > 0.02;
  let width = U.viewport.y / 900.0 * select(0.8, 0.8 + 1.0 * U.zoom, mine);
  o.at = vec4f(c.xy + vec2f(-along.y, along.x) * side * (width + 1.0) / U.viewport * c.w, c.zw);
  let agree = 1.0 - min(1.0, abs(agents[id].opinion - agents[other].opinion));
  var alpha = U.tieAlpha * (0.35 + 0.65 * agree);
  if (mine) { alpha = max(alpha, 2.0 * U.zoom); }
  o.ink = vec4f(mix(inkOf(id, agents[id].opinion), U.inkMid.rgb, 0.4), alpha);
  o.uv = vec2f(side * (width + 1.0) * 0.5, 0.0);
  o.shape = vec2f(width * 0.5, 0.0);
  return o;
}

@fragment
fn fs(i: Out) -> @location(0) vec4f {
  let a = i.ink.a * clamp(i.shape.x + 0.5 - abs(i.uv.x), 0.0, 1.0);
  return vec4f(i.ink.rgb * a, a);
}
`;

const FULLSCREEN = /* wgsl */ `
struct Full { @builtin(position) at: vec4f, @location(0) uv: vec2f }
@vertex
fn vs(@builtin(vertex_index) v: u32) -> Full {
  let p = vec2f(f32((v << 1u) & 2u), f32(v & 2u));
  return Full(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}
`;

// Two-pass blur at quarter size, for the light that spills around dense ink.
export const BLUR = /* wgsl */ `
${FULLSCREEN}
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;

fn blur(uv: vec2f, step: vec2f) -> vec4f {
  var sum = vec4f(0.0);
  var weight = 0.0;
  for (var i = -8; i <= 8; i++) {
    let w = exp(-f32(i * i) / 26.0);
    sum += textureSampleLevel(src, smp, uv + step * f32(i), 0.0) * w;
    weight += w;
  }
  return sum / weight;
}

@fragment
fn across(i: Full) -> @location(0) vec4f {
  return blur(i.uv, vec2f(4.0 / f32(textureDimensions(src).x), 0.0));
}
@fragment
fn down(i: Full) -> @location(0) vec4f {
  return blur(i.uv, vec2f(0.0, 1.0 / f32(textureDimensions(src).y)));
}
`;

// Ink on paper: accumulated density decides coverage, average hue decides colour.
export const PRINT = /* wgsl */ `
${COMMON}
${FULLSCREEN}
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var ink: texture_2d<f32>;
@group(0) @binding(2) var soft: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;

@fragment
fn fs(i: Full) -> @location(0) vec4f {
  let d = textureSampleLevel(ink, smp, i.uv, 0.0);
  let s = textureSampleLevel(soft, smp, i.uv, 0.0);
  var paper = mix(U.paperTop.rgb, U.paperBottom.rgb, smoothstep(0.0, 1.0, i.uv.y));
  let q = i.uv - 0.5;
  paper *= 1.0 - dot(q, q) * 0.22;
  let cell = vec2u(i.at.xy);
  let g = hash(cell.x + cell.y * 8192u, 3u) + hash(cell.x / 2u + (cell.y / 2u) * 8192u, 4u) - 1.0;
  paper += g * U.grain;

  let hue = d.rgb / max(d.a, 1e-4);
  let cover = 1.0 - exp(-d.a);
  var col = mix(paper, hue, cover);
  let softHue = s.rgb / max(s.a, 1e-4);
  col += softHue * (1.0 - exp(-s.a * 0.9)) * U.glow * (1.0 - cover * 0.6);
  return vec4f(col, 1.0);
}
`;

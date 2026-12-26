import { MAX_GROUPS, SPINE } from './bodies';
import { PARAMS_WGSL } from './params';

// One person. Everything happens on a flat page: z is always 0.
export const COMMON = /* wgsl */ `
${PARAMS_WGSL}
struct Agent {
  pos: vec3f, arousal: f32,
  vel: vec3f, reach: f32,       // reach: how far they look to find ~7 neighbours
  opinion: f32, phase: f32, tired: f32, clash: f32,
  spin: f32, group: f32, spare: f32, accord: f32, // accord: how parallel they fly with neighbours
}

const TAU = 6.2831853;

fn hash(n: u32, salt: u32) -> f32 {
  var x = n * 747796405u + salt * 2891336453u + 1u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  x = (x >> 22u) ^ x;
  return f32(x) / 4294967295.0;
}

// Roughly normal, -1..1 mostly
fn bell(n: u32, salt: u32) -> f32 {
  return (hash(n, salt) + hash(n, salt + 1u) + hash(n, salt + 2u) - 1.5) * 1.15;
}
`;

// Temperament is derived from the person's id, so moving the compass acts at once.
const TEMPERAMENT = /* wgsl */ `
fn temperament(id: u32) -> vec2f {
  return clamp(vec2f(U.seek, U.align) + U.spread * vec2f(bell(id, 11u), bell(id, 17u)) * 1.6, vec2f(-1.0), vec2f(1.0));
}
`;

export const TEMPERAMENT_WGSL = TEMPERAMENT;

// A person's place in their group: somewhere in a disc that is bent along the
// path the group has taken. Places drift, so people circulate inside the body.
const PLACE = /* wgsl */ `
const GROUPS = ${MAX_GROUPS}u;
const SPINE = ${SPINE}u;
struct Place { at: vec2f, along: vec2f, size: f32 }

fn groupOf(id: u32, opinion: f32) -> u32 {
  if (U.byOpinion == 1u) { return select(0u, 1u, opinion > 0.0); }
  let h = hash(id, 71u);
  for (var g = 0u; g < GROUPS; g++) { if (h < bodies[g].x) { return g; } }
  return 0u;
}

fn placeOf(id: u32, g: u32) -> Place {
  let body = bodies[g];
  let a = hash(id, 73u) * TAU + U.time * 0.05 * (hash(id, 79u) - 0.5);
  let r = sqrt(hash(id, 83u));
  let s = 0.5 - 0.5 * cos(a) * r;
  let k = s * f32(SPINE - 1u);
  let i = min(u32(k), SPINE - 2u);
  let base = GROUPS + g * SPINE + i;
  let p = mix(bodies[base], bodies[base + 1u], k - f32(i));
  let along = normalize(p.zw + vec2f(1e-5, 0.0));
  // Rounded in front, tapering behind, with slow swells running down the body.
  let phase = f32(g) * 2.1;
  let taper = mix(1.25, 0.62, s);
  let swell = 1.0 + 0.24 * U.wander * sin(s * 7.0 - U.time * 0.55 + phase);
  let bend = 0.22 * U.wander * sin(s * 4.0 - U.time * 0.4 + phase * 1.7);
  let wide = 2.0 * body.y * body.y / body.z;
  let across = (sin(a) * r * taper * swell + bend * s) * wide;
  return Place(p.xy + vec2f(-along.y, along.x) * across, along, body.y);
}
`;

export const INIT = /* wgsl */ `
${COMMON}
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var<storage, read_write> agents: array<Agent>;
@group(0) @binding(2) var<storage, read_write> trails: array<vec4f>;
@group(0) @binding(3) var<storage, read> bodies: array<vec4f>;
${PLACE}

@compute @workgroup_size(64)
fn init(@builtin(global_invocation_id) g: vec3u) {
  let id = g.x;
  if (id >= U.count) { return; }
  var p: Agent;
  let place = placeOf(id, groupOf(id, hash(id, 5u) * 2.0 - 1.0));
  if (U.groups == 0u) {
    let a = hash(id, 1u) * TAU;
    p.pos = vec3f((vec2f(hash(id, 2u), hash(id, 3u)) * 2.0 - 1.0) * U.half * 0.95, 0.0);
    p.vel = vec3f(cos(a), sin(a), 0.0) * U.speed;
  } else {
    p.pos = vec3f(place.at, 0.0);
    p.vel = vec3f(place.along, 0.0) * U.speed;
  }
  p.reach = 2.0;
  p.opinion = hash(id, 5u) * 2.0 - 1.0;
  p.phase = hash(id, 6u);
  agents[id] = p;
  if (id < U.trailCount) {
    for (var j = 0u; j < U.trailLen; j++) {
      trails[id * U.trailLen + j] = vec4f(p.pos, p.opinion);
    }
  }
}
`;

const GRID = /* wgsl */ `
fn cellOf(p: vec3f) -> u32 {
  let g = i32(U.grid);
  let c = clamp(vec2i(floor(p.xy / U.cell + f32(U.grid) * 0.5)), vec2i(0), vec2i(g - 1));
  return u32(c.x + g * c.y);
}
`;

// Counting sort into grid cells: count, prefix-sum (scan shader), scatter.
export const BIN = /* wgsl */ `
${COMMON}
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var<storage, read> agents: array<Agent>;
@group(0) @binding(2) var<storage, read_write> counts: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> starts: array<u32>;
@group(0) @binding(4) var<storage, read_write> sortedPos: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> sortedDir: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> sortedId: array<u32>;
${GRID}

@compute @workgroup_size(64)
fn count(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= U.count) { return; }
  atomicAdd(&counts[cellOf(agents[g.x].pos)], 1u);
}

@compute @workgroup_size(64)
fn prepare(@builtin(global_invocation_id) g: vec3u) {
  let cells = U.grid * U.grid;
  if (g.x < cells) { starts[g.x] = atomicLoad(&counts[g.x]); }
  else if (g.x < arrayLength(&starts)) { starts[g.x] = 0u; }
}

// Counting each cell back down to zero hands out slots and clears it for the next step.
@compute @workgroup_size(64)
fn scatter(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= U.count) { return; }
  let a = agents[g.x];
  let c = cellOf(a.pos);
  let slot = starts[c] + atomicSub(&counts[c], 1u) - 1u;
  // Arousal (whole part) and phase (fraction) share one float.
  sortedPos[slot] = vec4f(a.pos.xy, a.group, floor(clamp(a.arousal, 0.0, 1.0) * 200.0) + min(a.phase, 0.999));
  sortedDir[slot] = vec4f(normalize(a.vel), a.opinion);
  sortedId[slot] = g.x;
}
`;

// Exclusive prefix sum in blocks of 256, applied over a small pyramid of buffers.
export const SCAN = /* wgsl */ `
@group(0) @binding(0) var<storage, read_write> data: array<u32>;
@group(0) @binding(1) var<storage, read_write> totals: array<u32>;
var<workgroup> w: array<u32, 256>;

@compute @workgroup_size(256)
fn up(@builtin(local_invocation_id) l: vec3u, @builtin(workgroup_id) g: vec3u) {
  let i = l.x;
  let at = g.x * 256u + i;
  let size = arrayLength(&data);
  if (at < size) { w[i] = data[at]; } else { w[i] = 0u; }
  workgroupBarrier();
  for (var s = 1u; s < 256u; s = s << 1u) {
    if ((i & (2u * s - 1u)) == 2u * s - 1u) { w[i] += w[i - s]; }
    workgroupBarrier();
  }
  if (i == 255u) { totals[g.x] = w[255]; }
  workgroupBarrier();
  if (i == 255u) { w[255] = 0u; }
  workgroupBarrier();
  for (var s = 128u; s > 0u; s = s >> 1u) {
    if ((i & (2u * s - 1u)) == 2u * s - 1u) {
      let left = w[i - s];
      w[i - s] = w[i];
      w[i] += left;
    }
    workgroupBarrier();
  }
  if (at < size) { data[at] = w[i]; }
}

@compute @workgroup_size(256)
fn down(@builtin(global_invocation_id) g: vec3u) {
  if (g.x < arrayLength(&data)) { data[g.x] += totals[g.x / 256u]; }
}
`;

export const STEP = /* wgsl */ `
${COMMON}
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var<storage, read_write> agents: array<Agent>;
@group(0) @binding(2) var<storage, read> starts: array<u32>;
@group(0) @binding(3) var<storage, read> sortedPos: array<vec4f>;
@group(0) @binding(4) var<storage, read> sortedDir: array<vec4f>;
@group(0) @binding(5) var<storage, read> sortedId: array<u32>;
@group(0) @binding(6) var<storage, read_write> ties: array<vec4u>;
@group(0) @binding(7) var<storage, read> bodies: array<vec4f>;
${TEMPERAMENT}
${PLACE}

fn unit(v: vec2f) -> vec2f { return v / max(length(v), 1e-5); }

@compute @workgroup_size(64)
fn step(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= U.count) { return; }
  let id = sortedId[g.x];
  var me = agents[id];
  let here = me.pos.xy;
  let speed = max(length(me.vel.xy), 0.001);
  let dir = me.vel.xy / speed;
  let dt = U.dt;
  let nature = temperament(id);
  let mine = groupOf(id, me.opinion);
  me.group = f32(mine);

  // ---- look around -------------------------------------------------------
  let reach = me.reach;
  let space = 1.45 + max(-nature.x, 0.0) * 1.0; // personal space
  let look = max(reach, space);
  var seen = 0.0;
  var kin = 0.0;
  var heard = 0.0;
  var others = 0.0;
  var heading = vec2f(0.0);
  var middle = vec2f(0.0);
  var push = vec2f(0.0);
  var fright = vec2f(0.0);
  var said = 0.0;
  var stirred = 0.0;
  var beat = vec2f(0.0);
  var near = vec4u(id);
  var nearD = vec3f(1e9);

  let gi = i32(U.grid);
  let base = vec2i(floor(here / U.cell + f32(U.grid) * 0.5 - 0.5));
  for (var k = 0; k < 4; k++) {
    let c = base + vec2i(k & 1, k >> 1);
    if (any(c < vec2i(0)) || any(c >= vec2i(gi))) { continue; }
    let ci = u32(c.x + gi * c.y);
    let first = starts[ci];
    let total = starts[ci + 1u] - first;
    if (total == 0u) { continue; }
    // In a crush, listen to a random few and let each stand for several.
    let take = min(total, U.sampleCap);
    let w = f32(total) / f32(take);
    let offset = u32(hash(id * 4u + u32(k), U.frame) * f32(total)) % total;
    for (var n = 0u; n < take; n++) {
      let at = first + (offset + n) % total;
      let q = sortedPos[at];
      let d = q.xy - here;
      let dist = length(d);
      if (dist > look || dist < 1e-4) { continue; }
      let to = d / dist;
      let same = U.groups > 0u && q.z == me.group;
      push -= to * max(0.0, 1.0 - dist / space) * w;
      if (dist > reach || dot(to, dir) < -0.85) { continue; } // nobody sees straight behind
      let o = sortedDir[at];
      let trust = select(0.12, 1.0, abs(o.w - me.opinion) < U.tolerance);
      let excited = floor(q.w) / 200.0;
      let phase = fract(q.w) * TAU;
      seen += w;
      heard += w * trust;
      said += o.w * w * trust;
      others += w * f32(o.w * me.opinion < -0.05);
      if (same) { heading += o.xy * w; middle += d * w; kin += w; }
      else if (U.groups > 0u) { push -= to * 0.35 * w; } // groups keep a seam between them
      stirred += excited * w;
      fright -= to * excited * w;
      beat += vec2f(cos(phase), sin(phase)) * w;
      if (id < U.tieCount) {
        if (dist < nearD.x) { nearD = vec3f(dist, nearD.xy); near = vec4u(sortedId[at], near.xy, 0u); }
        else if (dist < nearD.y) { nearD = vec3f(nearD.x, dist, nearD.y); near = vec4u(near.x, sortedId[at], near.y, 0u); }
        else if (dist < nearD.z) { nearD.z = dist; near.z = sortedId[at]; }
      }
    }
  }
  if (id < U.tieCount) { ties[id] = near; }

  // Starlings track six or seven neighbours whatever the density, so reach adapts.
  let want = reach * sqrt(6.5 / max(seen, 0.4));
  me.reach = clamp(mix(reach, want, 0.12), 1.0, U.cell * 0.5);

  // ---- feel --------------------------------------------------------------
  var steer = vec2f(0.0);
  if (kin > 0.0) {
    let mean = heading / kin;
    me.accord = mix(me.accord, dot(unit(mean), dir), 0.06);
    if (nature.y >= 0.0) { steer += mean * nature.y * 2.6; }
    else {
      // Counter culture: refuse the common heading, cut across it.
      let turnTo = select(-1.0, 1.0, hash(id, 29u) > 0.5);
      steer += (vec2f(-mean.y, mean.x) * turnTo * 1.2 - mean * 0.5) * -nature.y * 3.0;
    }
    steer += middle / kin / reach * 0.4 * max(nature.x, 0.0);
  } else { me.accord = mix(me.accord, 0.0, 0.03); }
  if (seen > 0.0) {
    me.clash = mix(me.clash, others / seen, 0.06);
    steer += fright / seen * 5.0 * U.contagion;
  } else { me.clash = mix(me.clash, 0.0, 0.02); }
  let shove = length(push);
  steer += push / max(shove, 0.001) * min(shove, 1.6) * 1.5;

  // ---- belong ------------------------------------------------------------
  var effort = 0.0;
  if (U.groups > 0u) {
    let place = placeOf(id, mine);
    let gap = place.at - here;
    let far = length(gap) / place.size;
    let loyal = clamp(0.75 + nature.x * 0.5, 0.15, 1.3) * select(1.0, 0.55, nature.y < 0.0);
    // Ease towards the lane beside the others rather than turning back for a spot:
    // whoever is early slows down, whoever is late hurries. Only strays head straight home.
    let ahead = dot(gap, place.along);
    let lane = unit(gap - place.along * ahead + place.along * place.size * 0.7);
    let stray = smoothstep(0.7, 1.5, far);
    steer += mix(lane, unit(gap), stray) * mix(2.6, 3.4, stray) * loyal;
    effort = clamp(ahead / place.size * 1.1, -0.45, 0.5) * (1.0 - stray) + 0.35 * stray;
  } else {
    // On their own errand: long, easy curves
    let t = U.time * 0.35 * (0.6 + hash(id, 37u));
    let whim = sin(t + hash(id, 43u) * TAU) + 0.5 * sin(t * 2.3 + hash(id, 59u) * TAU);
    steer += vec2f(-dir.y, dir.x) * whim * 0.35 * U.wander;
  }
  let over = max(abs(here) - U.half * 1.04, vec2f(0.0)) / (U.half.y * 0.07);
  steer -= sign(here) * min(over, vec2f(3.0)) * 2.0;

  if (U.pointer.w > 0.0) { // people part around the visitor's hand
    let d = here - U.pointer.xy;
    let near = 1.0 - smoothstep(0.0, U.pointer.z, length(d));
    steer += unit(d) * near * 9.0;
  }

  // Turning has inertia, so a turn travels as a wave; it is damped enough not to wobble.
  let torque = dir.x * steer.y - dir.y * steer.x;
  me.spin += (torque * 9.0 - me.spin * 6.5) * dt;
  me.spin = clamp(me.spin, -3.6, 3.6);
  let c1 = cos(me.spin * dt);
  let s1 = sin(me.spin * dt);
  var newDir = vec2f(dir.x * c1 - dir.y * s1, dir.x * s1 + dir.y * c1);

  // ---- be stirred --------------------------------------------------------
  me.tired = max(0.0, me.tired - dt / 7.0);
  let around = stirred / max(seen, 1.0);
  me.arousal *= exp(-dt * 1.5);
  if (me.tired <= 0.0 && around > 0.12) {
    me.arousal += around * U.contagion * 30.0 * dt;
    if (me.arousal > 0.75) { me.arousal = 1.0; me.tired = 1.0; }
  }
  if (U.eventDir.w > 0.0) {
    let off = here - U.eventOrigin.xy;
    if (length(off) < U.eventOrigin.w) {
      me.arousal = 1.0;
      me.tired = 1.0;
      newDir = unit(newDir + unit(off) * U.eventDir.w);
    }
  }

  // ---- make up their mind ------------------------------------------------
  let certain = hash(id, 31u) < U.committed;
  if (certain) { me.opinion = 1.0; }
  else if (heard > 0.5) {
    // People lean on what they already think. With these two weights a committed
    // fifth fails to turn a mixed group and a committed quarter succeeds.
    var lean = tanh(3.1 * (said / heard + 0.65 * me.opinion));
    if (nature.y < 0.0) { lean = mix(lean, -tanh(3.1 * said / heard), min(1.0, -nature.y * 10.0)); }
    let pace = U.influence * (0.7 + me.arousal * 2.0);
    me.opinion += (lean - me.opinion) * pace * dt;
    me.opinion += (hash(id, U.frame + 3u) - 0.5) * 0.9 * sqrt(dt) * U.influence * 0.5;
  }
  if (U.reseed == 1u) { me.opinion = hash(id, 5u) * 2.0 - 1.0; }
  if (U.reseed == 2u) { me.opinion = -0.9; }
  me.opinion = clamp(me.opinion, -1.0, 1.0);

  // ---- keep time ---------------------------------------------------------
  let tick = me.phase * TAU;
  let pull = (beat.y * cos(tick) - beat.x * sin(tick)) / max(seen, 1.0);
  me.phase = fract(me.phase + (0.42 + 0.12 * bell(id, 41u) + pull * U.sync * 1.1) * dt + 1.0);

  let pace = U.speed * (0.94 + 0.12 * hash(id, 47u)) * (1.0 + effort + 0.55 * me.arousal);
  me.vel = vec3f(newDir * mix(speed, pace, 0.08), 0.0);
  me.pos += me.vel * dt;
  agents[id] = me;
}
`;

export const RECORD = /* wgsl */ `
${COMMON}
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var<storage, read> agents: array<Agent>;
@group(0) @binding(2) var<storage, read_write> trails: array<vec4f>;

@compute @workgroup_size(64)
fn record(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= U.trailCount) { return; }
  let a = agents[g.x];
  trails[g.x * U.trailLen + U.trailHead] = vec4f(a.pos, a.opinion);
}
`;

// Reads the group's state of mind from an even sample of up to 16k people.
export const SENSE_SAMPLE = 16384;
export const SENSE_FIELDS = 11;
export const SENSE = /* wgsl */ `
${COMMON}
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var<storage, read> agents: array<Agent>;
@group(0) @binding(2) var<storage, read_write> sums: array<atomic<i32>>;

fn add(slot: u32, v: f32) { atomicAdd(&sums[slot], i32(round(v))); }

@compute @workgroup_size(64)
fn sense(@builtin(global_invocation_id) g: vec3u) {
  let n = min(U.count, ${SENSE_SAMPLE}u);
  if (g.x >= n) { return; }
  let a = agents[u32(f32(g.x) * (f32(U.count) / f32(n)))];
  let d = normalize(a.vel);
  add(0u, 1.0);
  add(1u, d.x * 4096.0); add(2u, d.y * 4096.0); add(3u, d.z * 4096.0);
  add(4u, a.opinion * 4096.0);
  add(5u, a.opinion * a.opinion * 4096.0);
  add(6u, cos(a.phase * TAU) * 4096.0);
  add(7u, sin(a.phase * TAU) * 4096.0);
  add(8u, a.arousal * 4096.0);
  add(9u, a.accord * 4096.0);
  add(10u, f32(a.opinion > 0.0) * 4096.0);
}
`;

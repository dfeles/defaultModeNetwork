// The groups' bodies. Each group travels along its own smooth path; its members
// are strung out along the last stretch of it. Paths bend away from each other
// and from the edges, so groups pass one another instead of tangling.

export const MAX_GROUPS = 12;
export const SPINE = 32; // points along each body
export const ROOM = 2.2; // square units of space per person

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrap = (a) => a - Math.round(a / TAU) * TAU;

export class Bodies {
  constructor(count, half) {
    this.count = count;
    this.half = half;
    this.time = Math.random() * 100;
    this.shares = [];
    this.list = Array.from({ length: MAX_GROUPS }, (_, i) => {
      const a = i * 2.4 + Math.random();
      const r = Math.sqrt((i + 0.5) / MAX_GROUPS) * 0.8;
      const x = Math.cos(a) * r * half[0];
      const y = Math.sin(a) * r * half[1];
      return {
        x,
        y,
        homeX: x,
        homeY: y,
        heading: Math.random() * TAU,
        turn: 0,
        seed: Math.random() * TAU,
        path: [],
        radius: 1,
        length: 2,
      };
    });
    // vec4 per group: share of people up to here, radius, length, 0; then the spines
    this.data = new Float32Array(MAX_GROUPS * (1 + SPINE) * 4);
  }

  /** `shares`: fraction of all people in each group; stretch: body length to width. */
  shape(shares, stretch) {
    this.shares = shares;
    this.list.forEach((b, i) => {
      const people = (shares[i] || 0) * this.count;
      const radius = Math.max(1.5, Math.sqrt((people * ROOM) / Math.PI));
      b.radius += (radius - b.radius) * (b.path.length ? 0.02 : 1);
      b.length = 2 * b.radius * stretch;
    });
  }

  step(dt, speed, wander) {
    this.time += dt;
    const live = this.list.slice(0, Math.max(1, this.shares.length));
    const [hw, hh] = this.half;
    this.moveGrounds(live, dt, speed);
    live.forEach((b, i) => {
      const ease = speed / (b.radius + 0.12 * hh); // big groups turn slowly
      let want = b.heading + 0.9 * wander * (Math.sin(this.time * ease * 0.5 + b.seed) + 0.6 * Math.sin(this.time * ease * 0.23 + b.seed * 3));

      // Lean away from edges and from other groups before reaching them
      let px = 0;
      let py = 0;
      const ahead = b.radius * 1.5;
      const fx = b.x + Math.cos(b.heading) * ahead;
      const fy = b.y + Math.sin(b.heading) * ahead;
      const roomX = Math.max(hw * 0.4, hw - b.radius * 0.5);
      const roomY = Math.max(hh * 0.4, hh - b.radius * 0.5);
      const edge = Math.hypot(fx / roomX, fy / roomY);
      if (edge > 0.5) {
        const k = (edge - 0.5) * 6;
        const len = Math.hypot(fx, fy) || 1;
        px -= (fx / len) * k;
        py -= (fy / len) * k;
      }
      live.forEach((o, j) => {
        if (i === j) return;
        // Mind the other group's whole body, not just its head
        [0, 0.3, 0.6, 0.9].forEach((part) => {
          const q = o.path[Math.floor((o.path.length - 1) * part * Math.min(1, o.length / (o.radius * 8)))] || o;
          const dx = fx - q.x;
          const dy = fy - q.y;
          const d = Math.hypot(dx, dy) || 1;
          const reach = (b.radius + o.radius) * 1.3;
          if (d < reach) {
            const k = (1 - d / reach) * 3;
            px += (dx / d) * k;
            py += (dy / d) * k;
          }
        });
      });
      // Roam around their own ground
      const hx = b.homeX - fx;
      const hy = b.homeY - fy;
      const strayed = Math.hypot(hx, hy) || 1;
      const k = clamp(strayed / b.radius - 0.9, 0, 2) * 1.2;
      px += (hx / strayed) * k;
      py += (hy / strayed) * k;
      const urge = Math.hypot(px, py);
      if (urge > 0.01) {
        const blend = Math.min(1, urge);
        want = b.heading + wrap(want - b.heading) * (1 - blend) + wrap(Math.atan2(py, px) - b.heading) * blend;
      }
      // Never bend tighter than the body is wide, or the inside of the turn crumples.
      const tightest = speed / (b.radius * 0.95 + 0.02 * hh);
      const rate = clamp(wrap(want - b.heading) * ease * (0.9 + 3 * Math.min(1, urge)), -tightest, tightest);
      b.turn += (rate - b.turn) * Math.min(1, dt * ease * 8);
      b.heading += b.turn * dt;
      b.x += Math.cos(b.heading) * speed * dt;
      b.y += Math.sin(b.heading) * speed * dt;
      this.remember(b);
    });
  }

  /** Every group has ground of its own that drifts about and gives way to its neighbours'. */
  moveGrounds(live, dt, speed) {
    const [hw, hh] = this.half;
    live.forEach((b, i) => {
      const t = this.time * (speed / hh) * 0.35 + b.seed;
      let vx = Math.sin(t) + 0.6 * Math.sin(t * 1.7 + b.seed * 2);
      let vy = Math.cos(t * 0.9 + b.seed) + 0.6 * Math.sin(t * 1.3);
      live.forEach((o, j) => {
        if (i === j) return;
        const dx = b.homeX - o.homeX;
        const dy = b.homeY - o.homeY;
        const d = Math.hypot(dx, dy) || 1;
        const need = (b.radius + o.radius) * 1.75;
        if (d < need) {
          const k = (1 - d / need) * 14 * (o.radius / (b.radius + o.radius)) * 2;
          vx += (dx / d) * k;
          vy += (dy / d) * k;
        }
      });
      const roomX = Math.max(hw * 0.1, hw - b.radius * 1.55);
      const roomY = Math.max(hh * 0.1, hh - b.radius * 1.55);
      b.homeX = clamp(b.homeX + vx * speed * 0.22 * dt, -roomX, roomX);
      b.homeY = clamp(b.homeY + vy * speed * 0.22 * dt, -roomY, roomY);
    });
  }

  remember(b) {
    const gap = Math.max(0.2, b.radius * 0.06);
    const last = b.path[0];
    if (!last || Math.hypot(b.x - last.x, b.y - last.y) >= gap) {
      b.path.unshift({ x: b.x, y: b.y });
      const keep = Math.ceil((b.radius * 8) / gap);
      if (b.path.length > keep) b.path.length = keep;
    }
  }

  /** Give every group a past, so nobody starts bunched up at a point. */
  warmUp(speed, wander) {
    const longest = Math.max(...this.list.map((b) => b.length));
    for (let i = 0; i < 400; i++) this.moveGrounds(this.list.slice(0, Math.max(1, this.shares.length)), 1 / 10, speed); // settle in
    this.list.forEach((b) => { b.x = b.homeX; b.y = b.homeY; });
    const steps = Math.min(4000, Math.ceil((longest * 1.5) / (speed / 30)));
    for (let i = 0; i < steps; i++) this.step(1 / 30, speed, wander);
  }

  pack() {
    let sum = 0;
    this.list.forEach((b, g) => {
      sum += this.shares[g] || 0;
      this.data.set([g >= this.shares.length - 1 ? 1.01 : sum, b.radius, b.length, 0], g * 4);
      const base = (MAX_GROUPS + g * SPINE) * 4;
      const gap = b.length / (SPINE - 1);
      let at = 0;
      let prev = b;
      let walked = 0; // distance along the path to `prev`
      for (let k = 0; k < SPINE; k++) {
        const goal = k * gap;
        while (at < b.path.length) {
          const seg = Math.hypot(b.path[at].x - prev.x, b.path[at].y - prev.y);
          if (walked + seg >= goal) break;
          walked += seg;
          prev = b.path[at];
          at += 1;
        }
        const next = b.path[at];
        const seg = next ? Math.hypot(next.x - prev.x, next.y - prev.y) : 0;
        const t = seg > 1e-6 ? (goal - walked) / seg : 0;
        this.data[base + k * 4] = next ? prev.x + (next.x - prev.x) * t : prev.x;
        this.data[base + k * 4 + 1] = next ? prev.y + (next.y - prev.y) * t : prev.y;
      }
      for (let k = 0; k < SPINE; k++) {
        const a = base + Math.max(0, k - 2) * 4;
        const z = base + Math.min(SPINE - 1, k + 2) * 4;
        const dx = this.data[a] - this.data[z];
        const dy = this.data[a + 1] - this.data[z + 1];
        const len = Math.hypot(dx, dy);
        this.data[base + k * 4 + 2] = len > 1e-4 ? dx / len : Math.cos(b.heading);
        this.data[base + k * 4 + 3] = len > 1e-4 ? dy / len : Math.sin(b.heading);
      }
    });
    return this.data;
  }
}

/** A few large groups and several small ones, as people tend to arrange themselves. */
export function groupShares(n) {
  const weights = Array.from({ length: n }, (_, i) => 1 / (i + 1) ** 0.65);
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => w / total);
}

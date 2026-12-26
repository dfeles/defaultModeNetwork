import { R_IN, R_MAX, TABLE_G, TABLE_R, B_CRIT, lensTable } from './physics';
import { PICK_PEN_GLSL, spiralTurn } from './mix';
import { MIN_ON_RING, photonRing, ringState } from './dots';

const SEGMENTS = 8;

const VERT = `#version 300 es
precision highp float;
precision highp sampler2D;
layout(location = 0) in vec4 seed;   // ring, angle, ring rank, dot rank
layout(location = 1) in vec2 jitter;
uniform sampler2D lens;
uniform sampler2D rings;
uniform float cosT, sinT, peak, sigma, contrast, scatter, gap, trail, order;
uniform vec2 zRange;
uniform vec4 view;                   // roll cos, roll sin, 1/halfW, 1/halfH
uniform float size, pxPerM;
uniform vec2 viewport;
uniform bool strokes;
uniform float colors;
uniform vec3 inks[8];
out vec3 ink;
out vec2 cap;
out float radius;
out float show;

const float PI = 3.14159265359;
${PICK_PEN_GLSL}
float impact(float r, float g) {
  float x = clamp(log(r / ${R_IN.toFixed(1)}) / ${Math.log(R_MAX / R_IN).toFixed(8)}, 0.0, 0.99999) * ${(TABLE_R - 1).toFixed(1)};
  float y = clamp(g / (2.0 * PI), 0.0, 0.999999) * ${(TABLE_G - 1).toFixed(1)};
  ivec2 i = ivec2(x, y);
  vec2 f = vec2(x, y) - vec2(i);
  float a = texelFetch(lens, i, 0).r;
  float b = texelFetch(lens, i + ivec2(1, 0), 0).r;
  float c = texelFetch(lens, i + ivec2(0, 1), 0).r;
  float d = texelFetch(lens, i + ivec2(1, 1), 0).r;
  return r * mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

vec3 project(float r, float phi) {
  float cg = clamp(sinT * cos(phi), -1.0, 1.0);
  float g = acos(cg);
  float sg = max(1e-5, sqrt(1.0 - cg * cg));
  float b = order > 0.5 ? -impact(r, 2.0 * PI - g) : impact(r, g);
  return vec3(b * vec2(sin(phi), -cosT * cos(phi)) / sg, g);
}

vec2 toPixels(vec2 p) {
  return vec2(p.x * view.x - p.y * view.y, p.x * view.y + p.y * view.x) * pxPerM;
}

bool hidden(vec3 p) {
  return order > 0.5 && length(p.xy) > impact(${R_IN.toFixed(1)}, PI - p.z);
}

void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = 0.0;
  ink = vec3(0.0); cap = vec2(0.0); radius = 0.0; show = 1.0;

  int row = int(seed.x);
  vec4 ring = texelFetch(rings, ivec2(0, row), 0); // radius, angle, flux, density
  vec4 more = texelFetch(rings, ivec2(1, row), 0); // spacing, speed
  float spread = 1.6 * scatter * gap * more.x;
  float r = max(${R_IN.toFixed(1)}, ring.x + jitter.x * spread);
  float phi = seed.y + ring.y + jitter.y * spread / r;

  const float D = 0.012;
  vec3 p = project(r, phi);
  if (hidden(p)) return;
  vec2 dr = (project(r * (1.0 + D), phi).xy - project(r * (1.0 - D), phi).xy) / (2.0 * D * r);
  vec2 df = (project(r, phi + D).xy - project(r, phi - D).xy) / (2.0 * D * r);
  float area = abs(dr.x * df.y - dr.y * df.x);
  float z = (1.0 + pow(r, -1.5) * p.x * sinT) / sqrt(1.0 - 3.0 / r);
  float light = pow(max(0.0, ring.z / (z * z * z * z) / peak), contrast);

  float q = min(1.0, light * area * sigma / ring.w);
  if (q <= 0.0) return;
  float most = min(1.0, 0.7 * more.x / max(1e-6, r * pow(r, -1.5) * trail));
  float sf = min(most, max(q, sqrt(q) * min(6.0, sqrt((length(df) + 1e-6) / (length(dr) + 1e-6)))));
  float sr = min(1.0, q / sf);
  float t = min((sr - seed.z) / (0.12 * sr), (sf - seed.w) / (0.12 * sf));
  if (t <= 0.0) return;
  if (!strokes && order < 0.5 && sf * 2.0 * PI * r / more.x < ${MIN_ON_RING.toFixed(1)}) return;

  float band = (log(z) - zRange.x) / max(1e-4, zRange.y - zRange.x);
  ink = inks[pickPen(seed.x, r, phi, band, min(1.0, light), toPixels(p.xy) / viewport * 2.0, jitter, colors)];
  radius = 0.5 * size * min(1.0, t);

  if (!strokes) {
    gl_Position = vec4(toPixels(p.xy) / viewport * 2.0, 0.0, 1.0);
    gl_PointSize = 2.0 * radius + 1.5;
    return;
  }
  float s = float(gl_VertexID / 2) / ${SEGMENTS.toFixed(1)};
  float side = float(gl_VertexID % 2) * 2.0 - 1.0;
  float a = phi - more.y * trail * s;
  vec3 here = project(r, a);
  show = hidden(here) ? 0.0 : 1.0;
  vec2 pos = toPixels(here.xy);
  vec2 ahead = toPixels(project(r, a + 0.01).xy) - pos;
  vec2 dir = ahead / max(1e-5, length(ahead));
  float half_ = radius + 0.75;
  pos += vec2(-dir.y, dir.x) * side * half_;
  cap = vec2(side * half_, 0.0);
  gl_Position = vec4(pos / viewport * 2.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec3 ink;
in vec2 cap;
in float radius;
in float show;
uniform bool strokes;
out vec4 color;
void main() {
  if (show < 0.999) discard;
  float d = strokes ? abs(cap.x) : length(gl_PointCoord - 0.5) * (2.0 * radius + 1.5);
  float a = clamp(radius + 0.5 - d, 0.0, 1.0) * min(1.0, 2.0 * radius);
  if (a <= 0.0) discard;
  color = vec4(ink * a, a);
}`;

const RING_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 point;
uniform vec4 view;
uniform float size, pxPerM;
uniform vec2 viewport;
uniform vec3 inks[8];
out vec3 ink;
out vec2 cap;
out float radius;
out float show;
void main() {
  ink = inks[0]; cap = vec2(0.0); radius = 0.5 * size; show = 1.0;
  vec2 p = vec2(point.x * view.x - point.y * view.y, point.x * view.y + point.y * view.x) * pxPerM;
  gl_Position = vec4(p / viewport * 2.0, 0.0, 1.0);
  gl_PointSize = size + 1.5;
}`;

function program(gl, vert, frag) {
  const p = gl.createProgram();
  [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]].forEach(([type, src]) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    gl.deleteShader(s);
  });
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
  const cache = {};
  return { p, u: (name) => (name in cache ? cache[name] : (cache[name] = gl.getUniformLocation(p, name))) };
}

function dataTexture(gl, format, width, height, layout, data) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, format, width, height, 0, layout, gl.FLOAT, data);
  [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST));
  [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE));
  return t;
}

export const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** WebGL2 view of the disk. Every dot is bent into place by the GPU. */
export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('This browser has no WebGL 2, which the simulation needs.');
  const main = program(gl, VERT, FRAG);
  const ring = program(gl, RING_VERT, FRAG);
  const lens = dataTexture(gl, gl.R32F, TABLE_R, TABLE_G, gl.RED, lensTable());
  const seedBuf = gl.createBuffer();
  const jitterBuf = gl.createBuffer();
  const ringBuf = gl.createBuffer();
  const vaos = [gl.createVertexArray(), gl.createVertexArray(), gl.createVertexArray()];
  let dots = null;
  let rings = null;
  let ringTex = null;

  function setDots(next) {
    dots = next;
    rings = new Float32Array(dots.nr * 8);
    gl.deleteTexture(ringTex);
    ringTex = dataTexture(gl, gl.RGBA32F, 2, dots.nr, gl.RGBA, null);
    [[seedBuf, dots.data], [jitterBuf, dots.jitter]].forEach(([buf, data]) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    });
    [0, 1].forEach((divisor) => {
      gl.bindVertexArray(vaos[divisor]);
      [[seedBuf, 4], [jitterBuf, 2]].forEach(([buf, n], i) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, n, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(i, divisor);
      });
    });
    gl.bindVertexArray(null);
  }

  /** dotPx: pen width in device pixels; paper / inks: hex colours. */
  function draw({ view, measure: m, time, dotPx, paper, inks }) {
    if (!dots || gl.isContextLost()) return;
    const w = canvas.width;
    const h = canvas.height;
    const pxPerM = w / (2 * view.halfW);
    gl.viewport(0, 0, w, h);
    const bg = hexToRgb(paper);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const common = (prog) => {
      gl.useProgram(prog.p);
      gl.uniform4f(prog.u('view'), Math.cos(view.roll), Math.sin(view.roll), 0, 0);
      gl.uniform1f(prog.u('size'), dotPx);
      gl.uniform1f(prog.u('pxPerM'), pxPerM);
      gl.uniform2f(prog.u('viewport'), w, h);
      const flat = new Float32Array(24);
      inks.forEach((c, i) => flat.set(hexToRgb(c), i * 3));
      gl.uniform3fv(prog.u('inks'), flat);
    };

    common(main);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, lens);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, ringTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 2, dots.nr, gl.RGBA, gl.FLOAT, ringState(dots, time, rings));
    gl.uniform1i(main.u('lens'), 0);
    gl.uniform1i(main.u('rings'), 1);
    const strokes = view.trail > 0;
    gl.uniform1i(main.u('strokes'), strokes ? 1 : 0);
    const f = {
      cosT: view.cosT, sinT: view.sinT, contrast: view.contrast, scatter: view.scatter, trail: view.trail,
      colors: view.colors, peak: m.peak, sigma: m.sigma, gap: m.gap,
      blend: view.blend, turn: spiralTurn(time), rOut: dots.rOut,
    };
    Object.keys(f).forEach((k) => gl.uniform1f(main.u(k), f[k]));
    gl.uniform1i(main.u('mixMode'), view.mix);
    gl.uniform2f(main.u('zRange'), m.zLo, m.zHi);
    gl.bindVertexArray(vaos[strokes ? 1 : 0]);
    for (let order = 1; order >= 0; order--) {
      gl.uniform1f(main.u('order'), order);
      const count = dots.prefix(m.reach[order]);
      if (strokes) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEGMENTS + 1) * 2, count);
      else gl.drawArrays(gl.POINTS, 0, count);
    }

    if (view.ring) {
      const pts = new Float32Array(photonRing(view.cosT, view.sinT, view.ringGap, B_CRIT));
      common(ring);
      gl.uniform1i(ring.u('strokes'), 0);
      gl.bindVertexArray(vaos[2]);
      gl.bindBuffer(gl.ARRAY_BUFFER, ringBuf);
      gl.bufferData(gl.ARRAY_BUFFER, pts, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.POINTS, 0, pts.length / 2);
    }
    gl.bindVertexArray(null);
  }

  function dispose() {
    [seedBuf, jitterBuf, ringBuf].forEach((b) => gl.deleteBuffer(b));
    vaos.forEach((v) => gl.deleteVertexArray(v));
    [lens, ringTex].forEach((t) => gl.deleteTexture(t));
    [main, ring].forEach((x) => gl.deleteProgram(x.p));
  }

  return { setDots, draw, dispose };
}

import * as THREE from 'three';

// GPU ordered (Bayer 4x4) dithering. Mirrors the colour adjustments in
// src/utils/dithering.js (contrast -> brightness -> levels) so the GPU and CPU
// paths produce the same tonal result before quantisation.

const MAX_COLORS = 20;

const vertexShader = `
  varying vec2 vUv;

  void main() {
    // Flip Y coordinate to match canvas coordinate system (top-left origin)
    vUv = vec2(uv.x, 1.0 - uv.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = `
  uniform sampler2D tOriginal;
  uniform sampler2D tDiffuse;
  uniform vec2 uResolution;
  uniform float uThreshold;   // 0-255, 128 = neutral
  uniform float uContrast;    // -100..100
  uniform float uBrightness;  // -100..100
  uniform int uColorCount;
  uniform float uGradient;    // legacy gamma (50 = linear); used when levels are unset
  uniform float uLevelsBlack; // 0-255
  uniform float uLevelsWhite; // 0-255
  uniform float uLevelsGamma; // 0.25-4, 1 = linear
  uniform int uMethod;        // 1 = ordered (Bayer), 0 = plain palette mapping
  uniform int uPass;
  uniform vec3 uColorPalette[${MAX_COLORS}];

  varying vec2 vUv;

  float bayer4(vec2 p) {
    int x = int(mod(p.x, 4.0));
    int y = int(mod(p.y, 4.0));
    int i = y * 4 + x;
    // 4x4 Bayer matrix, row-major
    if (i == 0) return 0.0;   if (i == 1) return 8.0;   if (i == 2) return 2.0;   if (i == 3) return 10.0;
    if (i == 4) return 12.0;  if (i == 5) return 4.0;   if (i == 6) return 14.0;  if (i == 7) return 6.0;
    if (i == 8) return 3.0;   if (i == 9) return 11.0;  if (i == 10) return 1.0;  if (i == 11) return 9.0;
    if (i == 12) return 15.0; if (i == 13) return 7.0;  if (i == 14) return 13.0; return 5.0;
  }

  vec3 applyContrast(vec3 c, float contrast) {
    float factor = (100.0 + contrast) / 100.0;
    return clamp((c - 0.5) * factor + 0.5, 0.0, 1.0);
  }

  vec3 applyBrightness(vec3 c, float brightness) {
    return clamp(c + brightness / 100.0, 0.0, 1.0);
  }

  float applyLevels(float v, float inBlack, float inWhite, float gamma) {
    float span = inWhite - inBlack;
    if (span <= 0.0) return v >= inWhite ? 1.0 : 0.0;
    float t = clamp((v - inBlack) / span, 0.0, 1.0);
    return pow(t, 1.0 / gamma);
  }

  vec3 findClosestColor(vec3 color) {
    float minDistance = 1e9;
    vec3 closest = color;
    for (int i = 0; i < ${MAX_COLORS}; i++) {
      if (i >= uColorCount) break;
      float d = distance(color, uColorPalette[i]);
      if (d < minDistance) {
        minDistance = d;
        closest = uColorPalette[i];
      }
    }
    return closest;
  }

  void main() {
    vec4 texColor = texture2D(tDiffuse, vUv);
    vec3 color = applyBrightness(applyContrast(texColor.rgb, uContrast), uBrightness);

    // Levels (Photoshop-style) on luminance, then rescale RGB to match.
    float black = uLevelsBlack / 255.0;
    float white = uLevelsWhite / 255.0;
    float gamma = uLevelsGamma > 0.0 ? uLevelsGamma : (uGradient <= 50.0 ? max(uGradient / 50.0, 0.01) : 1.0 + (uGradient - 50.0) / 50.0);
    if (black != 0.0 || white != 1.0 || gamma != 1.0) {
      float lum = dot(color, vec3(0.299, 0.587, 0.114));
      float adjusted = applyLevels(lum, black, white, gamma);
      color = clamp(color * (adjusted / max(lum, 0.001 / 255.0)), 0.0, 1.0);
    }

    if (uMethod == 1) {
      // Offset each pixel by its Bayer cell before snapping to the palette.
      // Spread is one palette step so gradients break up into a dot pattern.
      float steps = float(uColorCount > 1 ? uColorCount - 1 : 1);
      float b = (bayer4(gl_FragCoord.xy) + 0.5) / 16.0 - 0.5;
      float thresholdShift = (128.0 - uThreshold) / 255.0;
      color = clamp(color + b / steps + thresholdShift, 0.0, 1.0);
    }

    gl_FragColor = vec4(findClosestColor(color), texColor.a);
  }
`;

class DitheringMaterial extends THREE.ShaderMaterial {
  constructor() {
    const palette = [];
    for (let i = 0; i < MAX_COLORS; i++) palette.push(new THREE.Vector3(i === 0 ? 0 : 1, i === 0 ? 0 : 1, i === 0 ? 0 : 1));
    super({
      vertexShader,
      fragmentShader,
      uniforms: {
        tOriginal: { value: null },
        tDiffuse: { value: null },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uThreshold: { value: 128 },
        uContrast: { value: 0 },
        uBrightness: { value: 0 },
        uColorCount: { value: 2 },
        uGradient: { value: 50 },
        uLevelsBlack: { value: 0 },
        uLevelsWhite: { value: 255 },
        uLevelsGamma: { value: 1 },
        uMethod: { value: 1 },
        uPass: { value: 0 },
        uColorPalette: { value: palette }
      }
    });
  }

  // Accepts an array of hex strings, e.g. ['#000000', '#ffffff'].
  setColorPalette(palette) {
    const colors = [];
    const count = Math.min(palette.length, MAX_COLORS);
    for (let i = 0; i < count; i++) {
      // Parse raw sRGB bytes (THREE.Color would convert to linear space).
      const hex = palette[i].replace('#', '');
      colors.push(new THREE.Vector3(
        parseInt(hex.substr(0, 2), 16) / 255,
        parseInt(hex.substr(2, 2), 16) / 255,
        parseInt(hex.substr(4, 2), 16) / 255
      ));
    }
    const last = colors[colors.length - 1] || new THREE.Vector3(0, 0, 0);
    while (colors.length < MAX_COLORS) colors.push(last.clone());
    this.uniforms.uColorPalette.value = colors;
    this.uniforms.uColorCount.value = Math.max(count, 1);
  }
}

export default DitheringMaterial;

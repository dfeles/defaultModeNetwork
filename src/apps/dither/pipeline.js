// The Dither app's image pipeline, as plain functions of (source, settings).
// The preview, PNG/SVG export and "Send to Animate" all go through here, so
// they always agree with each other.

import { ditherImage } from '../../shared/lib/ditherImage';
import { makeOpaquePaletteOnly, applyColorAdjustments } from '../../shared/lib/dithering';
import { applyGenerativeEffect, buildGenerativeSvg } from '../../shared/lib/generativeEffect';
import { hexToRgb, isLightColor } from '../../shared/lib/color';
import { BLACK_WHITE } from './settings';

export const getDpr = () => Math.min(3, Math.max(1, window.devicePixelRatio || 1));

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Size of the image after limiting its longest side to `resolution`. */
export function fitToResolution(w, h, resolution) {
  if (w <= resolution && h <= resolution) return [w, h];
  return w > h
    ? [resolution, Math.round(h * (resolution / w))]
    : [Math.round(w * (resolution / h)), resolution];
}

export function sourceSize(source) {
  return [source.naturalWidth || source.width, source.naturalHeight || source.height];
}

/** Generative options (the names generativeEffect.js expects) from settings. */
export function generativeOptions(s) {
  return {
    density: s.generativeDensity,
    regularity: s.generativeRegularity,
    dislocate: s.generativeDislocate,
    noiseAmplitude: s.generativeNoiseAmplitude,
    noiseFrequency: s.generativeNoiseFrequency,
    perlinAmplitude: s.generativePerlinAmplitude,
    perlinFrequency: s.generativePerlinFrequency,
    sineAmplitude: s.generativeSineAmplitude,
    sineFrequency: s.generativeSineFrequency,
    maskOn: s.generativeMaskOn,
    maskCoveringLines: s.generativeMaskCoveringLines,
    maskCoverPadding: s.generativeMaskCoverPadding,
    rotation: s.generativeRotation,
    centerX: s.generativeCenterX,
    centerY: s.generativeCenterY,
    linesPerspective: s.generativeLinesPerspective,
    particleTilt: s.generativeParticleTilt,
    particleGrain: s.generativeParticleGrain,
    particleRotation: s.generativeParticleRotation,
    particleSmoothness: s.generativeParticleSmoothness,
    particleWindX: s.generativeParticleWindX,
    particleWindY: s.generativeParticleWindY,
    particlePerlinAmp: s.generativeParticlePerlinAmp,
    particlePerlinFreq: s.generativeParticlePerlinFreq,
    separation: s.generativeSeparation,
    cohesion: s.generativeCohesion,
    alignment: s.generativeAlignment,
    avoidLines: s.generativeAvoidLines,
    simulationLength: s.generativeSimulationLength,
    particleLifetime: s.generativeParticleLifetime,
    spawnMode: s.generativeSpawnMode,
    spawnInterval: s.generativeSpawnInterval,
    maxParticles: s.generativeMaxParticles,
    topomapSmoothness: s.generativeTopomapSmoothness,
    spiralDent: s.generativeSpiralDent,
    spiralTurns: s.generativeSpiralTurns,
    spiralSize: s.generativeSpiralSize,
    spiralSizeVariance: s.generativeSpiralSizeVariance,
    spiralDepthMask: s.generativeSpiralDepthMask,
    seed: s.generativeSeed,
    time: s.generativeTime,
  };
}

/** Make the background color and/or everything but the foreground transparent. */
function applyColorKeys(data, s) {
  if (s.removeBg) {
    const [br, bg, bb] = hexToRgb(s.canvasBgColor);
    const t = s.removeBgThreshold;
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i] - br) <= t && Math.abs(data[i + 1] - bg) <= t && Math.abs(data[i + 2] - bb) <= t) {
        data[i + 3] = 0;
      }
    }
  }
  if (s.keepFg) {
    const [fr, fg, fb] = hexToRgb(s.accentColor);
    const t = s.keepFgThreshold;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 0 && !(Math.abs(data[i] - fr) <= t && Math.abs(data[i + 1] - fg) <= t && Math.abs(data[i + 2] - fb) <= t)) {
        data[i + 3] = 0;
      }
    }
  }
}

/** Color-adjust and dither `source` at the chosen resolution. Returns a canvas. */
async function renderDitherLayer(source, s) {
  const resolution = Math.max(1, Math.round(s.resolution));
  const [w, h] = sourceSize(source);
  const [pw, ph] = fitToResolution(w, h, resolution);

  // Original alpha, so fully transparent pixels stay transparent
  const origCtx = makeCanvas(pw, ph).getContext('2d', { willReadFrequently: true });
  origCtx.drawImage(source, 0, 0, pw, ph);
  const originalImageData = origCtx.getImageData(0, 0, pw, ph);

  // Composite onto the canvas color so transparent PNGs have something to dither
  const canvas = makeCanvas(pw, ph);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = s.canvasBgColor;
  ctx.fillRect(0, 0, pw, ph);
  ctx.drawImage(source, 0, 0, pw, ph);

  if (s.applyDithering) {
    const palette = s.usePalette && s.colorPalette.length > 0 ? s.colorPalette : BLACK_WHITE;
    const dithered = await ditherImage(canvas, {
      resolution,
      threshold: s.threshold,
      contrast: s.contrast,
      brightness: s.brightness,
      colorCount: palette.length,
      colorPalette: palette,
      levelsBlack: s.levelsBlack,
      levelsWhite: s.levelsWhite,
      levelsGamma: s.levelsGamma,
      method: s.method,
    });
    ctx.putImageData(makeOpaquePaletteOnly(dithered, palette, originalImageData), 0, 0);
  } else {
    const imageData = ctx.getImageData(0, 0, pw, ph);
    const adjusted = applyColorAdjustments(imageData, s.contrast, s.brightness, s.levelsBlack, s.levelsWhite, s.levelsGamma);
    for (let i = 3; i < adjusted.data.length; i += 4) adjusted.data[i] = originalImageData.data[i];
    ctx.putImageData(adjusted, 0, 0);
  }
  return canvas;
}

/** The dithered layer upscaled to device pixels, which the generative modes draw from. */
function upscaleForGenerative(canvas) {
  const dpr = getDpr();
  const outW = Math.round(canvas.width * dpr);
  const outH = Math.round(canvas.height * dpr);
  const retina = makeCanvas(outW, outH);
  const ctx = retina.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, canvas.width, canvas.height, 0, 0, outW, outH);
  return { retina, ctx, dpr, outW, outH };
}

const strokeStyleFor = (s) => s.accentColor || (isLightColor(s.canvasBgColor) ? '#000000' : '#ffffff');

/** Render the preview of one frame. Returns a canvas. */
export async function renderPreview(source, s) {
  let output = await renderDitherLayer(source, s);

  if (s.applyGenerative && s.generativeMode) {
    const { retina, ctx, dpr, outW, outH } = upscaleForGenerative(output);
    const imageData = ctx.getImageData(0, 0, outW, outH);
    applyGenerativeEffect(ctx, outW, outH, imageData, s.generativeMode || 'lines', {
      backgroundColor: s.canvasBgColor,
      strokeStyle: strokeStyleFor(s),
      dpr,
      ...generativeOptions(s),
      lineWidth: s.strokeWidth,
    });
    output = retina;
  }

  if (s.removeBg || s.keepFg) {
    const ctx = output.getContext('2d', { willReadFrequently: true });
    const id = ctx.getImageData(0, 0, output.width, output.height);
    applyColorKeys(id.data, s);
    ctx.putImageData(id, 0, 0);
  }
  return output;
}

/** Generative SVG for one frame (or null when generative is off). */
export async function renderGenerativeSvg(source, s) {
  if (!s.applyGenerative || !s.generativeMode) return null;
  const layer = await renderDitherLayer(source, s);
  const { ctx, dpr, outW, outH } = upscaleForGenerative(layer);
  const imageData = ctx.getImageData(0, 0, outW, outH);
  const transparent = s.removeBg || s.keepFg;
  if (transparent) applyColorKeys(imageData.data, s);
  const backgroundColor = transparent ? 'none' : s.canvasBgColor;
  return buildGenerativeSvg(s.generativeMode, outW, outH, imageData, {
    dpr,
    ...generativeOptions(s),
    // 'stroke' draws a frame around the drawing (handy as a plotter crop mark)
    renderBackground: backgroundColor === 'none' || !s.generativeRenderBackground ? false : 'stroke',
    backgroundColor,
    strokeStyle: strokeStyleFor(s),
  });
}

/** Options for svgExporter's dithered-pixel export. */
export function ditherSvgOptions(s, width, height) {
  const transparentStroke = s.exportTransparentStrokeOnly;
  const effectiveStroke = s.strokeColor ?? s.accentColor ?? (isLightColor(s.canvasBgColor) ? '#000000' : '#ffffff');
  const strokeColor = transparentStroke ? effectiveStroke : (s.strokeColor ?? undefined);
  const palette = s.usePalette && s.colorPalette.length > 0 ? s.colorPalette : null;
  return {
    width,
    height,
    imageWidth: width,
    imageHeight: height,
    backgroundColor: s.canvasBgColor,
    applyDithering: s.applyDithering,
    applyColorPalette: s.usePalette,
    colorPalette: palette || undefined,
    ditheringResolution: Math.max(1, Math.round(s.resolution)),
    ditheringThreshold: s.threshold,
    ditheringContrast: s.contrast,
    ditheringBrightness: s.brightness,
    ditheringLevelsBlack: s.levelsBlack,
    ditheringLevelsWhite: s.levelsWhite,
    ditheringLevelsGamma: s.levelsGamma,
    ditheringMethod: s.method,
    ditheringColorCount: palette ? palette.length : 2,
    exportMode: s.exportMode,
    renderBackground: transparentStroke ? false : s.renderBackground,
    exportWhiteOnly: !isLightColor(s.canvasBgColor),
    strokeColor,
    strokeWidth: strokeColor ? s.strokeWidth : undefined,
    pixelScale: s.pixelScale,
    pixelShape: s.pixelShape,
  };
}

/** Dithered-pixel SVG for one frame. */
export async function renderDitherSvg(source, s) {
  const [w, h] = sourceSize(source);
  // The SVG exporter is large (it also handles 3D scenes), so load it on demand
  const { exportImageToSVG } = await import('../../shared/lib/svgExporter');
  return exportImageToSVG({ image: source }, null, ditherSvgOptions(s, w, h));
}

/**
 * PNG blob of a rendered preview. On a dark canvas the near-black background
 * is made transparent, so the PNG can be layered.
 */
export function previewToPngBlob(canvas, s) {
  let out = canvas;
  if (!isLightColor(s.canvasBgColor)) {
    out = makeCanvas(canvas.width, canvas.height);
    const ctx = out.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(canvas, 0, 0);
    const id = ctx.getImageData(0, 0, out.width, out.height);
    const d = id.data;
    const DARK = 30;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] <= DARK && d[i + 1] <= DARK && d[i + 2] <= DARK) d[i + 3] = 0;
    }
    ctx.putImageData(id, 0, 0);
  }
  return new Promise((resolve, reject) => {
    out.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG encoding failed'))), 'image/png');
  });
}

/**
 * Per-frame values for animated parameters. `animated` maps a setting key to
 * { mode: 'linear' | 'pingpong' | 'random', end }.
 */
export function computeFrameOverrides(animated, settings, frameIndex, totalFrames) {
  const keys = Object.keys(animated);
  if (!keys.length || totalFrames <= 1) return null;
  const t = frameIndex / (totalFrames - 1);
  const overrides = {};
  for (const key of keys) {
    const cfg = animated[key];
    const start = Number(settings[key]) || 0;
    const { mode = 'linear', end = start } = typeof cfg === 'object' && cfg !== null ? cfg : { mode: 'linear', end: cfg };
    if (mode === 'random') {
      overrides[key] = start + Math.random() * (end - start);
    } else {
      const k = mode === 'pingpong' ? (t < 0.5 ? t * 2 : 2 - t * 2) : t;
      overrides[key] = start + (end - start) * k;
    }
  }
  // Integer-only settings
  if ('generativeSeed' in overrides) overrides.generativeSeed = Math.round(overrides.generativeSeed);
  return overrides;
}

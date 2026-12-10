import { ERROR_DIFFUSION_METHODS, ditherErrorDiffusion } from './ditherCpu';

/**
 * Dither an image or canvas. Error-diffusion methods run on the CPU right
 * away; ordered (Bayer) dithering uses WebGL, whose three.js code is only
 * downloaded the first time it's needed.
 */
export async function ditherImage(image, options = {}) {
  if (ERROR_DIFFUSION_METHODS.includes(options.method || 'floyd-steinberg')) {
    return ditherErrorDiffusion(image, options);
  }
  const { applyWebGLDithering } = await import('./webglDithering');
  return applyWebGLDithering(image, options);
}

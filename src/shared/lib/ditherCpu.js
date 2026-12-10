// CPU error-diffusion dithering, without any WebGL / three.js dependency.
import * as dithering from './dithering';

export const ERROR_DIFFUSION_METHODS = [
  'floyd-steinberg',
  'atkinson',
  'jarvis-judice-ninke',
  'stucki',
  'burkes',
  'sierra',
  'sierra-lite',
  'two-row-sierra',
];

/**
 * Error-diffusion dither of an image or canvas (downsampled to `resolution`).
 * Same options as applyWebGLDithering. Returns ImageData.
 */
export function ditherErrorDiffusion(image, options = {}) {
  const {
    resolution = 500,
    threshold = 128,
    contrast = 0,
    brightness = 0,
    colorCount = 2,
    colorPalette = null,
    levelsBlack,
    levelsWhite,
    levelsGamma,
    gradient,
    method = 'floyd-steinberg',
  } = options;

  // Support legacy gradient (0-100): 50 = linear → gamma 1; 0 → 0.25; 100 → 4
  const _levelsBlack = levelsBlack !== undefined ? levelsBlack : 0;
  const _levelsWhite = levelsWhite !== undefined ? levelsWhite : 255;
  const _levelsGamma = levelsGamma !== undefined ? levelsGamma : (gradient !== undefined ? 0.25 + (gradient / 100) * 3.75 : 1);

  if (ERROR_DIFFUSION_METHODS.includes(method)) {
    // Fall back to CPU implementation for accurate error diffusion
    let ditherFunction;
    
    switch (method) {
      case 'floyd-steinberg':
        ditherFunction = dithering.applyFloydSteinbergDithering;
        break;
      case 'atkinson':
        ditherFunction = dithering.applyAtkinsonDithering;
        break;
      case 'jarvis-judice-ninke':
        ditherFunction = dithering.applyJarvisJudiceNinkeDithering;
        break;
      case 'stucki':
        ditherFunction = dithering.applyStuckiDithering;
        break;
      case 'burkes':
        ditherFunction = dithering.applyBurkesDithering;
        break;
      case 'sierra':
        ditherFunction = dithering.applySierraDithering;
        break;
      case 'sierra-lite':
        ditherFunction = dithering.applySierraLiteDithering;
        break;
      case 'two-row-sierra':
        ditherFunction = dithering.applyTwoRowSierraDithering;
        break;
      default:
        ditherFunction = dithering.applyFloydSteinbergDithering;
    }
    
    // Convert image to ImageData
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    
    if (image instanceof HTMLCanvasElement) {
      ctx.drawImage(image, 0, 0);
    } else {
      ctx.drawImage(image, 0, 0);
    }
    
    // Downsample if needed
    let processWidth = image.width;
    let processHeight = image.height;
    if (image.width > resolution || image.height > resolution) {
      if (image.width > image.height) {
        const scale = resolution / image.width;
        processWidth = resolution;
        processHeight = Math.round(image.height * scale);
      } else {
        const scale = resolution / image.height;
        processHeight = resolution;
        processWidth = Math.round(image.width * scale);
      }
      
      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = processWidth;
      tempCanvas.height = processHeight;
      const tempCtx = tempCanvas.getContext('2d');
      tempCtx.drawImage(canvas, 0, 0, processWidth, processHeight);
      canvas.width = processWidth;
      canvas.height = processHeight;
      ctx.drawImage(tempCanvas, 0, 0);
    }
    
    const imageData = ctx.getImageData(0, 0, processWidth, processHeight);
    const dithered = ditherFunction(
      imageData,
      colorCount,
      threshold,
      contrast,
      brightness,
      colorCount > 2 ? colorPalette : null,
      _levelsBlack,
      _levelsWhite,
      _levelsGamma
    );
    
    return dithered;
  }
  
  return null;
}

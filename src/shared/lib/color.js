/** Small color helpers shared by the apps. Colors are "#rrggbb" strings. */

export function hexToRgb(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 0, 0];
}

export function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
}

/** Perceived brightness above the midpoint. */
export function isLightColor(hex) {
  const [r, g, b] = hexToRgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b > 128;
}

export function randomColor() {
  return '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0');
}

/**
 * Most used non-transparent color of an image, quantized so similar colors
 * count together. Returns "#rrggbb" or null.
 */
export function getMostUsedColor(img) {
  const w = img?.naturalWidth || img?.width;
  const h = img?.naturalHeight || img?.height;
  if (!w || !h) return null;
  const scale = Math.min(1, 200 / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h, 0, 0, cw, ch);
  const data = ctx.getImageData(0, 0, cw, ch).data;
  const Q = 16;
  const counts = new Uint32Array(Q * Q * Q);
  let best = -1;
  let bestN = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const qr = Math.min(Q - 1, Math.floor((data[i] / 255) * Q));
    const qg = Math.min(Q - 1, Math.floor((data[i + 1] / 255) * Q));
    const qb = Math.min(Q - 1, Math.floor((data[i + 2] / 255) * Q));
    const key = (qr * Q + qg) * Q + qb;
    const n = ++counts[key];
    // On a tie, the color that reached the top count first wins
    if (n > bestN) {
      bestN = n;
      best = key;
    }
  }
  if (best < 0) return null;
  const qb = best % Q;
  const qg = Math.floor(best / Q) % Q;
  const qr = Math.floor(best / (Q * Q));
  const toByte = (q) => Math.min(255, Math.round(((q + 0.5) / Q) * 255));
  return rgbToHex(toByte(qr), toByte(qg), toByte(qb));
}

/** '#rrggbb' to [r, g, b] in 0..1 */
export const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

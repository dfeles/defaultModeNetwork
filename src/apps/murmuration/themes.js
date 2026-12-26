import { hexToRgb } from './color';

// Papers and inks. inkA colours one side of an opinion, inkB the other, inkMid the
// undecided, and inkSpark whatever is happening right now.
const theme = (id, name, dark, accent, colors, glow, grain) => ({
  id,
  name,
  dark,
  accent, // for marks and lettering over the paper
  colors,
  glow,
  grain,
  ...Object.fromEntries(Object.entries(colors).map(([key, hex]) => [key, hexToRgb(hex)])),
});

export const THEMES = [
  theme('notebook', 'Notebook', true, '#63cdb0', {
    paperTop: '#1d1e20', paperBottom: '#151617', inkA: '#e2b65c', inkMid: '#d9d5ca', inkB: '#63cdb0', inkSpark: '#ffffff',
  }, 0.22, 0.018),
  theme('murmur', 'Mur-Mur', false, '#c4242b', {
    paperTop: '#f3efe6', paperBottom: '#e9e4d8', inkA: '#c4242b', inkMid: '#5d6166', inkB: '#1f6676', inkSpark: '#0c0d10',
  }, 0, 0.022),
  theme('dusk', 'Dusk', false, '#8c1d2f', {
    paperTop: '#6f7f9f', paperBottom: '#f4b98c', inkA: '#4a1f3d', inkMid: '#241c33', inkB: '#12263d', inkSpark: '#fff3dc',
  }, 0, 0.016),
  theme('ember', 'Ember', true, '#e4744f', {
    paperTop: '#120605', paperBottom: '#0b0303', inkA: '#4370d2', inkMid: '#e4af67', inkB: '#ba372a', inkSpark: '#fff0c9',
  }, 0.4, 0.014),
  theme('bluepink', 'Blue pink', true, '#ffd0fd', {
    paperTop: '#4a7ac9', paperBottom: '#3c68b3', inkA: '#1b2350', inkMid: '#f2a8f5', inkB: '#ffd9fb', inkSpark: '#ffffff',
  }, 0.1, 0.014),
  theme('ink', 'White', false, '#d63a24', {
    paperTop: '#fdfefe', paperBottom: '#f6f7f8', inkA: '#4b4b86', inkMid: '#151533', inkB: '#151533', inkSpark: '#e0452f',
  }, 0, 0.01),
];

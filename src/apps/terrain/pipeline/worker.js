/* eslint-disable no-restricted-globals */
import { renderScene } from './render';

// Heightmaps by source: 'upload' for a loaded image, 'real' for elevation data.
const images = {};

self.onmessage = (e) => {
  const msg = e.data;
  if (msg.type === 'image') {
    images[msg.key || 'upload'] = msg.image;
    return;
  }
  if (msg.type === 'render') {
    try {
      const result = renderScene(msg.settings, msg.settings.terrain.type === 'real' ? images.real : images.upload);
      self.postMessage({ type: 'result', id: msg.id, result });
    } catch (err) {
      self.postMessage({ type: 'error', id: msg.id, error: String((err && err.stack) || err) });
    }
  }
};

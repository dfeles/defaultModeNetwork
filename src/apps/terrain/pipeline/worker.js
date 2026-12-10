/* eslint-disable no-restricted-globals */
import { renderScene } from './render';

let image = null;

self.onmessage = (e) => {
  const msg = e.data;
  if (msg.type === 'image') {
    image = msg.image;
    return;
  }
  if (msg.type === 'render') {
    try {
      const result = renderScene(msg.settings, image);
      self.postMessage({ type: 'result', id: msg.id, result });
    } catch (err) {
      self.postMessage({ type: 'error', id: msg.id, error: String((err && err.stack) || err) });
    }
  }
};

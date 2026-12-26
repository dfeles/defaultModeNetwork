import { useCallback, useEffect, useRef, useState } from 'react';

/** Returns the previous object while its values are shallow-equal to the new one. */
export function useShallowStable(obj) {
  const ref = useRef(obj);
  const prev = ref.current;
  const keys = Object.keys(obj);
  const same = prev !== obj && keys.length === Object.keys(prev).length && keys.every((k) => Object.is(prev[k], obj[k]));
  if (!same) ref.current = obj;
  return ref.current;
}

/**
 * Runs `render(job)` for the latest job only. While a render is in flight, new
 * jobs replace the queued one instead of piling up, so dragging a slider never
 * falls behind and stale results are never shown after newer ones.
 * Returns { result, version, busy, error }.
 */
export function useLatestRender(job, render, { busyDelay = 150 } = {}) {
  const [state, setState] = useState({ result: null, version: 0, error: null });
  const [busy, setBusy] = useState(false);
  const pendingRef = useRef(null);
  const runningRef = useRef(false);
  const aliveRef = useRef(true);
  const renderRef = useRef(render);
  renderRef.current = render;

  useEffect(() => () => { aliveRef.current = false; }, []);

  const pump = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    const busyTimer = setTimeout(() => aliveRef.current && setBusy(true), busyDelay);
    try {
      while (pendingRef.current) {
        const next = pendingRef.current;
        pendingRef.current = null;
        try {
          const result = await renderRef.current(next);
          if (!aliveRef.current) return;
          if (result) setState((s) => ({ result, version: s.version + 1, error: null }));
        } catch (error) {
          console.error('Render failed:', error);
          if (aliveRef.current) setState((s) => ({ ...s, error }));
        }
        // Let the browser paint between renders
        await new Promise((r) => setTimeout(r, 0));
      }
    } finally {
      clearTimeout(busyTimer);
      runningRef.current = false;
      if (aliveRef.current) setBusy(false);
    }
  }, [busyDelay]);

  useEffect(() => {
    if (!job) return;
    pendingRef.current = job;
    pump();
  }, [job, pump]);

  const clear = useCallback(() => setState((s) => ({ result: null, version: s.version + 1, error: null })), []);
  return { ...state, busy, clear };
}

/** Load an image URL into an HTMLImageElement. */
export function useLoadedImage(url, onLoad) {
  const [img, setImg] = useState(null);
  const onLoadRef = useRef(onLoad);
  onLoadRef.current = onLoad;
  useEffect(() => {
    if (!url) { setImg(null); return undefined; }
    let cancelled = false;
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => {
      if (cancelled) return;
      onLoadRef.current?.(el);
      setImg(el);
    };
    el.onerror = () => !cancelled && setImg(null);
    el.src = url;
    return () => { cancelled = true; };
  }, [url]);
  return img;
}

const isTyping = (el) =>
  el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

/**
 * Global keyboard shortcuts. `bindings` maps a key description to a handler:
 * "mod+e" (⌘ on Mac, Ctrl elsewhere), "space", "arrowleft", "+", "0", "escape"…
 * Shortcuts without a modifier are ignored while typing in a field.
 */
export function useShortcuts(bindings, enabled = true) {
  const ref = useRef(bindings);
  ref.current = bindings;
  useEffect(() => {
    if (!enabled) return undefined;
    const onKey = (e) => {
      const mod = e.metaKey || e.ctrlKey;
      let key = e.key.toLowerCase();
      if (key === ' ') key = 'space';
      const id = (mod ? 'mod+' : '') + (e.shiftKey && mod ? 'shift+' : '') + key;
      const handler = ref.current[id];
      if (!handler) return;
      if (!mod && key !== 'escape' && isTyping(e.target)) return;
      if (handler(e) !== false) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}

import React, { useEffect, useRef } from 'react';
import { drawStrokes } from '../notebook';

/** The strip along the bottom where the followed person's line is being written. */
export default function NotebookPage({ notebook, theme, hidden }) {
  const canvas = useRef(null);

  useEffect(() => {
    if (hidden) return undefined;
    let raf;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const el = canvas.current;
      if (!el) return;
      const ratio = window.devicePixelRatio || 1;
      const w = Math.round(el.clientWidth * ratio);
      const h = Math.round(el.clientHeight * ratio);
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
      const ctx = el.getContext('2d');
      ctx.clearRect(0, 0, w, h);
      drawStrokes(ctx, notebook.strokes({ width: w, height: h, scale: ratio }), theme.ink, theme.accent);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [notebook, theme, hidden]);

  return (
    <section className={`mm-notebook ${hidden ? 'mm-away' : ''}`} aria-hidden={hidden} aria-label="One person's path">
      <canvas ref={canvas} />
    </section>
  );
}

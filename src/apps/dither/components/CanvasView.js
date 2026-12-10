import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { ZOOM_STEPS } from '../constants';

const PADDING = 24;
const MIN_SCALE = ZOOM_STEPS[0];
const MAX_SCALE = ZOOM_STEPS[ZOOM_STEPS.length - 1];
const clampScale = (s) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

/**
 * The preview canvas with pan and zoom.
 * - Pinch / ⌘-scroll to zoom around the cursor, scroll or drag to pan.
 * - Double-click to fit.
 * Exposes zoomIn / zoomOut / fit / actualSize through its ref.
 */
const CanvasView = forwardRef(function CanvasView(
  { output, outputVersion, pixelRatio = 1, pixelated, background, overlays, isPickingCenter, onPickCenter, busy, emptyHint, children },
  ref
) {
  const containerRef = useRef(null);
  const displayRef = useRef(null);
  const [containerSize, setContainerSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState({ fit: true, scale: 1, x: 0, y: 0 });
  const dragRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  const contentW = output ? output.width / pixelRatio : 0;
  const contentH = output ? output.height / pixelRatio : 0;
  const fitScale = contentW && contentH && containerSize.w
    ? Math.min((containerSize.w - PADDING * 2) / contentW, (containerSize.h - PADDING * 2) / contentH)
    : 1;
  const scale = view.fit ? fitScale : view.scale;
  const tx = view.fit ? 0 : view.x;
  const ty = view.fit ? 0 : view.y;

  // Copy each new render onto the visible canvas
  useLayoutEffect(() => {
    const display = displayRef.current;
    if (!display || !output) return;
    if (display.width !== output.width) display.width = output.width;
    if (display.height !== output.height) display.height = output.height;
    const ctx = display.getContext('2d');
    ctx.clearRect(0, 0, display.width, display.height);
    ctx.drawImage(output, 0, 0);
  }, [output, outputVersion]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setContainerSize({ w: width, h: height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** Zoom to `next`, keeping the point under (clientX, clientY) still. */
  const zoomAt = useCallback((next, clientX, clientY) => {
    const el = containerRef.current;
    setView((v) => {
      const cur = v.fit ? fitScale : v.scale;
      const curX = v.fit ? 0 : v.x;
      const curY = v.fit ? 0 : v.y;
      const s2 = clampScale(next);
      let qx = 0;
      let qy = 0;
      if (el && clientX != null) {
        const r = el.getBoundingClientRect();
        qx = clientX - (r.left + r.width / 2);
        qy = clientY - (r.top + r.height / 2);
      }
      const k = s2 / cur;
      return { fit: false, scale: s2, x: qx - (qx - curX) * k, y: qy - (qy - curY) * k };
    });
  }, [fitScale]);

  useImperativeHandle(ref, () => ({
    zoomIn: () => zoomAt(ZOOM_STEPS.find((s) => s > scale * 1.001) ?? MAX_SCALE),
    zoomOut: () => zoomAt([...ZOOM_STEPS].reverse().find((s) => s < scale / 1.001) ?? MIN_SCALE),
    fit: () => setView((v) => ({ ...v, fit: true })),
    actualSize: () => setView({ fit: false, scale: 1, x: 0, y: 0 }),
    setZoom: (s) => setView({ fit: false, scale: clampScale(s), x: 0, y: 0 }),
  }), [zoomAt, scale]);

  // Wheel: pinch / ctrl / ⌘ zooms, plain scroll pans (needs a non-passive listener)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (!output) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025));
        zoomAt(scale * factor, e.clientX, e.clientY);
      } else {
        setView((v) => ({
          fit: false,
          scale: v.fit ? fitScale : v.scale,
          x: (v.fit ? 0 : v.x) - e.deltaX,
          y: (v.fit ? 0 : v.y) - e.deltaY,
        }));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [output, scale, fitScale, zoomAt]);

  const onPointerDown = (e) => {
    if (!output || isPickingCenter) return;
    if (e.button !== 0 && e.button !== 1) return;
    dragRef.current = { x: e.clientX, y: e.clientY, startX: tx, startY: ty, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 3) return;
    if (!d.moved) { d.moved = true; setDragging(true); }
    setView({ fit: false, scale, x: d.startX + dx, y: d.startY + dy });
  };
  const onPointerUp = () => {
    dragRef.current = null;
    setDragging(false);
  };

  const onClick = (e) => {
    if (!isPickingCenter || !displayRef.current) return;
    const r = displayRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    onPickCenter(x, y);
  };

  const cursor = isPickingCenter ? 'crosshair' : dragging ? 'grabbing' : output ? 'grab' : 'default';

  return (
    <div
      ref={containerRef}
      className="flex-1 min-w-0 relative overflow-hidden select-none"
      style={{ background, cursor, touchAction: 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClick={onClick}
      onDoubleClick={() => !isPickingCenter && setView((v) => ({ ...v, fit: true }))}
    >
      {!output && !busy && emptyHint && (
        <div className="absolute inset-0 flex items-center justify-center text-lg text-dither-muted-mid pointer-events-none">{emptyHint}</div>
      )}
      {output && (
        <div
          className="absolute left-1/2 top-1/2"
          style={{
            width: contentW,
            height: contentH,
            transform: `translate(-50%, -50%) translate(${tx}px, ${ty}px) scale(${scale})`,
            transformOrigin: 'center center',
            willChange: dragging ? 'transform' : undefined,
          }}
        >
          <canvas
            ref={displayRef}
            className="block w-full h-full"
            style={{ imageRendering: pixelated ? 'pixelated' : 'auto' }}
            aria-label="Preview"
          />
          {overlays?.map((url) => (
            <img key={url} src={url} alt="" className="absolute inset-0 w-full h-full object-contain pointer-events-none" />
          ))}
        </div>
      )}
      {busy && (
        <div className="absolute top-3 right-3 w-4 h-4 border-2 border-white/20 border-t-white/70 rounded-full animate-dither-spin pointer-events-none" aria-label="Rendering" />
      )}
      {isPickingCenter && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-md bg-black/70 text-[12px] text-white/90 pointer-events-none">
          Click the image to set the center · Esc to cancel
        </div>
      )}
      <div className="absolute bottom-3 right-3 z-20 flex items-center gap-2" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
        {typeof children === 'function' ? children({ scale, fit: view.fit }) : children}
      </div>
    </div>
  );
});

export default CanvasView;

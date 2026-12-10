import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Plus } from 'lucide-react';

const pill = 'flex items-center gap-0.5 bg-black/60 backdrop-blur-sm rounded-lg p-1';
const btn = 'w-7 h-7 flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 rounded-md transition-colors cursor-pointer bg-transparent border-0 disabled:opacity-30 disabled:cursor-not-allowed';

/** Text field that edits a number and commits on Enter / blur. */
function InlineNumber({ display, editValue, onCommit, width, title }) {
  const [draft, setDraft] = useState(null);
  return (
    <input
      type="text"
      inputMode="decimal"
      title={title}
      value={draft ?? display}
      onFocus={(e) => { setDraft(editValue); requestAnimationFrame(() => e.target.select()); }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { const v = parseFloat(draft); if (Number.isFinite(v) && v > 0) onCommit(v); setDraft(null); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') { setDraft(null); requestAnimationFrame(() => e.target.blur()); }
      }}
      className="text-[11px] text-white/70 text-center font-mono bg-transparent border-0 outline-none focus:text-white focus:bg-white/10 rounded px-0.5"
      style={{ width }}
    />
  );
}

export function FrameControls({ frameCount, frameIndex, playing, onTogglePlay, onStep, onAddFrame }) {
  return (
    <div
      className={pill}
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); const f = e.dataTransfer.files?.[0]; if (f) onAddFrame(f); }}
    >
      {frameCount > 1 && (
        <>
          <button type="button" className={btn} onClick={onTogglePlay} title={playing ? 'Pause (Space)' : 'Play (Space)'}>
            {playing ? <Pause size={13} /> : <Play size={13} />}
          </button>
          <button type="button" className={btn} onClick={() => onStep(-1)} title="Previous frame (←)"><ChevronLeft size={14} /></button>
          <span className="text-[11px] text-white/60 font-mono px-1 select-none tabular-nums">{frameIndex + 1} / {frameCount}</span>
          <button type="button" className={btn} onClick={() => onStep(1)} title="Next frame (→)"><ChevronRight size={14} /></button>
        </>
      )}
      <label className={`${btn} relative`} title="Add a frame (or drop an image here)">
        <input
          type="file"
          accept="image/*"
          className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
          onChange={(e) => { if (e.target.files?.[0]) { onAddFrame(e.target.files[0]); e.target.value = ''; } }}
        />
        <Plus size={13} />
      </label>
    </div>
  );
}

export function ZoomControls({ scale, fit, onZoomIn, onZoomOut, onFit, onActual, onSetZoom }) {
  const pct = `${+(scale * 100).toPrecision(3)}%`;
  return (
    <div className={pill}>
      <button type="button" onClick={onZoomOut} className={`${btn} text-base leading-none`} title="Zoom out (−)">−</button>
      <InlineNumber display={pct} editValue={String(+(scale * 100).toPrecision(3))} onCommit={(v) => onSetZoom(v / 100)} width={46} title="Zoom (%)" />
      <button type="button" onClick={onZoomIn} className={`${btn} text-base leading-none`} title="Zoom in (+)">+</button>
      <div className="w-px h-4 bg-white/20 mx-1" />
      <button
        type="button"
        onClick={onFit}
        className={`px-2 h-7 text-[11px] rounded-md transition-colors cursor-pointer border-0 ${fit ? 'text-white bg-white/15' : 'text-white/60 hover:text-white hover:bg-white/10 bg-transparent'}`}
        title="Fit to window (0)"
      >
        Fit
      </button>
      <button type="button" onClick={onActual} className="px-2 h-7 text-[11px] text-white/60 hover:text-white hover:bg-white/10 rounded-md transition-colors cursor-pointer bg-transparent border-0" title="Actual size (1)">
        1×
      </button>
    </div>
  );
}

export function LineWidthControl({ value, onChange }) {
  return (
    <div className={pill} title="Line width">
      <svg width="13" height="13" viewBox="0 0 13 13" fill="none" className="text-white/50 flex-shrink-0 ml-1" aria-hidden>
        <line x1="1" y1="6.5" x2="12" y2="6.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      <InlineNumber display={String(value)} editValue={String(value)} onCommit={(v) => onChange(Math.round(v * 10) / 10)} width={32} title="Line width" />
    </div>
  );
}

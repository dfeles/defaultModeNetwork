import React, { useEffect, useRef, useState } from 'react';
import { Zap } from 'lucide-react';
import Slider from '../../../shared/ui/Slider';
import { useClickOutside } from '../../../shared/ui/controls';
import { useDither } from '../DitherContext';
import { DEFAULT_SETTINGS } from '../settings';

const MODES = [
  { id: 'linear', icon: '→', label: 'Linear' },
  { id: 'pingpong', icon: '⇄', label: 'Loop' },
  { id: 'random', icon: '⚄', label: 'Random' },
];

const numInput =
  'w-full px-2 py-1 text-[11px] text-dither-text bg-[#111] border border-dither-border-active rounded outline-none focus:border-yellow-400/60';

/** Start/end popover for animating a value across GIF frames. */
function AnimPopover({ value, min, max, cfg, onChange, onSetEnd, onClear, onClose }) {
  const hasEnd = cfg !== null;
  const committedMode = cfg?.mode ?? 'linear';
  const [mode, setMode] = useState(committedMode);
  const [draftStart, setDraftStart] = useState(String(value));
  const [draftEnd, setDraftEnd] = useState(String(hasEnd ? cfg.end : value));

  const commitStart = () => {
    const v = parseFloat(draftStart);
    if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)));
  };
  const commitEnd = (modeOverride) => {
    const m = modeOverride ?? mode;
    if (m === 'random') { onSetEnd({ mode: 'random', end: max }); onClose(); return; }
    const endV = parseFloat(draftEnd);
    const startV = parseFloat(draftStart);
    if (!Number.isFinite(endV)) return;
    if (endV === (Number.isFinite(startV) ? startV : value)) onClear();
    else onSetEnd({ mode: m, end: endV });
  };

  return (
    <div className="absolute right-0 top-6 z-50 bg-[#1c1c1c] border border-dither-border-light rounded-lg p-3 shadow-2xl flex flex-col gap-3 w-56">
      <div className="flex flex-col gap-1.5">
        <span className="text-[10px] text-dither-muted uppercase tracking-wider">Mode</span>
        <div className="flex gap-1">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`flex-1 py-1.5 text-[10px] rounded cursor-pointer border transition-colors flex flex-col items-center gap-0.5 ${
                mode === m.id
                  ? 'bg-yellow-400/15 border-yellow-400/40 text-yellow-300'
                  : 'bg-transparent border-dither-border text-dither-muted hover:border-dither-border-light hover:text-dither-muted-light'
              }`}
            >
              <span className="text-[12px]">{m.icon}</span>
              <span>{m.label}</span>
            </button>
          ))}
        </div>
      </div>
      {mode === 'random' ? (
        <>
          <p className="text-[10px] text-dither-muted leading-relaxed">
            Each frame picks a random value between <span className="text-dither-muted-light">{value}</span> and{' '}
            <span className="text-dither-muted-light">{max}</span>.
          </p>
          <button
            type="button"
            onClick={() => commitEnd('random')}
            className="py-1.5 text-[11px] bg-yellow-400/15 border border-yellow-400/40 text-yellow-300 rounded cursor-pointer hover:bg-yellow-400/25 transition-colors"
          >
            {hasEnd && committedMode === 'random' ? 'Active' : 'Enable'}
          </button>
        </>
      ) : (
        <div className="flex gap-2">
          <label className="flex flex-col gap-1 flex-1 min-w-0">
            <span className="text-[10px] text-dither-muted uppercase tracking-wider">First frame</span>
            <input
              type="number"
              value={draftStart}
              onChange={(e) => setDraftStart(e.target.value)}
              onBlur={commitStart}
              onKeyDown={(e) => { if (e.key === 'Enter') commitStart(); if (e.key === 'Escape') onClose(); }}
              className={numInput}
            />
          </label>
          <label className="flex flex-col gap-1 flex-1 min-w-0">
            <span className="text-[10px] text-dither-muted uppercase tracking-wider">Last frame</span>
            <input
              type="number"
              value={draftEnd}
              onChange={(e) => setDraftEnd(e.target.value)}
              onBlur={() => commitEnd()}
              onKeyDown={(e) => { if (e.key === 'Enter') { commitEnd(); onClose(); } if (e.key === 'Escape') onClose(); }}
              className={numInput}
              autoFocus
            />
          </label>
        </div>
      )}
      {hasEnd && (
        <button
          type="button"
          onClick={() => { onClear(); onClose(); }}
          className="text-[10px] text-dither-muted hover:text-red-400 cursor-pointer bg-transparent border-0 p-0 text-left transition-colors"
        >
          × Clear animation
        </button>
      )}
    </div>
  );
}

/**
 * Slider bound to a Dither setting. When a GIF is loaded it can also be
 * animated across frames (the ⚡ button).
 */
export default function SettingSlider({ k, label, min, max, step = 1, unit = '', round = false, animatable = true }) {
  const { settings, set, animated, setAnimated, clearAnimated, showAnim } = useDither();
  const [open, setOpen] = useState(false);
  const popoverRef = useRef(null);
  const btnRef = useRef(null);
  useClickOutside(open, [popoverRef, btnRef], () => setOpen(false));
  useEffect(() => { if (!showAnim) setOpen(false); }, [showAnim]);

  const value = settings[k];
  const onChange = (v) => set(k, round ? Math.round(v) : v);
  const raw = animated[k];
  const cfg = raw != null ? (typeof raw === 'object' ? raw : { mode: 'linear', end: raw }) : null;
  const canAnimate = showAnim && animatable;

  return (
    <div className="group/anim relative">
      <Slider
        value={value}
        onChange={onChange}
        min={min}
        max={max}
        step={step}
        label={label}
        unit={unit}
        disabled={canAnimate && cfg !== null}
        defaultValue={DEFAULT_SETTINGS[k]}
      />
      {canAnimate && (
        <button
          ref={btnRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={`absolute right-0 top-0 w-5 h-5 flex items-center justify-center rounded transition-all cursor-pointer border-0 p-0 bg-transparent ${
            cfg ? 'opacity-100 text-yellow-400' : 'opacity-0 group-hover/anim:opacity-60 focus:opacity-60 text-white/60'
          }`}
          title="Animate across GIF frames"
          aria-label={`Animate ${label} across frames`}
        >
          <Zap size={11} fill={cfg ? 'currentColor' : 'none'} strokeWidth={cfg ? 0 : 2} />
        </button>
      )}
      {canAnimate && open && (
        <div ref={popoverRef}>
          <AnimPopover
            value={value}
            min={min}
            max={max}
            cfg={cfg}
            onChange={onChange}
            onSetEnd={(c) => setAnimated(k, c)}
            onClear={() => clearAnimated(k)}
            onClose={() => setOpen(false)}
          />
        </div>
      )}
    </div>
  );
}

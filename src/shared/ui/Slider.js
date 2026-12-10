import React, { useEffect, useRef, useState } from 'react';

const formatValue = (v) => (Number.isFinite(v) ? +v.toFixed(3) : v);

/**
 * Range slider with a label and a value you can click to type into.
 * Double-click the label to reset to `defaultValue`.
 */
export default function Slider({ value, onChange, min, max, step = 1, label, unit = '', disabled = false, defaultValue }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef(null);
  const skipBlurRef = useRef(false);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const commit = () => {
    const next = parseFloat(draft);
    if (Number.isFinite(next)) onChange(next);
    setEditing(false);
  };

  const canReset = defaultValue !== undefined && value !== defaultValue && !disabled;
  const sliderValue = Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

  return (
    <div className={`flex flex-col gap-1 ${disabled ? 'opacity-40 pointer-events-none select-none' : ''}`}>
      <div className="flex items-center min-h-[18px] pr-5">
        <span
          className={`text-xs text-dither-muted-light select-none ${canReset ? 'cursor-pointer' : ''}`}
          onDoubleClick={canReset ? () => onChange(defaultValue) : undefined}
          title={canReset ? `Double-click to reset to ${defaultValue}${unit}` : undefined}
        >
          {label}
        </span>
        {editing ? (
          <span className="ml-1.5 inline-flex items-center gap-1">
            <input
              ref={inputRef}
              type="number"
              step="any"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => {
                if (skipBlurRef.current) { skipBlurRef.current = false; return; }
                commit();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); commit(); }
                else if (e.key === 'Escape') { e.preventDefault(); skipBlurRef.current = true; setEditing(false); }
              }}
              className="w-[70px] px-1 py-0.5 text-[11px] text-dither-text bg-[#111] border border-dither-border-active rounded outline-none"
            />
            {unit && <span className="text-[11px] text-dither-muted">{unit}</span>}
          </span>
        ) : (
          <button
            type="button"
            className="bg-transparent border-0 p-0 cursor-text"
            onClick={() => { setDraft(String(formatValue(value))); setEditing(true); }}
            title="Click to type a value"
          >
            <span className="text-[11px] text-dither-muted ml-1.5 font-mono tabular-nums">{formatValue(value)}{unit}</span>
          </button>
        )}
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={sliderValue}
        aria-label={label}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full h-1.5 accent-dither-muted cursor-pointer"
      />
    </div>
  );
}

import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';

export function Section({ title, children, defaultOpen = true, right }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-dither-border">
      <div className="flex items-center justify-between px-4 py-2.5">
        <button
          type="button"
          className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-dither-muted-light hover:text-dither-text bg-transparent border-none p-0 cursor-pointer"
          onClick={() => setOpen((v) => !v)}
        >
          <ChevronDown size={12} className={`transition-transform ${open ? '' : '-rotate-90'}`} />
          {title}
        </button>
        {right}
      </div>
      {open && <div className="px-4 pb-3 flex flex-col gap-2">{children}</div>}
    </div>
  );
}

export function Slider({ label, value, min, max, step = 0.01, onChange, hint }) {
  const decimals = step >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(step)));
  return (
    <label className="grid grid-cols-[96px_1fr_52px] items-center gap-2 text-xs text-dither-muted-mid" title={hint}>
      <span className="truncate">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-white"
      />
      <input
        type="number"
        step={step}
        value={Number(value).toFixed(decimals)}
        onChange={(e) => {
          const v = parseFloat(e.target.value);
          if (!Number.isNaN(v)) onChange(v);
        }}
        className="w-full bg-dither-panel border border-dither-border rounded px-1 py-0.5 text-right text-dither-text text-xs"
      />
    </label>
  );
}

export function Select({ label, value, options, onChange }) {
  return (
    <label className="grid grid-cols-[96px_1fr] items-center gap-2 text-xs text-dither-muted-mid">
      <span>{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-dither-panel border border-dither-border rounded px-1.5 py-1 text-dither-text text-xs"
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Toggle({ label, value, onChange }) {
  return (
    <label className="flex items-center gap-2 text-xs text-dither-muted-mid cursor-pointer select-none">
      <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} className="accent-white" />
      {label}
    </label>
  );
}

export function Button({ children, onClick, primary, title, disabled }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      disabled={disabled}
      className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded text-xs cursor-pointer border transition-colors disabled:opacity-40 ${
        primary
          ? 'bg-white text-black border-white hover:bg-dither-text'
          : 'bg-transparent text-dither-text border-dither-border-active hover:border-dither-border-light'
      }`}
    >
      {children}
    </button>
  );
}

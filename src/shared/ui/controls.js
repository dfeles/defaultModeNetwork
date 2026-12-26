// Small, unstyled-logic UI building blocks shared by the apps (Tailwind classes,
// dark theme from tailwind.config.js).
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

const cx = (...parts) => parts.filter(Boolean).join(' ');

export const inputClass =
  'px-2 py-1 text-[11px] text-dither-text bg-[#111] border border-dither-border rounded outline-none focus:border-dither-border-light';

export function Label({ children, htmlFor, className }) {
  return (
    <label htmlFor={htmlFor} className={cx('text-xs text-dither-muted-light', className)}>
      {children}
    </label>
  );
}

/** Small uppercase heading inside a panel. */
export function SubHeading({ children }) {
  return (
    <div className="text-[11px] font-semibold uppercase tracking-wider text-dither-muted-mid mt-2 -mb-0.5">
      {children}
    </div>
  );
}

/**
 * A titled block in a sidebar. With `collapsible`, clicking the title folds it.
 */
export function Section({ title, actions, children, collapsible = false, open = true, onToggle, className }) {
  const header = (
    <div className="flex items-center justify-between min-h-[22px]">
      {collapsible ? (
        <button
          type="button"
          className="flex items-center gap-1 bg-transparent border-0 p-0 text-xs font-semibold uppercase tracking-wider text-dither-muted-mid cursor-pointer hover:text-dither-muted-light"
          onClick={onToggle}
          aria-expanded={open}
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {title}
        </button>
      ) : (
        <span className="text-xs font-semibold uppercase tracking-wider text-dither-muted-mid">{title}</span>
      )}
      {actions && <div className="flex items-center gap-1">{actions}</div>}
    </div>
  );
  return (
    <section className={cx('flex flex-col gap-2.5', className)}>
      {header}
      {open && children}
    </section>
  );
}

export function IconButton({ title, onClick, children, className, disabled, active }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={disabled}
      className={cx(
        'w-[22px] h-[22px] p-0 flex items-center justify-center bg-transparent border rounded text-sm cursor-pointer flex-shrink-0 transition-colors disabled:opacity-30 disabled:cursor-not-allowed',
        active
          ? 'border-dither-border-light text-dither-text bg-white/[0.08]'
          : 'border-dither-border-hover text-dither-muted hover:bg-[#222] hover:border-dither-border-light hover:text-dither-text',
        className
      )}
    >
      {children}
    </button>
  );
}

/** On/Off switch with a label on the left. */
export function Toggle({ label, checked, onChange, title, disabled }) {
  return (
    <div className={cx('flex items-center justify-between gap-2', disabled && 'opacity-40')}>
      <span className="text-xs text-dither-muted-light">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={!!checked}
        aria-label={label}
        title={title}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          'relative w-8 h-[18px] rounded-full border transition-colors cursor-pointer flex-shrink-0 disabled:cursor-not-allowed',
          checked ? 'bg-dither-text/90 border-dither-text/90' : 'bg-dither-panel border-dither-border-light'
        )}
      >
        <span
          className={cx(
            'absolute top-[2px] w-3 h-3 rounded-full transition-all',
            checked ? 'left-[16px] bg-dither-bg' : 'left-[2px] bg-dither-muted'
          )}
        />
      </button>
    </div>
  );
}

/** Row of mutually exclusive buttons. options: [{ value, label, title? }] */
export function Segmented({ value, onChange, options, size = 'sm', className }) {
  return (
    <div className={cx('flex rounded-md border border-dither-border-hover overflow-hidden', className)} role="radiogroup">
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cx(
            'flex-1 cursor-pointer transition-colors border-0',
            size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-[13px]',
            i > 0 && 'border-l border-dither-border-hover',
            value === o.value ? 'bg-[#2a2a2a] text-dither-text' : 'bg-dither-panel text-dither-muted-mid hover:text-dither-muted-light'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Select({ label, value, onChange, options, title }) {
  return (
    <div className="flex flex-col gap-1">
      {label && <Label>{label}</Label>}
      <select
        value={value}
        title={title}
        onChange={(e) => onChange(e.target.value)}
        className="w-full py-1.5 px-2 text-[13px] bg-dither-panel border border-dither-border-hover rounded-md text-dither-text cursor-pointer outline-none focus:border-dither-border-light"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  );
}

export function Button({ children, onClick, disabled, title, variant = 'secondary', className }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cx(
        'flex items-center justify-center gap-2 px-4 text-[13px] font-medium border rounded-lg cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed',
        variant === 'primary'
          ? 'py-2.5 bg-dither-text text-dither-bg border-dither-text hover:bg-white'
          : variant === 'active'
            ? 'py-2 bg-[#252525] text-dither-text border-dither-border-light'
            : 'py-2 bg-dither-panel text-dither-muted-light border-dither-border-active hover:bg-dither-border-hover hover:text-dither-text',
        className
      )}
    >
      {children}
    </button>
  );
}

/** A few preset color swatches plus a free color picker. */
export function ColorSwatches({ value, onChange, presets, label }) {
  return (
    <div className="flex items-center gap-1.5">
      {presets.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          style={{ background: c }}
          className={cx(
            'w-7 h-7 rounded border-2 cursor-pointer flex-shrink-0',
            value?.toLowerCase() === c ? 'border-dither-muted-light' : 'border-dither-border'
          )}
          title={c}
          aria-label={`${label || 'Color'} ${c}`}
        />
      ))}
      <input
        type="color"
        value={value || '#000000'}
        onChange={(e) => onChange(e.target.value)}
        className="w-7 h-7 p-0 border border-dither-border rounded cursor-pointer bg-dither-panel flex-shrink-0"
        title={`Custom ${label ? label.toLowerCase() : 'color'}`}
      />
      <span className="text-[11px] text-dither-muted font-mono">{value}</span>
    </div>
  );
}

/** Number input that only commits on blur / Enter, so typing "1" on the way to "12" doesn't re-render. */
export function NumberInput({ value, onChange, min, max, step = 1, className, title, disabled, integer = true }) {
  const [draft, setDraft] = useState(null);
  const commit = () => {
    if (draft === null) return;
    let v = integer ? parseInt(draft, 10) : parseFloat(draft);
    if (Number.isFinite(v)) {
      if (min != null) v = Math.max(min, v);
      if (max != null) v = Math.min(max, v);
      onChange(v);
    }
    setDraft(null);
  };
  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      title={title}
      disabled={disabled}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur(); }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const delta = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
          let v = Number(value) + delta;
          if (min != null) v = Math.max(min, v);
          if (max != null) v = Math.min(max, v);
          setDraft(null);
          onChange(v);
        }
      }}
      className={cx(inputClass, 'w-14 text-right disabled:opacity-30', className)}
    />
  );
}

/** Close a popover when clicking outside of the given refs. */
export function useClickOutside(open, refs, onClose) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const handler = (e) => {
      if (refs.every((r) => !r.current?.contains(e.target))) onCloseRef.current();
    };
    document.addEventListener('pointerdown', handler, true);
    return () => document.removeEventListener('pointerdown', handler, true);
  }, [open]);
}

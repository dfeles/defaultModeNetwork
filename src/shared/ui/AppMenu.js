import React, { useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { APPS, useNavigation } from '../navigation';
import { useClickOutside } from './controls';

/** The current app's name, opening a menu with all the apps. */
export default function AppMenu() {
  const { app, openApp } = useNavigation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  useClickOutside(open, [rootRef], () => setOpen(false));

  const onKeyDown = (e) => {
    if (!open) return;
    e.stopPropagation(); // keep the app's own shortcuts out of the menu
    if (e.key === 'Escape') {
      setOpen(false);
      buttonRef.current.focus();
    }
  };

  const onPick = (e, next) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // new tab or window
    e.preventDefault();
    setOpen(false);
    openApp(next);
  };

  return (
    <nav ref={rootRef} className="relative flex-shrink-0" aria-label="Apps" onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        title="Switch app"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1 p-0 border-0 bg-transparent text-inherit cursor-pointer whitespace-nowrap hover:opacity-70 transition-opacity"
      >
        <span className="text-[15px] font-semibold tracking-wide">{app.name}</span>
        <ChevronDown size={14} aria-hidden />
      </button>
      {open && (
        <div className="absolute left-0 top-full mt-2 z-[200] w-44 p-1 flex flex-col bg-[#1a1a1a] border border-dither-border-light rounded-lg shadow-2xl">
          {APPS.map((a) => (
            <a
              key={a.id}
              href={`/${a.page}`}
              aria-current={a.id === app.id ? 'page' : undefined}
              onClick={(e) => onPick(e, a)}
              className={`px-2.5 py-1.5 rounded text-[13px] no-underline hover:bg-white/[0.06] hover:text-dither-text ${
                a.id === app.id ? 'bg-white/[0.08] text-dither-text' : 'text-dither-muted-light'
              }`}
            >
              {a.name}
            </a>
          ))}
        </div>
      )}
    </nav>
  );
}

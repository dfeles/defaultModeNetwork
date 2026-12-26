import React from 'react';

export const APPS = [
  { id: 'dither', name: 'Dither', href: '/dither.html' },
  { id: 'svg', name: 'SVG Creator', href: '/app.html' },
  { id: 'gameoflife', name: 'Game of Life', href: '/game-of-life.html' },
  { id: 'terrain', name: 'Terrain', href: '/terrain.html' },
  { id: 'canvas', name: 'Canvas', href: '/canvas.html' },
  { id: 'murmuration', name: 'Murmuration', href: '/murmuration.html' },
];

/** The ∀ mark linking back to the landing page. */
export function HomeLink({ className = '' }) {
  return (
    <a
      href="/"
      className={`flex items-center text-white no-underline hover:opacity-70 transition-opacity ${className}`}
      title="defaultmodenetwork.cc"
      aria-label="Back to defaultmodenetwork.cc"
    >
      {/* Upside-down A (∀), drawn as thin strokes */}
      <svg width="11" height="12.5" viewBox="0 0 16 18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="butt" strokeLinejoin="miter" style={{ overflow: 'visible' }} aria-hidden="true">
        <path d="M1 1 L8 17 L15 1" />
        <path d="M3.6 7 H12.4" />
      </svg>
    </a>
  );
}

/**
 * Shared top bar: ∀ home link, the app's title, optional tabs in the middle and
 * actions on the right.
 */
export default function AppHeader({ title, tabs, activeTab, onTabChange, children }) {
  return (
    <header className="h-12 px-4 border-b border-dither-border flex-shrink-0 flex items-center gap-4 bg-dither-bg text-dither-text">
      <HomeLink />
      <span className="text-[15px] font-semibold tracking-wide">{title}</span>
      {tabs && (
        <nav className="flex items-center gap-1 ml-2" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              onClick={() => onTabChange(t.id)}
              title={t.title}
              className={`px-3 py-1 text-[13px] rounded-md border-0 cursor-pointer transition-colors ${
                activeTab === t.id ? 'bg-white/[0.08] text-dither-text' : 'bg-transparent text-dither-muted-mid hover:text-dither-text'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      )}
      <div className="ml-auto flex items-center gap-2">{children}</div>
    </header>
  );
}

import React, { Component, Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { APPS, ActiveContext, NavigationContext, appAt } from './shared/navigation';
import AppHeader from './shared/ui/AppHeader';

// Each app is its own chunk, downloaded when you first open it.
const VIEWS = Object.fromEntries(APPS.map(({ id }) => [id, lazy(() => import(`./apps/${id}/App.js`))]));

const DevOverlay = process.env.NODE_ENV === 'development'
  ? lazy(() => import('mindone').then((m) => ({ default: m.DevOverlay })))
  : null;

/** Keeps the header usable when an app crashes or fails to download. */
class AppBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="h-screen flex flex-col bg-dither-bg text-dither-text">
        <AppHeader />
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-sm">
          <p>{this.props.name} stopped working.</p>
          <button
            type="button"
            className="px-3 py-1.5 rounded-md border border-dither-border-light bg-transparent text-dither-text cursor-pointer hover:bg-white/[0.06]"
            onClick={() => window.location.reload()}
          >
            Reload
          </button>
        </div>
      </div>
    );
  }
}

/** All apps in one page: shows the app that matches the address. */
export default function App() {
  const [app, setApp] = useState(() => appAt(window.location.pathname));
  const [visited, setVisited] = useState([app.id]);

  const show = useCallback((next) => {
    setApp(next);
    setVisited((ids) => (ids.includes(next.id) ? ids : [...ids, next.id]));
  }, []);

  const openApp = useCallback((next) => {
    if (next.id === appAt(window.location.pathname).id) return;
    window.history.pushState(null, '', `/${next.page}`);
    show(next);
  }, [show]);

  useEffect(() => {
    const onPopState = () => show(appAt(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [show]);

  useEffect(() => {
    document.title = `${app.name} | Default Mode Network`;
  }, [app]);

  const navigation = useMemo(() => ({ app, openApp }), [app, openApp]);
  const mounted = APPS.filter(({ id, keepAlive }) => id === app.id || (keepAlive && visited.includes(id)));

  return (
    <NavigationContext.Provider value={navigation}>
      {mounted.map(({ id, name }) => {
        const View = VIEWS[id];
        const active = id === app.id;
        return (
          <div key={id} hidden={!active}>
            <ActiveContext.Provider value={active}>
              <AppBoundary name={name}>
                <Suspense fallback={null}>
                  <View />
                </Suspense>
              </AppBoundary>
            </ActiveContext.Provider>
          </div>
        );
      })}
      {DevOverlay && app.devOverlay && (
        <Suspense fallback={null}>
          <DevOverlay />
        </Suspense>
      )}
    </NavigationContext.Provider>
  );
}

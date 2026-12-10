import React, { Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import './styles/index.css';

const isDev = process.env.NODE_ENV === 'development';

// Dev-only helpers (component inspector, react-grab). They are loaded lazily so
// they never end up in a production bundle.
const DevOverlay = isDev
  ? React.lazy(() => import('mindone').then((m) => ({ default: m.DevOverlay })))
  : null;

/** Mount an app into #root. Shared by every app entry point. */
export default function mountApp(App, { devOverlay = false } = {}) {
  const root = ReactDOM.createRoot(document.getElementById('root'));
  root.render(
    <React.StrictMode>
      <App />
      {devOverlay && DevOverlay && (
        <Suspense fallback={null}>
          <DevOverlay />
        </Suspense>
      )}
    </React.StrictMode>
  );
  if (isDev) import('react-grab');
}

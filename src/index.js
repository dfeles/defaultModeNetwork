// Create React App insists on src/index.js existing. The real entry points live
// in src/apps/<app>/index.js and are wired up in craco.config.js; this file just
// falls back to the Dither app.
import './apps/dither';

const path = require('path');

// Every app this repo ships. `pnpm build` (APP_NAME=all) builds all of them
// into one output folder; `pnpm start:<name>` runs one app in dev.
const APPS = {
  dither: {
    entry: 'src/apps/dither/index.js',
    template: 'public/dither.html',
    filename: 'dither.html',
  },
  gameoflife: {
    entry: 'src/apps/game-of-life/index.js',
    template: 'public/game-of-life.html',
    filename: 'game-of-life.html',
  },
  terrain: {
    entry: 'src/apps/terrain/index.js',
    template: 'public/terrain.html',
    filename: 'terrain.html',
  },
  canvas: {
    entry: 'src/apps/canvas/index.js',
    template: 'public/canvas.html',
    filename: 'canvas.html',
  },
  murmuration: {
    entry: 'src/apps/murmuration/index.js',
    template: 'public/murmuration.html',
    filename: 'murmuration.html',
  },
  app: {
    entry: 'src/apps/svg-creator/index.js',
    template: 'public/app.html',
    filename: 'app.html',
  },
};

const findPlugin = (webpackConfig, name) =>
  webpackConfig.plugins.find(
    (plugin) => plugin.constructor && plugin.constructor.name === name
  );

// Build all apps in a single webpack run: one entry chunk and one HTML page
// per app, plus the static landing page (public/index.html) at the site root.
const configureAllApps = (webpackConfig) => {
  const HtmlWebpackPlugin = findPlugin(webpackConfig, 'HtmlWebpackPlugin');
  if (!HtmlWebpackPlugin) {
    throw new Error('craco: HtmlWebpackPlugin not found, cannot build all apps');
  }
  const HtmlPluginClass = HtmlWebpackPlugin.constructor;
  const baseOptions = HtmlWebpackPlugin.userOptions || HtmlWebpackPlugin.options;

  webpackConfig.entry = Object.fromEntries(
    Object.entries(APPS).map(([name, app]) => [name, path.resolve(__dirname, app.entry)])
  );

  // Landing page: CRA's default plugin already points at public/index.html.
  // Keep it, but don't inject any app bundle into it.
  HtmlWebpackPlugin.userOptions = { ...baseOptions, inject: false, chunks: [] };
  HtmlWebpackPlugin.options = { ...HtmlWebpackPlugin.options, inject: false, chunks: [] };

  Object.entries(APPS).forEach(([name, app]) => {
    webpackConfig.plugins.push(
      new HtmlPluginClass({
        ...baseOptions,
        template: path.resolve(__dirname, app.template),
        filename: app.filename,
        chunks: [name],
      })
    );
  });

  // Share React, three.js etc. between the apps so a visitor who opens a
  // second app only downloads that app's own code.
  webpackConfig.optimization.splitChunks = { chunks: 'all' };

  // CRA's asset manifest assumes a single entry named "main".
  const ManifestPlugin = findPlugin(webpackConfig, 'WebpackManifestPlugin');
  if (ManifestPlugin) {
    ManifestPlugin.options.generate = (seed, files, entrypoints) => {
      const manifestFiles = files.reduce((manifest, file) => {
        manifest[file.name] = file.path;
        return manifest;
      }, seed);
      const entrypointFiles = Object.fromEntries(
        Object.entries(entrypoints).map(([name, chunkFiles]) => [
          name,
          chunkFiles.filter((fileName) => !fileName.endsWith('.map')),
        ])
      );
      return { files: manifestFiles, entrypoints: entrypointFiles };
    };
  }
};

// Build or serve a single app (dev server, or a one-off build).
const configureSingleApp = (webpackConfig, appName) => {
  const app = APPS[appName] || APPS.app;
  webpackConfig.entry = path.resolve(__dirname, app.entry);

  const HtmlWebpackPlugin = findPlugin(webpackConfig, 'HtmlWebpackPlugin');
  if (HtmlWebpackPlugin) {
    HtmlWebpackPlugin.options.template = path.resolve(__dirname, app.template);
    // In dev the app is served at "/" so it opens directly.
    HtmlWebpackPlugin.options.filename =
      process.env.NODE_ENV === 'production' ? app.filename : 'index.html';
  }
};

module.exports = {
  webpack: {
    configure: (webpackConfig) => {
      const appName = process.env.APP_NAME || 'all';
      const outputDir = process.env.OUTPUT_DIR || 'build';

      // Set output path if custom directory specified
      if (outputDir !== 'build') {
        webpackConfig.output.path = path.resolve(__dirname, outputDir);
      }

      if (appName === 'all') {
        configureAllApps(webpackConfig);
      } else {
        configureSingleApp(webpackConfig, appName);
      }

      // Suppress source map warnings for third-party packages
      webpackConfig.ignoreWarnings = [
        /Failed to parse source map/,
        /ENOENT: no such file or directory/
      ];

      return webpackConfig;
    },
  },
};

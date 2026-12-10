const path = require('path');
const fs = require('fs');

// Every app this repo ships. `pnpm build` (APP_NAME=all) builds all of them
// into one output folder; `pnpm start:<name>` runs one app in dev.
const APPS = {
  dither: {
    entry: 'src/index-dither.js',
    template: 'public/dither.html',
    filename: 'dither.html',
  },
  gameoflife: {
    entry: 'src/index-gameOfLife.js',
    template: 'public/game-of-life.html',
    filename: 'game-of-life.html',
  },
  app: {
    entry: 'src/index.js',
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

      // Include mindone package from node_modules for JSX transpilation
      // (mindone publishes JSX source files, so webpack needs to transpile them)
      const oneOfRule = webpackConfig.module.rules.find(rule => rule.oneOf);

      if (oneOfRule) {
        const babelLoaderRule = oneOfRule.oneOf.find(
          rule => rule.test && (rule.test.toString().includes('jsx') || rule.test.toString().includes('js'))
        );

        if (babelLoaderRule) {
          const mindonePath = path.resolve(__dirname, 'node_modules/mindone/src');

          // Only add if mindone is installed in node_modules
          if (fs.existsSync(mindonePath)) {
            if (babelLoaderRule.include) {
              if (Array.isArray(babelLoaderRule.include)) {
                if (!babelLoaderRule.include.includes(mindonePath)) {
                  babelLoaderRule.include.push(mindonePath);
                }
              } else {
                babelLoaderRule.include = [babelLoaderRule.include, mindonePath];
              }
            } else {
              babelLoaderRule.include = [
                path.resolve(__dirname, 'src'),
                mindonePath
              ];
            }
          }
        }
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

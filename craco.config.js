const path = require('path');
const APPS = require('./src/apps/apps.json');

const findPlugin = (webpackConfig, name) =>
  webpackConfig.plugins.find((plugin) => plugin.constructor && plugin.constructor.name === name);

// All apps share one bundle (src/index.js), but each keeps its own page, so
// links like /terrain.html work and have the right title. The landing page
// (public/index.html) stays static.
const addAppPages = (webpackConfig) => {
  const landing = findPlugin(webpackConfig, 'HtmlWebpackPlugin');
  if (!landing) throw new Error('craco: HtmlWebpackPlugin not found, cannot build the app pages');
  const HtmlWebpackPlugin = landing.constructor;
  const options = landing.userOptions || landing.options;

  landing.userOptions = { ...options, inject: false, chunks: [] };
  landing.options = { ...landing.options, inject: false, chunks: [] };

  APPS.forEach(({ name, page, description }) => {
    webpackConfig.plugins.push(
      new HtmlWebpackPlugin({
        ...options,
        template: path.resolve(__dirname, 'src/page.html'),
        filename: page,
        title: `${name} | Default Mode Network`,
        description: `${description} - Default Mode Network`,
      })
    );
  });
};

module.exports = {
  webpack: {
    configure: (webpackConfig) => {
      if (process.env.OUTPUT_DIR) {
        webpackConfig.output.path = path.resolve(__dirname, process.env.OUTPUT_DIR);
      }

      addAppPages(webpackConfig);

      // Suppress source map warnings for third-party packages
      webpackConfig.ignoreWarnings = [
        /Failed to parse source map/,
        /ENOENT: no such file or directory/
      ];

      return webpackConfig;
    },
  },
};

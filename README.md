# Default Mode Network

**defaultModeNetwork.cc** is an initiative of open source creative tools, in a world where there is no intellectual property, just a common creative.

This repository holds three browser apps that share one React codebase. Each app has its own entry point and HTML template, and you pick which one to run or build with the `APP_NAME` environment variable.

| App | `APP_NAME` | Source | Entry | Dev template | Production output |
| --- | --- | --- | --- | --- | --- |
| Dither | `dither` (default) | `src/AppDither.js` | `src/index-dither.js` | `public/dither.html` | `build/index.html` |
| Game of Life | `gameoflife` | `src/AppGameOfLife.js` | `src/index-gameOfLife.js` | `public/game-of-life.html` | `build/game-of-life.html` |
| SVG Creator (STL/image to SVG) | anything else, e.g. `stl` | `src/App.js` | `src/index.js` | `public/app.html` | `build/app.html` |

The switch lives in `craco.config.js`.

## The apps

### Dither (`src/AppDither.js`)

An image dithering and generative art tool with two pages, **Dither** and **Animate**.

- **Input**: drop or pick any image, including animated GIFs (frames are decoded, played back and exported).
- **Dithering**: WebGL-accelerated error diffusion and ordered dithering (Floyd-Steinberg, Atkinson, Jarvis-Judice-Ninke, Stucki, Burkes, Sierra, Sierra Lite, Two-Row Sierra, Ordered/Bayer), with resolution, threshold, contrast, brightness and levels controls.
- **Color**: custom or rainbow palettes, background removal and foreground keep thresholds, accent colors.
- **Generative layer**: turns the image into plotter-style vector drawings: lines, circles, particles (flocking simulation), topographic contours, a single spiral or many spirals, with noise, Perlin and sine distortion, masking, rotation and a seed.
- **Animate page**: lay out frames in a grid with padding and margins, and add corner labels set in Hershey single-stroke fonts.
- **Export**: PNG, or SVG (one per frame for GIFs), with an optional transparent, stroke-only mode for pen plotters.
- **Persistence**: settings and named presets are saved in `localStorage`.

### Game of Life (`src/AppGameOfLife.js`)

Cellular automata seeded from an image. Load an image, and its pixels become the starting grid.

- **Rules**: Conway's Game of Life (B3/S23), Seeds, HighLife, Amoeba, Life without Death and Slow Death.
- **Continuous modes**: a Belousov-Zhabotinsky-style excitable medium and a reaction-diffusion "morphogenesis" mode, each with their own parameters.
- **Controls**: play/pause, step, speed and cell size, with pan and zoom on the canvas.
- Main component: `src/components/GameOfLife.js`.

### SVG Creator (`src/App.js`)

The original Default Mode Network project: convert STL meshes or images to SVG.

- **STL mode**: interactive 3D viewer (Three.js via `@react-three/fiber`) with shader-based edge detection, adjustable edge threshold, color and width, and depth shading bands. Export as geometric or shader-based SVG.
  - Left drag rotates, right drag pans, scroll zooms.
- **Image mode**: dithering (same algorithm set as above), color palettes and an ASCII-art effect, exported as PNG or optimized SVG.
- **Sample files**: STL and image samples are loaded from the [`dfeles/files`](https://github.com/dfeles/files) repository on GitHub instead of being bundled. See `src/config/stlFiles.js` and [STL_HOSTING_SETUP.md](STL_HOSTING_SETUP.md). In development, `src/setupProxy.js` proxies `/github-stl-files` to GitHub to avoid CORS issues.

## Getting started

Requires Node.js and [pnpm](https://pnpm.io) (the repo ships a `pnpm-lock.yaml`).

```bash
pnpm install
```

### Running an app locally

The `start` script hardcodes `APP_NAME=dither`, so `pnpm start` always runs the Dither app:

```bash
pnpm start            # Dither app at http://localhost:3000
```

To run one of the other apps, call craco directly so your `APP_NAME` is not overwritten by the script:

```bash
APP_NAME=gameoflife pnpm exec craco start   # Game of Life
APP_NAME=stl pnpm exec craco start          # SVG Creator
```

In development every app is served as `index.html`, so each one opens at `http://localhost:3000`.

### Building

```bash
pnpm run build                              # Dither -> build/index.html
APP_NAME=gameoflife pnpm exec craco build   # Game of Life -> build/game-of-life.html
APP_NAME=stl pnpm exec craco build          # SVG Creator -> build/app.html
```

Each build writes into `build/` and starts by clearing it, so building one app removes the output of the previous one. Set `OUTPUT_DIR` to send the JavaScript bundle and HTML to another folder (static files from `public/` still go to `build/`).

## Deployment

The site is deployed on [Vercel](https://vercel.com) with the settings in `vercel.json`:

```json
{
  "buildCommand": "pnpm run build",
  "outputDirectory": "build",
  "installCommand": "pnpm install"
}
```

Because `pnpm run build` sets `APP_NAME=dither`, **only the Dither app is deployed right now**, and it is served at the site root (`build/index.html`). The Game of Life and SVG Creator apps are not part of the Vercel build.

Things to know if you change this:

- `public/index.html` is a landing page with cards linking to `app.html` and `game-of-life.html`. Create React App uses it as its default template, so it is not copied to `build/` and is not deployed today.
- `public/app.html` and `public/game-of-life.html` are copied into `build/` as raw templates (no script tags), so those URLs load a blank page unless that app is actually built into the same output.
- To ship several apps, build each one with its `APP_NAME` and merge the outputs into one folder (for example with `OUTPUT_DIR` per app, then copying the results together), and point `buildCommand` at a script that does this.
- STL and sample image files are fetched from GitHub at runtime, so they don't count against Vercel bandwidth.

## Tech stack

- React 18 with Create React App, customized through [CRACO](https://craco.js.org)
- Tailwind CSS
- Three.js, `@react-three/fiber`, `@react-three/drei` (3D and STL loading)
- WebGL shaders for dithering and edge detection
- `gifuct-js` (GIF decoding), `hersheytext` (single-stroke fonts), `react-zoom-pan-pinch`, `lucide-react`
- `mindone` dev overlay and `react-grab` (development only)

## Project structure

```
defaultModeNetwork/
├── craco.config.js          # APP_NAME switch: entry point, HTML template, output name
├── vercel.json              # Vercel build settings
├── public/
│   ├── dither.html          # Dither template
│   ├── game-of-life.html    # Game of Life template
│   ├── app.html             # SVG Creator template
│   └── index.html           # Landing page (not currently deployed)
└── src/
    ├── AppDither.js         # Dither app
    ├── AppGameOfLife.js     # Game of Life app
    ├── App.js               # SVG Creator app
    ├── index-dither.js      # Dither entry
    ├── index-gameOfLife.js  # Game of Life entry
    ├── index.js             # SVG Creator entry
    ├── setupProxy.js        # Dev proxy for GitHub-hosted files
    ├── config/stlFiles.js   # Remote STL/image file URLs
    ├── components/          # STLViewer, ImageViewer, GameOfLife, ControlPanel, ExportPanel, shaders
    └── utils/               # Dithering (CPU + WebGL), generative effects, SVG export, GIF decoding, Hershey fonts, state persistence
```

## Philosophy

Default Mode Network operates on the principle that creativity is a shared resource. There is no intellectual property, only a common creative space where ideas flow freely and build upon each other. All projects are open source, free to use, modify, and share.

## License

This project is part of Default Mode Network and is freely available for use, modification, and distribution. No intellectual property restrictions apply.

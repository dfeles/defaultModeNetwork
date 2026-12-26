# Default Mode Network

**defaultModeNetwork.cc** is an initiative of open source creative tools, in a world where there is no intellectual property, just a common creative.

This repository holds one React app with seven tools in it. The menu in the header switches between them without reloading, and each tool keeps its own address.

| App | Page | Source |
| --- | --- | --- |
| Dither | `/dither.html` | `src/apps/dither/` |
| Game of Life | `/game-of-life.html` | `src/apps/game-of-life/` |
| Terrain (3D planes to plotter SVG) | `/terrain.html` | `src/apps/terrain/` |
| Canvas (arrange SVGs for the plotter) | `/canvas.html` | `src/apps/canvas/` |
| Murmuration (needs WebGPU) | `/murmuration.html` | `src/apps/murmuration/` |
| Black Hole | `/black-hole.html` | `src/apps/black-hole/` |
| SVG Creator (STL/image to SVG) | `/app.html` | `src/apps/svg-creator/` |
| Landing page | `/` | `public/index.html` |

The list of apps lives in `src/apps/apps.json`. To add one, create `src/apps/<id>/App.js` with a default export that renders the shared `AppHeader`, and add an entry with that `id` to the list. It should clean up after itself when it unmounts. Set `keepAlive` to keep an app open in the background while another one is showing, as Dither does so that your images stay loaded.

## The apps

### Dither (`src/apps/dither/`)

An image dithering and generative art tool with two pages, **Dither** and **Animate**.

- **Input**: drop or pick any image, including animated GIFs (frames are decoded, played back and exported).
- **Dithering**: WebGL-accelerated error diffusion and ordered dithering (Floyd-Steinberg, Atkinson, Jarvis-Judice-Ninke, Stucki, Burkes, Sierra, Sierra Lite, Two-Row Sierra, Ordered/Bayer), with resolution, threshold, contrast, brightness and levels controls.
- **Color**: custom or rainbow palettes, background removal and foreground keep thresholds, accent colors.
- **Generative layer**: turns the image into plotter-style vector drawings: lines, circles, particles (flocking simulation), topographic contours, a single spiral or many spirals, with noise, Perlin and sine distortion, masking, rotation and a seed.
- **Animate page**: lay out frames in a grid with padding and margins, add corner labels set in Hershey single-stroke fonts, crosses at the grid corners, and a background colour.
- **Export**: PNG, or SVG (one per frame for GIFs), with an optional transparent, stroke-only mode for pen plotters.
- **Persistence**: settings and named presets are saved in `localStorage`.
- **Canvas**: scroll or drag to pan, pinch or ⌘/Ctrl-scroll to zoom at the cursor, double-click to fit.
- **Shortcuts**: ⌘/Ctrl+O open, ⌘/Ctrl+V paste an image, ⌘/Ctrl+E download, Space play/pause frames, ←/→ step frames, +/− zoom, 0 fit, 1 actual size, R random seed. The keyboard button in the header lists them. Double-click a slider's label to reset it.

### Game of Life (`src/apps/game-of-life/`)

Cellular automata seeded from an image. Load an image, and its pixels become the starting grid.

- **Rules**: Conway's Game of Life (B3/S23), Seeds, HighLife, Amoeba, Life without Death and Slow Death.
- **Continuous modes**: a Belousov-Zhabotinsky-style excitable medium and a reaction-diffusion "morphogenesis" mode, each with their own parameters.
- **Controls**: play/pause, step, speed and cell size, with pan and zoom on the canvas.
- Main component: `src/apps/game-of-life/GameOfLife.js`.

### Terrain (`src/apps/terrain/`)

Generate 3D landscapes and turn them into pen-plotter SVGs.

- **Terrain generators**: fbm mountains, ridged ranges, a single peak, volcano/crater, dunes, ripples, sine waves, a flat plane, or your own heightmap image; with seed, height, contrast, edge falloff, domain warp, sea level and terraces. Square or circular domain, optional solid base.
- **Wireframes**: stack any number of pattern layers: parallel lines, grid, triangle grid, radial spokes, concentric circles, polar grid, spiral, wavy lines and elevation contours. Each layer becomes its own SVG layer (one pen each).
- **Hidden-line removal**: a software depth buffer hides every line behind the surface.
- **Fog**: lines fade into increasingly sparse dashes and then disappear, by distance, by low ground (valley mist) or by high ground.
- **Plotter export**: SVG in millimetres for A5 to A2, Letter, Tabloid or custom paper, with simplification, short-stroke removal, joining and path ordering to cut pen-up travel; stats show drawn length, travel and an estimated plot time.
- The whole pipeline (`src/apps/terrain/pipeline/`) is plain JavaScript and runs in a Web Worker. Drag the preview to orbit the camera and scroll to zoom.

### Canvas (`src/apps/canvas/`)

A small Framer-like canvas for arranging SVGs before plotting.

- **Import**: drop, paste or pick SVGs, at their real size in millimetres. Every shape becomes an outline, because a pen can't fill. Text has to be converted to outlines first.
- **Arrange**: move, scale and rotate, with snapping to the paper and to other SVGs. Exact numbers, alignment and paper size are in the sidebar.
- **Sub paths**: hold ⌘/Ctrl and click to pick one sub path, or drag to pick all in an area. They can be moved, scaled, rotated, deleted or copied out as their own SVG.
- **Export**: SVG in millimetres, cut off at the paper edge, with one Inkscape layer per colour.
- **Shortcuts** follow Framer; the keyboard button lists them. Work is saved in the browser (IndexedDB).
- **Performance**: geometry lives in typed arrays (`engine/geometry.js`), and drawing goes to off-screen buffers in small time slices (`engine/renderer.js`), so pan, zoom and drag stay smooth with large files.

### Murmuration (`src/apps/murmuration/`)

A 2D machine for watching the collective mind of a group, from 30 people to a million. It needs a browser with WebGPU.

- **Scenes**: eight kinds of group (one mind, default mode, effervescence, two camps, the quarter, counter culture, alarm, strangers), each based on a published finding and linked to its source. They live in `scenes.js`.
- **Settings** (top right): scene, number of people, the Seek/Separate and Align/Counter culture compass, saving, and fine tuning for groups, mind and drawing.
- **Touch**: press to make something happen (hold longer for a bigger event), drag to part the crowd, scroll to go from the whole group to one person. Up close, that person's path is written as a notebook line, with marks for events, harmony, conflict, indecision and changes of mind.
- **Export**: PNG at twice the screen size, or SVG for pen plotters: up to 3,000 threads in one layer per ink, or the notebook line when following a person.
- **Shortcuts**: Space pause, arrows or 1 to 8 for scenes, N someone else, J journey through all scenes, H hide the interface.
- **How it works**: `engine/bodies.js` moves each group's body along a smooth path. `engine/simShaders.js` runs every person in WebGPU compute shaders: they are sorted into a grid (counting sort and prefix sum), look for about seven neighbours, and pass on heading, opinion, rhythm and alarm while keeping a loose place in their group. `engine/drawShaders.js` draws density as ink on paper. The rules are a sketch of the research, not a validated model of real groups.

### Black Hole (`src/apps/black-hole/`)

A live simulation of a black hole and its accretion disk, drawn in dots after Jean-Pierre Luminet's 1979 image.

- **Physics**: light paths around a non-rotating black hole are integrated once into a table, which then bends every dot into place on the GPU (WebGL 2). Dot density follows the disk's brightness, including Doppler and gravitational shift, and the inner disk orbits faster than the outer one, as it should. The ghost image of the disk's underside and the photon ring are included.
- **Controls**: drag to tilt and roll, scroll to zoom, Space to pause. Trail turns dots into orbit strokes.
- **Plotter export**: the current frame as an SVG in millimetres. With several pens, Mix decides which one draws what (light shift, brightness, gradients, spiral, stripes or random), and each pen gets its own layer.

### SVG Creator (`src/apps/svg-creator/`)

The original Default Mode Network project: convert STL meshes or images to SVG.

- **STL mode**: interactive 3D viewer (Three.js via `@react-three/fiber`) with shader-based edge detection, adjustable edge threshold, color and width, and depth shading bands. Export as geometric or shader-based SVG.
  - Left drag rotates, right drag pans, scroll zooms.
- **Image mode**: dithering (same algorithm set as above), color palettes and an ASCII-art effect, exported as PNG or optimized SVG.
- **Sample files**: STL and image samples are loaded from the [`dfeles/files`](https://github.com/dfeles/files) repository on GitHub instead of being bundled. See `src/shared/config/stlFiles.js` and [STL_HOSTING_SETUP.md](STL_HOSTING_SETUP.md). In development, `src/setupProxy.js` proxies `/github-stl-files` to GitHub to avoid CORS issues.

## Getting started

Requires Node.js and [pnpm](https://pnpm.io) (the repo ships a `pnpm-lock.yaml`).

```bash
pnpm install
```

### Running an app locally

```bash
pnpm start
```

This serves the landing page at `http://localhost:3000/` and every app at its own page, for example `http://localhost:3000/dither.html`.

### Building

```bash
pnpm run build          # the site -> build/
npx serve build         # try the production build locally
```

Set `OUTPUT_DIR` to write the JavaScript bundle and HTML to another folder.

## Deployment

The site is deployed on [Vercel](https://vercel.com) with the settings in `vercel.json` (`pnpm run build`, output in `build/`). Every app has its own page address, and its code is downloaded when you first open it; the code they share is downloaded once. Heavy code that only some features need, like three.js for ordered dithering, the SVG exporter and the Hershey fonts, is loaded on demand.

STL and sample image files are fetched from GitHub at runtime, so they don't count against Vercel bandwidth.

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
├── craco.config.js            # Makes one HTML page per app from apps.json
├── vercel.json                # Vercel build settings
├── public/
│   └── index.html             # Landing page
└── src/
    ├── apps/
    │   ├── apps.json              # The list of apps: name, page, description
    │   ├── dither/
    │   │   ├── App.js             # Layout, image layers, frames, export actions
    │   │   ├── settings.js        # Every setting with its default, load/save, migrations
    │   │   ├── pipeline.js        # Preview, PNG and SVG rendering as plain functions
    │   │   ├── animateExport.js   # Animate grid SVG pages
    │   │   ├── hooks.js           # Latest-only renderer, image loading, shortcuts
    │   │   └── components/        # Panels, canvas with pan/zoom, toolbar, Animate page
    │   ├── game-of-life/          # App.js, GameOfLife.js (simulations + controls)
    │   ├── terrain/               # App.js, pipeline/ (runs in a Web Worker)
    │   ├── canvas/                # App.js, engine/ (editor, geometry, renderer, SVG import and export)
    │   ├── murmuration/           # App, scenes, themes, notebook line; engine/ holds the WebGPU code
    │   ├── black-hole/            # App.js, light bending (physics.js), dots, WebGL renderer, SVG export
    │   └── svg-creator/           # App.js, STL viewer, export panel
    ├── shared/
    │   ├── navigation.js          # Which app is open, switching between apps
    │   ├── ui/                    # Header with ∀ link and app menu, slider, toggles, toasts
    │   ├── components/            # ControlPanel, ImageViewer (SVG Creator + Game of Life)
    │   ├── lib/                   # Dithering (CPU + WebGL), generative effects, SVG export, GIF, Hershey fonts, colors
    │   ├── shaders/               # three.js materials
    │   ├── config/stlFiles.js     # Remote STL/image file URLs
    │   └── styles/                # Tailwind entry and the sidebar layout CSS
    ├── App.js                     # Shows the app that matches the address
    ├── index.js                   # Entry point
    ├── page.html                  # HTML template for the app pages
    └── setupProxy.js              # Dev proxy for GitHub-hosted files
```

## Philosophy

Default Mode Network operates on the principle that creativity is a shared resource. There is no intellectual property, only a common creative space where ideas flow freely and build upon each other. All projects are open source, free to use, modify, and share.

## License

This project is part of Default Mode Network and is freely available for use, modification, and distribution. No intellectual property restrictions apply.

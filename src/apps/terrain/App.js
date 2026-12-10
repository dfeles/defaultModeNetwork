import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Dices, Plus, Trash2, RotateCcw, Upload, Save, FileJson } from 'lucide-react';
import { DEFAULT_LAYER, DEFAULT_SETTINGS, PRESETS, withDefaults } from './defaults';
import { TERRAIN_TYPES } from './pipeline/terrain';
import { PATTERN_TYPES } from './pipeline/patterns';
import { PAGE_SIZES } from './pipeline/render';
import { buildSvg } from './pipeline/svg';
import { Section, Slider, Select, Toggle, Button } from './controls';

const STORAGE_KEY = 'terrain-plotter-settings';
const PRESETS_KEY = 'terrain-plotter-presets';

function loadUserPresets() {
  try {
    const raw = localStorage.getItem(PRESETS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((p) => p && typeof p.name === 'string' && p.settings) : [];
  } catch (e) {
    return [];
  }
}

function storeUserPresets(list) {
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(list));
  } catch (e) {
    // storage full or blocked
  }
}

// Save a generated file. A page that embeds the app can provide
// window.__saveFile(filename, text) when plain downloads are blocked
// (for example inside a sandboxed frame); otherwise use a download link.
async function saveFile(filename, text, mime) {
  if (typeof window.__saveFile === 'function') {
    return window.__saveFile(filename, text);
  }
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

const TERRAIN_FIELDS = {
  mountains: ['scale', 'octaves', 'roughness'],
  ridges: ['scale', 'octaves', 'roughness', 'sharpness'],
  peak: ['centerX', 'centerY', 'width', 'detail', 'scale', 'octaves', 'roughness'],
  volcano: ['centerX', 'centerY', 'width', 'craterSize', 'craterDepth', 'detail', 'scale', 'octaves', 'roughness'],
  dunes: ['angle', 'frequency', 'detail', 'scale'],
  ripples: ['centerX', 'centerY', 'frequency', 'damping', 'detail', 'scale'],
  waves: ['angle', 'frequency', 'detail', 'scale'],
  flat: [],
  image: [],
};

const TERRAIN_FIELD_DEFS = {
  scale: ['Noise scale', 0.2, 8, 0.01],
  octaves: ['Octaves', 1, 9, 1],
  roughness: ['Roughness', 0.1, 0.9, 0.01],
  sharpness: ['Ridge sharpness', 0.5, 5, 0.01],
  centerX: ['Center X', -1, 1, 0.01],
  centerY: ['Center Y', -1, 1, 0.01],
  width: ['Width', 0.1, 2, 0.01],
  detail: ['Detail', 0, 1, 0.01],
  craterSize: ['Crater size', 0.05, 0.8, 0.01],
  craterDepth: ['Crater depth', 0, 1.2, 0.01],
  angle: ['Angle', -180, 180, 1],
  frequency: ['Frequency', 0.5, 20, 0.1],
  damping: ['Damping', 0, 5, 0.01],
};

const PATTERN_FIELDS = {
  lines: ['count', 'angle', 'cx', 'cy'],
  grid: ['count', 'angle', 'cx', 'cy'],
  triangles: ['count', 'angle', 'cx', 'cy'],
  wavy: ['count', 'angle', 'cx', 'cy', 'amplitude', 'frequency', 'phase'],
  radial: ['count', 'angle', 'cx', 'cy', 'inner'],
  circles: ['count', 'cx', 'cy', 'inner'],
  polar: ['count', 'angle', 'cx', 'cy', 'inner'],
  spiral: ['count', 'angle', 'cx', 'cy', 'inner'],
  contours: ['count'],
};

const PATTERN_FIELD_DEFS = {
  count: ['Count', 1, 300, 1],
  angle: ['Angle', -180, 180, 1],
  cx: ['Center X', -1, 1, 0.01],
  cy: ['Center Y', -1, 1, 0.01],
  inner: ['Inner radius', 0, 1, 0.01],
  amplitude: ['Wave height', 0, 0.2, 0.001],
  frequency: ['Wave freq.', 0.5, 40, 0.1],
  phase: ['Phase shift', 0, 3.2, 0.01],
};

const COUNT_LABEL = { spiral: 'Turns', contours: 'Levels', radial: 'Spokes', circles: 'Rings' };

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return withDefaults(JSON.parse(raw));
  } catch (e) {
    // ignore broken storage
  }
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
}

async function decodeHeightmap(file) {
  const bitmap = await createImageBitmap(file);
  const max = 512;
  const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(2, Math.round(bitmap.width * k));
  const height = Math.max(2, Math.round(bitmap.height * k));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, width, height);
  const px = ctx.getImageData(0, 0, width, height).data;
  const data = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    data[i] = (0.2126 * px[4 * i] + 0.7152 * px[4 * i + 1] + 0.0722 * px[4 * i + 2]) / 255;
  }
  return { width, height, data };
}

// A small square standing for the terrain seen from above: drag the dot to
// place a pattern's centre. Double-click resets it to the middle.
function CenterPad({ cx, cy, shape, onChange }) {
  const ref = useRef(null);
  const dragging = useRef(false);
  const update = (e) => {
    const r = ref.current.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 2 - 1;
    const y = ((e.clientY - r.top) / r.height) * 2 - 1;
    const c = (v) => Math.round(Math.max(-1, Math.min(1, v)) * 100) / 100;
    onChange(c(x), c(y));
  };
  return (
    <div className="flex items-center gap-3">
      <div
        ref={ref}
        className={`relative w-20 h-20 flex-shrink-0 border border-dither-border-light bg-dither-panel cursor-crosshair touch-none ${shape === 'circle' ? 'rounded-full' : ''}`}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          update(e);
        }}
        onPointerMove={(e) => dragging.current && update(e)}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onDoubleClick={() => onChange(0, 0)}
        title="Drag to set the centre, double-click to reset"
      >
        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/10" />
        <div className="absolute top-1/2 left-0 right-0 h-px bg-white/10" />
        <div
          className="absolute w-2.5 h-2.5 rounded-full bg-white -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          style={{ left: `${((cx + 1) / 2) * 100}%`, top: `${((cy + 1) / 2) * 100}%` }}
        />
      </div>
      <p className="text-[11px] text-dither-muted leading-snug">Centre, seen from above. Drag the dot; double-click to reset.</p>
    </div>
  );
}

function Preview({ result, settings, onOrbit, onDolly }) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const drag = useRef(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !result) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size.w * dpr;
    canvas.height = size.h * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    const [pw, ph] = result.page;
    const pad = 32;
    const s = Math.min((size.w - 2 * pad) / pw, (size.h - 2 * pad) / ph);
    const ox = (size.w - pw * s) / 2;
    const oy = (size.h - ph * s) / 2;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(ox, oy, pw * s, ph * s);
    // Margin guide.
    const m = settings.page.margin;
    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.strokeRect(ox + m * s, oy + m * s, (pw - 2 * m) * s, (ph - 2 * m) * s);
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(0.6, settings.page.penWidth * s);
    for (const layer of result.layers) {
      ctx.strokeStyle = settings.view.layerColors ? layer.color : '#000000';
      ctx.beginPath();
      for (const p of layer.paths) {
        ctx.moveTo(ox + p[0] * s, oy + p[1] * s);
        for (let k = 2; k < p.length; k += 2) ctx.lineTo(ox + p[k] * s, oy + p[k + 1] * s);
      }
      ctx.stroke();
    }
    if (settings.view.showTravel && result.travel) {
      ctx.strokeStyle = 'rgba(230, 40, 40, 0.45)';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      const t = result.travel;
      for (let k = 0; k < t.length; k += 4) {
        ctx.moveTo(ox + t[k] * s, oy + t[k + 1] * s);
        ctx.lineTo(ox + t[k + 2] * s, oy + t[k + 3] * s);
      }
      ctx.stroke();
    }
  }, [result, size, settings.page.margin, settings.page.penWidth, settings.view.layerColors, settings.view.showTravel]);

  return (
    <div
      ref={wrapRef}
      className="flex-1 min-w-0 min-h-0 relative cursor-grab active:cursor-grabbing"
      onPointerDown={(e) => {
        drag.current = { x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const dx = e.clientX - drag.current.x;
        const dy = e.clientY - drag.current.y;
        drag.current = { x: e.clientX, y: e.clientY };
        onOrbit(dx, dy);
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onWheel={(e) => onDolly(e.deltaY)}
    >
      <canvas ref={canvasRef} style={{ width: size.w, height: size.h, display: 'block' }} />
    </div>
  );
}

export default function App() {
  const [settings, setSettings] = useState(loadSettings);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [imageName, setImageName] = useState(null);
  const workerRef = useRef(null);
  const pending = useRef(null);
  const inFlight = useRef(false);
  const reqId = useRef(0);
  const fileRef = useRef(null);

  // Worker setup.
  useEffect(() => {
    const worker = new Worker(new URL('./pipeline/worker.js', import.meta.url));
    workerRef.current = worker;
    worker.onmessage = (e) => {
      const msg = e.data;
      inFlight.current = false;
      if (msg.type === 'result') {
        setResult(msg.result);
        setError(null);
      } else if (msg.type === 'error') {
        setError(msg.error);
      }
      if (pending.current) {
        const s = pending.current;
        pending.current = null;
        inFlight.current = true;
        worker.postMessage({ type: 'render', id: ++reqId.current, settings: s });
      } else {
        setBusy(false);
      }
    };
    return () => {
      worker.terminate();
      workerRef.current = null;
      inFlight.current = false;
      pending.current = null;
    };
  }, []);

  const requestRender = useCallback((s) => {
    const worker = workerRef.current;
    if (!worker) return;
    setBusy(true);
    if (inFlight.current) {
      pending.current = s;
      return;
    }
    inFlight.current = true;
    worker.postMessage({ type: 'render', id: ++reqId.current, settings: s });
  }, []);

  useEffect(() => {
    requestRender(settings);
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
      } catch (e) {
        // storage full or blocked
      }
    }, 300);
    return () => clearTimeout(t);
  }, [settings, requestRender]);

  // Helpers to update nested settings.
  const set = (group, key) => (v) =>
    setSettings((s) => ({ ...s, [group]: { ...s[group], [key]: v } }));
  const setTop = (key) => (v) => setSettings((s) => ({ ...s, [key]: v }));
  const setLayer = (idx, key) => (v) =>
    setSettings((s) => ({ ...s, layers: s.layers.map((l, i) => (i === idx ? { ...l, [key]: v } : l)) }));

  const onOrbit = useCallback((dx, dy) => {
    setSettings((s) => ({
      ...s,
      camera: {
        ...s.camera,
        azimuth: ((s.camera.azimuth - dx * 0.4 + 540) % 360) - 180,
        elevation: Math.max(1, Math.min(89, s.camera.elevation + dy * 0.3)),
      },
    }));
  }, []);
  const onDolly = useCallback((dy) => {
    setSettings((s) => ({
      ...s,
      camera: { ...s.camera, distance: Math.max(1.2, Math.min(12, s.camera.distance * Math.exp(dy * 0.001))) },
    }));
  }, []);

  const exportSvg = () => {
    if (!result) return;
    const svg = buildSvg(result, {
      penWidth: settings.page.penWidth,
      useLayerColors: settings.view.layerColors,
      title: `terrain ${settings.terrain.type} seed ${settings.terrain.seed}`,
    });
    saveFile(`terrain-${settings.terrain.type}-${settings.terrain.seed}.svg`, svg, 'image/svg+xml').catch((e) =>
      setError(`Export failed: ${(e && (e.message || e.code)) || e}`)
    );
  };

  // User presets.
  const [userPresets, setUserPresets] = useState(loadUserPresets);
  const [presetName, setPresetName] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);
  const [currentPreset, setCurrentPreset] = useState(null);
  const presetFileRef = useRef(null);

  const savePreset = () => {
    const name = presetName.trim();
    if (!name) return;
    const entry = { name, settings: JSON.parse(JSON.stringify(settings)) };
    const list = [...userPresets.filter((p) => p.name !== name), entry];
    setUserPresets(list);
    storeUserPresets(list);
    setCurrentPreset(name);
    setSavingPreset(false);
    setPresetName('');
  };
  const deletePreset = (name) => {
    const list = userPresets.filter((p) => p.name !== name);
    setUserPresets(list);
    storeUserPresets(list);
    setCurrentPreset(null);
  };
  const exportPresets = () => {
    const data = JSON.stringify({ app: 'terrain', presets: userPresets.length ? userPresets : [{ name: 'current', settings }] }, null, 2);
    saveFile('terrain-presets.json', data, 'application/json').catch((e) => setError(`Export failed: ${(e && (e.message || e.code)) || e}`));
  };
  const importPresets = async (file) => {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const incoming = (Array.isArray(data) ? data : data.presets || []).filter((p) => p && p.name && p.settings);
      if (!incoming.length) throw new Error('no presets in that file');
      const names = new Set(incoming.map((p) => p.name));
      const list = [...userPresets.filter((p) => !names.has(p.name)), ...incoming.map((p) => ({ name: String(p.name), settings: p.settings }))];
      setUserPresets(list);
      storeUserPresets(list);
    } catch (e) {
      setError(`Could not import presets: ${e.message}`);
    }
  };

  const onImage = async (file) => {
    if (!file) return;
    try {
      const img = await decodeHeightmap(file);
      workerRef.current.postMessage({ type: 'image', image: img });
      setImageName(file.name);
      setSettings((s) => ({ ...s, terrain: { ...s.terrain, type: 'image' } }));
    } catch (e) {
      setError(`Could not read image: ${e.message}`);
    }
  };

  const T = settings.terrain;
  const stats = result && result.stats;
  const timeMin = useMemo(() => {
    if (!stats) return 0;
    // Rough: 25 mm/s drawing, 60 mm/s travel, 0.4 s per pen lift.
    return (stats.drawLength / 25 + stats.travelLength / 60 + stats.pathCount * 0.4) / 60;
  }, [stats]);

  const pageOptions = [...Object.keys(PAGE_SIZES), 'Custom'].map((k) => ({ id: k, label: k }));

  return (
    <div className="h-screen min-h-0 flex flex-col overflow-hidden bg-dither-bg text-dither-text">
      <header className="py-3 px-5 border-b border-dither-border flex-shrink-0 flex items-center gap-3">
        <a
          href="/"
          className="flex items-center text-white no-underline hover:opacity-70 transition-opacity"
          title="defaultmodenetwork.cc"
          aria-label="Back to defaultmodenetwork.cc"
        >
          <svg width="16" height="18" viewBox="0 0 16 18" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ overflow: 'visible' }} aria-hidden="true">
            <path d="M1 1 L8 17 L15 1" />
            <path d="M3.6 7 H12.4" />
          </svg>
        </a>
        <span className="text-xl font-semibold tracking-wide">Terrain</span>
        <span className="text-xs text-dither-muted ml-2 hidden md:inline">3D planes to pen-plotter SVG</span>
        <div className="ml-auto flex items-center gap-2">
          <select
            className="bg-dither-panel border border-dither-border rounded px-2 py-1.5 text-xs text-dither-text max-w-[180px]"
            value=""
            onChange={(e) => {
              const v = e.target.value;
              if (v.startsWith('b:')) {
                const p = PRESETS[Number(v.slice(2))];
                if (p) setSettings(JSON.parse(JSON.stringify(p.settings)));
                setCurrentPreset(null);
              } else if (v.startsWith('u:')) {
                const p = userPresets[Number(v.slice(2))];
                if (p) setSettings(withDefaults(JSON.parse(JSON.stringify(p.settings))));
                if (p) setCurrentPreset(p.name);
              }
            }}
          >
            <option value="">{currentPreset ? `Preset: ${currentPreset}` : 'Presets…'}</option>
            {userPresets.length > 0 && (
              <optgroup label="My presets">
                {userPresets.map((p, i) => (
                  <option key={`u${p.name}`} value={`u:${i}`}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Built in">
              {PRESETS.map((p, i) => (
                <option key={p.name} value={`b:${i}`}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          </select>
          {savingPreset ? (
            <form
              className="flex items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                savePreset();
              }}
            >
              <input
                autoFocus
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setSavingPreset(false)}
                placeholder="Preset name"
                className="w-32 bg-dither-panel border border-dither-border-light rounded px-2 py-1.5 text-xs text-dither-text"
              />
              <Button primary onClick={savePreset} disabled={!presetName.trim()}>
                Save
              </Button>
              <Button onClick={() => setSavingPreset(false)}>Cancel</Button>
            </form>
          ) : (
            <Button
              onClick={() => {
                setPresetName(currentPreset || '');
                setSavingPreset(true);
              }}
              title="Save the current settings as a preset"
            >
              <Save size={14} /> Save preset
            </Button>
          )}
          {currentPreset && !savingPreset && (
            <button
              type="button"
              title={`Delete preset "${currentPreset}"`}
              className="text-dither-muted hover:text-white bg-transparent border-none cursor-pointer p-1"
              onClick={() => deletePreset(currentPreset)}
            >
              <Trash2 size={14} />
            </button>
          )}
          <Button onClick={exportPresets} title="Download your presets as a JSON file">
            <FileJson size={14} /> Export presets
          </Button>
          <Button onClick={() => presetFileRef.current && presetFileRef.current.click()} title="Load presets from a JSON file">
            <Upload size={14} /> Import
          </Button>
          <input
            ref={presetFileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              importPresets(e.target.files[0]);
              e.target.value = '';
            }}
          />
          <Button onClick={() => setSettings(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)))} title="Reset all settings">
            <RotateCcw size={14} /> Reset
          </Button>
          <Button primary onClick={exportSvg} disabled={!result}>
            <Download size={14} /> Export SVG
          </Button>
        </div>
      </header>

      <main className="flex-1 flex min-h-0">
        <aside className="w-[340px] flex-shrink-0 border-r border-dither-border overflow-y-auto">
          <Section title="Terrain">
            <Select label="Generator" value={T.type} options={TERRAIN_TYPES} onChange={set('terrain', 'type')} />
            {T.type === 'image' && (
              <div className="flex items-center gap-2">
                <Button onClick={() => fileRef.current && fileRef.current.click()}>
                  <Upload size={14} /> Load heightmap
                </Button>
                <span className="text-xs text-dither-muted truncate">{imageName || 'brighter = higher'}</span>
                <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => onImage(e.target.files[0])} />
              </div>
            )}
            {T.type !== 'image' && T.type !== 'flat' && (
              <div className="grid grid-cols-[1fr_auto] gap-2 items-center">
                <Slider label="Seed" value={T.seed} min={0} max={999} step={1} onChange={set('terrain', 'seed')} />
                <button
                  type="button"
                  title="Random seed"
                  className="text-dither-muted-light hover:text-white bg-transparent border-none cursor-pointer p-0"
                  onClick={() => set('terrain', 'seed')(Math.floor(Math.random() * 1000))}
                >
                  <Dices size={16} />
                </button>
              </div>
            )}
            {TERRAIN_FIELDS[T.type].map((f) => {
              const [label, min, max, step] = TERRAIN_FIELD_DEFS[f];
              return <Slider key={f} label={label} value={T[f]} min={min} max={max} step={step} onChange={set('terrain', f)} />;
            })}
            <Slider label="Height" value={T.height} min={0} max={1.5} onChange={set('terrain', 'height')} />
            <Slider label="Contrast" value={T.contrast} min={0.3} max={3} onChange={set('terrain', 'contrast')} hint="Power curve: >1 makes peaks sharper and valleys flatter" />
            <Slider label="Edge falloff" value={T.falloff} min={0} max={1} onChange={set('terrain', 'falloff')} hint="Lower the terrain towards its edges (island look)" />
            <Slider label="Domain warp" value={T.warp} min={0} max={1} onChange={set('terrain', 'warp')} />
            <Slider label="Sea level" value={T.seaLevel} min={0} max={0.9} onChange={set('terrain', 'seaLevel')} hint="Flatten everything below this height" />
            <Slider label="Terraces" value={T.terraces} min={0} max={30} step={1} onChange={set('terrain', 'terraces')} />
            {T.terraces > 1 && (
              <Slider label="Step sharpness" value={T.terraceSharpness} min={0.02} max={1} onChange={set('terrain', 'terraceSharpness')} />
            )}
            <Slider label="Offset X" value={T.offsetX} min={-10} max={10} onChange={set('terrain', 'offsetX')} />
            <Slider label="Offset Y" value={T.offsetY} min={-10} max={10} onChange={set('terrain', 'offsetY')} />
            <div className="flex gap-4">
              <Toggle label="Invert" value={T.invert} onChange={set('terrain', 'invert')} />
              <Toggle label="Normalize" value={T.normalize} onChange={set('terrain', 'normalize')} />
            </div>
            <Select
              label="Shape"
              value={settings.shape}
              options={[
                { id: 'square', label: 'Square' },
                { id: 'circle', label: 'Circle' },
              ]}
              onChange={setTop('shape')}
            />
            <Slider label="Mesh detail" value={settings.resolution} min={40} max={400} step={1} onChange={setTop('resolution')} hint="Grid resolution of the surface. Higher = smoother lines, slower." />
          </Section>

          <Section
            title="Wireframe"
            right={
              <button
                type="button"
                title="Add pattern layer"
                className="text-dither-muted-light hover:text-white bg-transparent border-none cursor-pointer p-0"
                onClick={() => setSettings((s) => ({ ...s, layers: [...s.layers, { ...DEFAULT_LAYER, type: 'grid', count: 30 }] }))}
              >
                <Plus size={14} />
              </button>
            }
          >
            {settings.layers.map((L, idx) => (
              <div key={idx} className="flex flex-col gap-2 border border-dither-border rounded p-2">
                <div className="flex items-center gap-2">
                  <input type="checkbox" checked={L.enabled} onChange={(e) => setLayer(idx, 'enabled')(e.target.checked)} className="accent-white" title="Show this layer" />
                  <select
                    value={L.type}
                    onChange={(e) => setLayer(idx, 'type')(e.target.value)}
                    className="flex-1 bg-dither-panel border border-dither-border rounded px-1.5 py-1 text-dither-text text-xs"
                  >
                    {PATTERN_TYPES.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <input type="color" value={L.color} onChange={(e) => setLayer(idx, 'color')(e.target.value)} title="Pen colour (preview and SVG layer)" className="w-6 h-6 bg-transparent border-none p-0 cursor-pointer" />
                  {settings.layers.length > 1 && (
                    <button
                      type="button"
                      title="Remove layer"
                      className="text-dither-muted hover:text-white bg-transparent border-none cursor-pointer p-0"
                      onClick={() => setSettings((s) => ({ ...s, layers: s.layers.filter((_, i) => i !== idx) }))}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
                {PATTERN_FIELDS[L.type].includes('cx') && (
                  <CenterPad
                    cx={L.cx}
                    cy={L.cy}
                    shape={settings.shape}
                    onChange={(x, y) =>
                      setSettings((s) => ({ ...s, layers: s.layers.map((l, i) => (i === idx ? { ...l, cx: x, cy: y } : l)) }))
                    }
                  />
                )}
                {PATTERN_FIELDS[L.type].map((f) => {
                  const [label, min, max, step] = PATTERN_FIELD_DEFS[f];
                  return (
                    <Slider
                      key={f}
                      label={f === 'count' ? COUNT_LABEL[L.type] || label : label}
                      value={L[f]}
                      min={min}
                      max={f === 'count' && L.type === 'contours' ? 120 : max}
                      step={step}
                      onChange={setLayer(idx, f)}
                    />
                  );
                })}
              </div>
            ))}
            <div className="flex gap-4">
              <Toggle label="Outline edge" value={settings.outline.enabled} onChange={set('outline', 'enabled')} />
              <Toggle label="Solid base" value={settings.base.enabled} onChange={set('base', 'enabled')} />
            </div>
            {settings.base.enabled && (
              <>
                <Slider label="Base depth" value={settings.base.depth} min={0.01} max={1} onChange={set('base', 'depth')} />
                <Slider label="Side lines" value={settings.base.sideLines} min={0} max={200} step={1} onChange={set('base', 'sideLines')} />
              </>
            )}
          </Section>

          <Section title="Camera">
            <Select
              label="Projection"
              value={settings.camera.projection}
              options={[
                { id: 'perspective', label: 'Perspective' },
                { id: 'orthographic', label: 'Orthographic' },
              ]}
              onChange={set('camera', 'projection')}
            />
            <Slider label="Azimuth" value={settings.camera.azimuth} min={-180} max={180} step={0.5} onChange={set('camera', 'azimuth')} />
            <Slider label="Elevation" value={settings.camera.elevation} min={1} max={89} step={0.5} onChange={set('camera', 'elevation')} />
            <Slider label="Distance" value={settings.camera.distance} min={1.2} max={12} onChange={set('camera', 'distance')} />
            {settings.camera.projection === 'perspective' && (
              <Slider label="Field of view" value={settings.camera.fov} min={5} max={100} step={0.5} onChange={set('camera', 'fov')} />
            )}
            <Toggle label="Hide lines behind the surface" value={settings.hidden.enabled} onChange={set('hidden', 'enabled')} />
            {settings.hidden.enabled && (
              <Slider label="Occlusion px" value={settings.hidden.quality} min={400} max={3000} step={50} onChange={set('hidden', 'quality')} hint="Resolution of the depth buffer used to hide lines" />
            )}
            <p className="text-[11px] text-dither-muted">Drag the preview to orbit, scroll to zoom.</p>
          </Section>

          <Section title="Fog">
            <Toggle label="Fade lines into dashes" value={settings.fog.enabled} onChange={set('fog', 'enabled')} />
            {settings.fog.enabled && (
              <>
                <Select
                  label="Fog from"
                  value={settings.fog.mode}
                  options={[
                    { id: 'distance', label: 'Distance' },
                    { id: 'valley', label: 'Low ground (valley mist)' },
                    { id: 'peaks', label: 'High ground (clouds)' },
                    { id: 'distance+valley', label: 'Distance + valleys' },
                    { id: 'edge', label: 'Edges, circular (fade from centre)' },
                    { id: 'edge-square', label: 'Edges, square' },
                    { id: 'distance+edge', label: 'Distance + circular edges' },
                  ]}
                  onChange={set('fog', 'mode')}
                />
                {(settings.fog.mode === 'edge' || settings.fog.mode === 'distance+edge') && (
                  <>
                    <CenterPad
                      cx={settings.fog.cx}
                      cy={settings.fog.cy}
                      shape={settings.shape}
                      onChange={(x, y) => setSettings((s) => ({ ...s, fog: { ...s.fog, cx: x, cy: y } }))}
                    />
                    <Slider label="Fog center X" value={settings.fog.cx} min={-1} max={1} onChange={set('fog', 'cx')} />
                    <Slider label="Fog center Y" value={settings.fog.cy} min={-1} max={1} onChange={set('fog', 'cy')} />
                  </>
                )}
                <Slider label="Start" value={settings.fog.start} min={0} max={1} onChange={set('fog', 'start')} />
                <Slider label="End" value={settings.fog.end} min={0} max={1} onChange={set('fog', 'end')} />
                <Slider label="Curve" value={settings.fog.curve} min={0.2} max={4} onChange={set('fog', 'curve')} />
                <Slider label="Density" value={settings.fog.density} min={0} max={1} onChange={set('fog', 'density')} />
                <Select
                  label="Style"
                  value={settings.fog.style}
                  options={[
                    { id: 'dashes', label: 'Dashes get shorter' },
                    { id: 'stipple', label: 'Gaps get longer' },
                  ]}
                  onChange={set('fog', 'style')}
                />
                <Slider label="Dash period mm" value={settings.fog.period} min={0.3} max={15} onChange={set('fog', 'period')} />
                {settings.fog.style === 'dashes' ? (
                  <Slider label="Period growth" value={settings.fog.growth} min={0} max={6} onChange={set('fog', 'growth')} />
                ) : (
                  <Slider label="Dash mm" value={settings.fog.dashLength} min={0.1} max={5} onChange={set('fog', 'dashLength')} />
                )}
                <Slider label="Min dash mm" value={settings.fog.minDash} min={0} max={3} onChange={set('fog', 'minDash')} hint="Dashes shorter than this are skipped, so the pen doesn't make dots" />
                <Slider label="Randomness" value={settings.fog.jitter} min={0} max={1} onChange={set('fog', 'jitter')} />
                <Slider label="Fog seed" value={settings.fog.seed} min={0} max={999} step={1} onChange={set('fog', 'seed')} />
              </>
            )}
          </Section>

          <Section title="Page and plotter">
            <Select label="Paper" value={settings.page.size} options={pageOptions} onChange={set('page', 'size')} />
            {settings.page.size === 'Custom' && (
              <>
                <Slider label="Width mm" value={settings.page.width} min={50} max={1200} step={1} onChange={set('page', 'width')} />
                <Slider label="Height mm" value={settings.page.height} min={50} max={1200} step={1} onChange={set('page', 'height')} />
              </>
            )}
            <Select
              label="Orientation"
              value={settings.page.orientation}
              options={[
                { id: 'portrait', label: 'Portrait' },
                { id: 'landscape', label: 'Landscape' },
              ]}
              onChange={set('page', 'orientation')}
            />
            <Slider label="Margin mm" value={settings.page.margin} min={0} max={80} step={0.5} onChange={set('page', 'margin')} />
            <Slider label="Zoom" value={settings.page.zoom} min={0.2} max={4} onChange={set('page', 'zoom')} />
            <Slider label="Shift X mm" value={settings.page.offsetX} min={-200} max={200} step={0.5} onChange={set('page', 'offsetX')} />
            <Slider label="Shift Y mm" value={settings.page.offsetY} min={-200} max={200} step={0.5} onChange={set('page', 'offsetY')} />
            <Slider label="Pen width mm" value={settings.page.penWidth} min={0.05} max={2} onChange={set('page', 'penWidth')} />
            <Slider label="Simplify mm" value={settings.optimize.simplify} min={0} max={0.5} step={0.005} onChange={set('optimize', 'simplify')} />
            <Slider label="Drop under mm" value={settings.optimize.minLength} min={0} max={3} onChange={set('optimize', 'minLength')} hint="Remove strokes shorter than this" />
            <Slider label="Join within mm" value={settings.optimize.join} min={0} max={1} step={0.005} onChange={set('optimize', 'join')} hint="Join strokes whose ends are this close, without lifting the pen" />
            <Toggle label="Sort paths to cut pen travel" value={settings.optimize.sort} onChange={set('optimize', 'sort')} />
            <Toggle label="Show pen-up travel" value={settings.view.showTravel} onChange={set('view', 'showTravel')} />
            <Toggle label="Layer colours (preview and SVG)" value={settings.view.layerColors} onChange={set('view', 'layerColors')} />
          </Section>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col relative">
          <Preview result={result} settings={settings} onOrbit={onOrbit} onDolly={onDolly} />
          <div className="absolute bottom-0 left-0 right-0 px-4 py-2 text-[11px] text-dither-muted-mid flex gap-4 bg-dither-bg/80 border-t border-dither-border pointer-events-none">
            {stats && stats.pathCount !== undefined ? (
              <>
                <span>{result.page[0]} × {result.page[1]} mm</span>
                <span>{stats.pathCount.toLocaleString()} strokes</span>
                <span>{(stats.drawLength / 1000).toFixed(1)} m drawn</span>
                <span>{(stats.travelLength / 1000).toFixed(1)} m pen-up</span>
                <span>~{Math.round(timeMin)} min to plot</span>
              </>
            ) : (
              <span>…</span>
            )}
            {busy && <span className="ml-auto">rendering…</span>}
            {error && <span className="ml-auto text-red-400 truncate">{error.split('\n')[0]}</span>}
          </div>
        </div>
      </main>
    </div>
  );
}

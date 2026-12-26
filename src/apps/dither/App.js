import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard } from 'lucide-react';
import AppHeader from '../../shared/ui/AppHeader';
import { ToastProvider, useToast } from '../../shared/ui/Toast';
import { useAppActive } from '../../shared/navigation';
import { useClickOutside } from '../../shared/ui/controls';
import { getMostUsedColor } from '../../shared/lib/color';
import { downloadBlob, downloadText as downloadSVG } from '../../shared/lib/download';
import { parseGifFrames } from '../../shared/lib/gifDecoder';
import { DitherContext } from './DitherContext';
import {
  LAYER_KEYS, RENDER_KEYS, applyPatch, loadPresets, loadSettings, normalizeSettings, pickKeys, savePresets, saveSettings,
} from './settings';
import {
  computeFrameOverrides, previewToPngBlob, renderDitherSvg, renderGenerativeSvg, renderPreview, getDpr,
} from './pipeline';
import { useLatestRender, useLoadedImage, useShallowStable, useShortcuts } from './hooks';
import CanvasView from './components/CanvasView';
import { FrameControls, LineWidthControl, ZoomControls } from './components/CanvasToolbar';
import ColorPanel from './components/ColorPanel';
import DitherPanel from './components/DitherPanel';
import ExportPanel, { resolveSvgSource } from './components/ExportPanel';
import GenerativePanel from './components/GenerativePanel';
import LayersPanel from './components/LayersPanel';
import PresetsPanel from './components/PresetsPanel';
// The Animate page (and its Hershey fonts) loads when you first open it
const AnimatePage = lazy(() => import('./components/AnimatePage'));

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');
const MOD = IS_MAC ? '⌘' : 'Ctrl+';

const SHORTCUTS = [
  [`${MOD}O`, 'Open an image as a new layer'],
  [`${MOD}V`, 'Paste an image as a new layer'],
  [`${MOD}E`, 'Download (PNG or SVG)'],
  ['Space', 'Play / pause frames'],
  ['← →', 'Previous / next frame'],
  ['+ −', 'Zoom in / out'],
  ['0 / 1', 'Fit / actual size'],
  ['Scroll, drag', 'Pan'],
  [`${MOD}scroll, pinch`, 'Zoom at cursor'],
  ['R', 'Random seed (generative)'],
  ['Esc', 'Cancel picking a center'],
  ['Double-click a label', 'Reset a slider'],
];

const baseName = (file) => (file?.name || 'export').replace(/\.[^.]+$/, '');
const frameSuffix = (i) => `frame-${String(i + 1).padStart(3, '0')}`;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const newId = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

/** Decode an image file into a GIF-style frame { imageData, width, height, delay }. */
function fileToFrame(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      resolve({ imageData: ctx.getImageData(0, 0, c.width, c.height), width: c.width, height: c.height, delay: 10 });
      URL.revokeObjectURL(url);
    };
    img.onerror = reject;
    img.src = url;
  });
}

function frameToCanvas(frame) {
  const c = document.createElement('canvas');
  c.width = frame.width;
  c.height = frame.height;
  c.getContext('2d').putImageData(frame.imageData, 0, 0);
  return c;
}

function ShortcutsButton() {
  const [open, setOpen] = useState(false);
  const btnRef = useRef(null);
  const popRef = useRef(null);
  useClickOutside(open, [btnRef, popRef], () => setOpen(false));
  return (
    <div className="relative">
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="p-1.5 rounded-md text-dither-muted-mid hover:text-dither-text hover:bg-white/[0.06] bg-transparent border-0 cursor-pointer"
        title="Keyboard shortcuts"
        aria-label="Keyboard shortcuts"
      >
        <Keyboard size={16} />
      </button>
      {open && (
        <div ref={popRef} className="absolute right-0 top-full mt-2 z-50 w-72 bg-[#1a1a1a] border border-dither-border-light rounded-lg shadow-2xl p-3 flex flex-col gap-1.5">
          {SHORTCUTS.map(([k, label]) => (
            <div key={k} className="flex items-center justify-between gap-3 text-[12px]">
              <span className="text-dither-muted-light">{label}</span>
              <kbd className="font-mono text-[11px] text-dither-text bg-white/[0.06] border border-dither-border-light rounded px-1.5 py-0.5 whitespace-nowrap">{k}</kbd>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function DitherApp() {
  const toast = useToast();
  const active = useAppActive(); // Dither stays open, with your images, behind the other apps

  // ---- Settings ---------------------------------------------------------
  const [settings, setSettings] = useState(loadSettings);
  const update = useCallback((patch) => setSettings((prev) => applyPatch(prev, typeof patch === 'function' ? patch(prev) : patch)), []);
  const set = useCallback((key, value) => update({ [key]: value }), [update]);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // Save at most a few times a second (sliders fire on every pixel), and on exit
  useEffect(() => {
    const t = setTimeout(() => saveSettings(settings), 300);
    return () => clearTimeout(t);
  }, [settings]);
  useEffect(() => {
    const flush = () => saveSettings(settingsRef.current);
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  const [animated, setAnimatedMap] = useState({});
  const setAnimated = useCallback((key, cfg) => setAnimatedMap((prev) => ({ ...prev, [key]: cfg })), []);
  const clearAnimated = useCallback((key) => setAnimatedMap((prev) => { const n = { ...prev }; delete n[key]; return n; }), []);

  const [presets, setPresets] = useState(loadPresets);
  useEffect(() => { savePresets(presets); }, [presets]);

  // ---- Image, layers and frames ------------------------------------------
  const [layers, setLayers] = useState([]); // { id, name, imageFile, imagePreviewUrl, svgUrl, svg, visible, settings }
  const [activeLayerId, setActiveLayerId] = useState(null);
  const [imageFile, setImageFile] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState(null);
  const [gifFrames, setGifFrames] = useState([]);
  const [frameIndex, setFrameIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [animateFrames, setAnimateFrames] = useState([]);
  const [isPickingCenter, setIsPickingCenter] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [dragTarget, setDragTarget] = useState(null); // null | 'new' | 'replace'
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const skipAccentSampleRef = useRef(false);
  const canvasRef = useRef(null);
  const openInputRef = useRef(null);

  const sourceImg = useLoadedImage(imagePreviewUrl, (img) => {
    if (!skipAccentSampleRef.current) {
      const hex = getMostUsedColor(img);
      if (hex) set('accentColor', hex);
    }
    skipAccentSampleRef.current = false;
  });

  const loadFramesFor = useCallback((file) => {
    setFrameIndex(0);
    setPlaying(false);
    if (file?.type === 'image/gif') {
      parseGifFrames(file).then(setGifFrames).catch(() => setGifFrames([]));
    } else {
      setGifFrames([]);
    }
  }, []);

  const showLayer = useCallback((layer) => {
    skipAccentSampleRef.current = true;
    setActiveLayerId(layer.id);
    setImageFile(layer.imageFile);
    setImagePreviewUrl(layer.imagePreviewUrl);
    update(normalizeSettings(layer.settings));
    loadFramesFor(layer.imageFile);
  }, [update, loadFramesFor]);

  /** Remember the current settings on the active layer. */
  const stashActiveLayer = useCallback(() => {
    const current = pickKeys(settingsRef.current, LAYER_KEYS);
    setLayers((prev) => prev.map((l) => (l.id === activeLayerId ? { ...l, settings: current } : l)));
  }, [activeLayerId]);

  const addImage = useCallback((file) => {
    if (!file || !file.type.startsWith('image/')) return false;
    stashActiveLayer();
    const layer = {
      id: newId('layer'),
      name: file.name || 'pasted image',
      imageFile: file,
      imagePreviewUrl: URL.createObjectURL(file),
      svgUrl: null,
      svg: null,
      visible: true,
      settings: pickKeys(settingsRef.current, LAYER_KEYS),
    };
    setLayers((prev) => [...prev, layer]);
    setActiveLayerId(layer.id);
    setImageFile(file);
    setImagePreviewUrl(layer.imagePreviewUrl);
    loadFramesFor(file);
    return true;
  }, [stashActiveLayer, loadFramesFor]);

  const replaceImage = useCallback((file) => {
    if (!file || !file.type.startsWith('image/')) return;
    if (!activeLayerId) { addImage(file); return; }
    const url = URL.createObjectURL(file);
    setLayers((prev) => prev.map((l) => {
      if (l.id !== activeLayerId) return l;
      if (l.imagePreviewUrl) URL.revokeObjectURL(l.imagePreviewUrl);
      if (l.svgUrl) URL.revokeObjectURL(l.svgUrl);
      return { ...l, name: file.name, imageFile: file, imagePreviewUrl: url, svgUrl: null, svg: null };
    }));
    setImageFile(file);
    setImagePreviewUrl(url);
    loadFramesFor(file);
  }, [activeLayerId, addImage, loadFramesFor]);

  const switchToLayer = (id) => {
    if (id === activeLayerId) return;
    const target = layersRef.current.find((l) => l.id === id);
    if (!target) return;
    stashActiveLayer();
    showLayer(target);
  };

  const removeLayer = (id) => {
    const layer = layersRef.current.find((l) => l.id === id);
    if (layer?.svgUrl) URL.revokeObjectURL(layer.svgUrl);
    const remaining = layersRef.current.filter((l) => l.id !== id);
    setLayers(remaining);
    if (id !== activeLayerId) return;
    if (remaining.length) {
      showLayer(remaining[remaining.length - 1]);
    } else {
      setActiveLayerId(null);
      setImageFile(null);
      setImagePreviewUrl(null);
      setGifFrames([]);
    }
  };

  const addFrameFromFile = async (file) => {
    if (!file?.type.startsWith('image/')) return;
    try {
      const base = gifFrames.length === 0 && imageFile ? [await fileToFrame(imageFile)] : gifFrames;
      setGifFrames([...base, await fileToFrame(file)]);
    } catch {
      toast('Could not read that image', 'error');
    }
  };

  // Load the sample image on first visit (ref guard for StrictMode)
  const defaultLoadedRef = useRef(false);
  useEffect(() => {
    if (defaultLoadedRef.current) return;
    defaultLoadedRef.current = true;
    fetch('/default.png')
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(r.statusText))))
      .then((blob) => addImage(new File([blob], 'default.png', { type: blob.type || 'image/png' })))
      .catch((err) => console.warn('Could not load default image:', err));
  }, []);

  // Revoke blob URLs on unmount
  useEffect(() => () => {
    layersRef.current.forEach((l) => {
      if (l.svgUrl) URL.revokeObjectURL(l.svgUrl);
      if (l.imagePreviewUrl) URL.revokeObjectURL(l.imagePreviewUrl);
    });
  }, []);

  // ---- Frames playback -------------------------------------------------
  const frameCanvases = useMemo(() => gifFrames.map(frameToCanvas), [gifFrames]);
  const frameCount = gifFrames.length;
  const hasFrames = frameCount > 1;

  useEffect(() => {
    if (!playing || !hasFrames || !active) return undefined;
    const delay = Math.max(16, ((gifFrames[frameIndex]?.delay || 10) * 10) / 8);
    const t = setTimeout(() => setFrameIndex((i) => (i + 1) % frameCount), delay);
    return () => clearTimeout(t);
  }, [playing, hasFrames, active, frameIndex, frameCount, gifFrames]);

  const stepFrame = (d) => {
    if (!hasFrames) return;
    setPlaying(false);
    setFrameIndex((i) => (i + d + frameCount) % frameCount);
  };

  // ---- Preview rendering -----------------------------------------------
  const source = hasFrames ? frameCanvases[Math.min(frameIndex, frameCount - 1)] : sourceImg;
  const renderSettings = useShallowStable(pickKeys(settings, RENDER_KEYS));
  const overrides = useMemo(
    () => (hasFrames ? computeFrameOverrides(animated, renderSettings, frameIndex, frameCount) : null),
    [animated, renderSettings, frameIndex, frameCount, hasFrames]
  );
  const job = useMemo(
    () => (source ? { source, settings: overrides ? { ...renderSettings, ...overrides } : renderSettings } : null),
    [source, renderSettings, overrides]
  );
  const renderJob = useCallback(async ({ source: src, settings: s }) => ({ canvas: await renderPreview(src, s), dpr: s.applyGenerative ? getDpr() : 1 }), []);
  const { result: preview, version: previewVersion, busy: rendering, error: renderError, clear: clearPreview } = useLatestRender(job, renderJob);
  useEffect(() => { if (!imageFile) clearPreview(); }, [imageFile, clearPreview]);
  useEffect(() => { if (renderError) toast(`Rendering failed: ${renderError.message || renderError}`, 'error'); }, [renderError, toast]);

  // ---- Export ----------------------------------------------------------
  /** Make the SVG(s) for the current image: one per frame for GIFs. */
  const makeSvgs = async (kind) => {
    const s = settingsRef.current;
    const base = baseName(imageFile);
    const render = kind === 'generative' ? renderGenerativeSvg : renderDitherSvg;
    const tag = kind === 'generative' ? '-generative' : '';
    if (!hasFrames) {
      const svg = await render(sourceImg, s);
      return svg ? [{ svg, name: `${base}${kind === 'generative' ? '-generative' : '-dithered'}.svg` }] : [];
    }
    const out = [];
    for (let i = 0; i < frameCount; i++) {
      const o = computeFrameOverrides(animated, s, i, frameCount);
      const svg = await render(frameCanvases[i], o ? { ...s, ...o } : s);
      if (svg) out.push({ svg, name: `${base}-${frameSuffix(i)}${tag}.svg` });
      await pause(0); // keep the UI responsive between frames
    }
    return out;
  };

  const canExport = !!imageFile && !!sourceImg;

  const handleExport = async () => {
    if (!canExport || exporting) return;
    const s = settingsRef.current;
    setExporting(true);
    try {
      if (s.exportFormat === 'png') {
        if (!preview?.canvas) return;
        const suffix = hasFrames ? `-${frameSuffix(frameIndex)}` : '';
        downloadBlob(await previewToPngBlob(preview.canvas, s), `${baseName(imageFile)}${suffix}-dithered.png`);
        return;
      }
      const kind = resolveSvgSource(s);
      if (!kind) return;
      const files = await makeSvgs(kind);
      for (const f of files) {
        downloadSVG(f.svg, f.name);
        if (files.length > 1) await pause(80);
      }
      if (files.length === 1) {
        // Keep the SVG on the layer so it can be shown as an overlay
        const url = URL.createObjectURL(new Blob([files[0].svg], { type: 'image/svg+xml' }));
        setLayers((prev) => prev.map((l) => {
          if (l.id !== activeLayerId) return l;
          if (l.svgUrl) URL.revokeObjectURL(l.svgUrl);
          return { ...l, svg: files[0].svg, svgUrl: url, visible: true };
        }));
      } else if (files.length > 1) {
        toast(`Downloaded ${files.length} SVG frames`);
      }
    } catch (err) {
      console.error('Export failed:', err);
      toast(`Export failed: ${err.message || err}`, 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleSendToAnimate = async () => {
    if (!canExport || exporting) return;
    const kind = resolveSvgSource(settingsRef.current);
    if (!kind) return;
    setExporting(true);
    try {
      const files = await makeSvgs(kind);
      const frames = files.map((f) => ({
        id: newId('al'),
        name: f.name,
        imagePreviewUrl: URL.createObjectURL(new Blob([f.svg], { type: 'image/svg+xml' })),
      }));
      setAnimateFrames((prev) => [...prev, ...frames]);
      update({ page: 'animate', animateBgColor: settingsRef.current.canvasBgColor });
      toast(`Added ${frames.length} frame${frames.length === 1 ? '' : 's'} to Animate`);
    } catch (err) {
      console.error('Send to Animate failed:', err);
      toast(`Could not make the SVG: ${err.message || err}`, 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleExportAnimate = async () => {
    try {
      const { buildAnimateGridSvgs } = await import('./animateExport');
      const pages = await buildAnimateGridSvgs(animateFrames, settingsRef.current);
      for (const p of pages) {
        downloadSVG(p.svg, p.filename);
        if (pages.length > 1) await pause(80);
      }
    } catch (err) {
      toast(`Export failed: ${err.message || err}`, 'error');
    }
  };

  // ---- Input: drop, paste, shortcuts -----------------------------------
  const handleDrop = (e) => {
    e.preventDefault();
    const target = dragTarget;
    setDragTarget(null);
    const f = e.dataTransfer.files?.[0];
    if (!f) return;
    if (!f.type.startsWith('image/')) { toast('That file is not an image', 'error'); return; }
    if (target === 'replace' && activeLayerId) replaceImage(f);
    else addImage(f);
  };

  useEffect(() => {
    if (!active) return undefined;
    const onPaste = (e) => {
      if (settingsRef.current.page !== 'dither') return;
      const file = Array.from(e.clipboardData?.files || []).find((f) => f.type.startsWith('image/'));
      if (file && addImage(file)) {
        e.preventDefault();
        toast('Pasted image as a new layer');
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [active, addImage, toast]);

  const onDitherPage = settings.page === 'dither';
  useShortcuts({
    escape: () => { if (isPickingCenter) setIsPickingCenter(false); else return false; },
    space: () => { if (!onDitherPage || !hasFrames) return false; setPlaying((p) => !p); },
    arrowleft: () => { if (!onDitherPage || !hasFrames) return false; stepFrame(-1); },
    arrowright: () => { if (!onDitherPage || !hasFrames) return false; stepFrame(1); },
    '+': () => canvasRef.current?.zoomIn(),
    '=': () => canvasRef.current?.zoomIn(),
    '-': () => canvasRef.current?.zoomOut(),
    '0': () => canvasRef.current?.fit(),
    '1': () => canvasRef.current?.actualSize(),
    r: () => { if (!settings.applyGenerative) return false; set('generativeSeed', Math.floor(Math.random() * 10000)); },
    'mod+e': () => (onDitherPage ? handleExport() : handleExportAnimate()),
    'mod+o': () => openInputRef.current?.click(),
  }, active);

  const ctx = useMemo(
    () => ({ settings, set, update, animated, setAnimated, clearAnimated, showAnim: hasFrames }),
    [settings, set, update, animated, setAnimated, clearAnimated, hasFrames]
  );

  const overlays = layers.filter((l) => l.visible && l.svgUrl).map((l) => l.svgUrl);

  return (
    <DitherContext.Provider value={ctx}>
      <div
        className={`h-screen min-h-0 flex flex-col overflow-hidden bg-dither-bg text-dither-text ${dragTarget ? 'bg-white/[0.02]' : ''}`}
        onDragOver={(e) => { e.preventDefault(); if (!dragTarget && onDitherPage) setDragTarget('new'); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragTarget(null); }}
        onDrop={onDitherPage ? handleDrop : (e) => e.preventDefault()}
      >
        <AppHeader
          tabs={[{ id: 'dither', label: 'Dither' }, { id: 'animate', label: `Animate${animateFrames.length ? ` (${animateFrames.length})` : ''}` }]}
          activeTab={settings.page}
          onTabChange={(p) => set('page', p)}
        >
          <ShortcutsButton />
        </AppHeader>

        {settings.page === 'animate' && (
          <Suspense fallback={<div className="flex-1" />}>
            <AnimatePage frames={animateFrames} setFrames={setAnimateFrames} onExport={handleExportAnimate} />
          </Suspense>
        )}

        <main className={`flex-1 flex min-h-0 ${onDitherPage ? '' : 'hidden'}`}>
          <aside className="w-[260px] flex-shrink-0 min-h-0 border-r border-dither-border flex flex-col">
            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-4 flex flex-col gap-4">
              <div className="flex gap-2">
                <label
                  className={`relative flex-1 border rounded-md py-2 px-3 text-center cursor-pointer transition-colors border-dither-border-active ${dragTarget === 'replace' ? 'bg-white/[0.07]' : 'hover:bg-white/[0.04]'} ${!activeLayerId ? 'opacity-40 pointer-events-none' : ''}`}
                  onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); setDragTarget('replace'); }}
                  onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDragTarget('replace'); }}
                  onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragTarget('new'); }}
                  title="Swap the image of the current layer, keeping its settings"
                >
                  <input type="file" accept="image/*" onChange={(e) => { if (e.target.files?.[0]) { replaceImage(e.target.files[0]); e.target.value = ''; } }} className="absolute inset-0 opacity-0 cursor-pointer w-full h-full" />
                  <span className={`text-[12px] ${dragTarget === 'replace' ? 'text-dither-text' : 'text-dither-muted-mid'}`}>Replace</span>
                </label>
                <label
                  className={`relative flex-1 border-2 border-dashed rounded-md py-2 px-3 text-center cursor-pointer transition-colors ${dragTarget === 'new' ? 'border-dither-border-light bg-white/[0.07]' : dragTarget === 'replace' ? 'opacity-40 border-dither-border' : 'border-dither-border-active hover:bg-white/[0.04]'}`}
                  onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); setDragTarget('new'); }}
                  onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
                  title={`Open an image as a new layer (${MOD}O), or paste one (${MOD}V)`}
                >
                  <input ref={openInputRef} type="file" accept="image/*" onChange={(e) => { if (e.target.files?.[0]) { addImage(e.target.files[0]); e.target.value = ''; } }} className="absolute inset-0 opacity-0 cursor-pointer w-full h-full" />
                  <span className={`text-[12px] ${dragTarget === 'new' ? 'text-dither-text' : 'text-dither-muted-mid'}`}>New layer</span>
                </label>
              </div>
              <ColorPanel />
            </div>
            <PresetsPanel
              presets={presets}
              onSave={(name) => setPresets((prev) => [...prev, { id: Date.now(), name, settings: { ...settingsRef.current, animateKentos: [] } }])}
              onApply={(preset) => {
                const { page: _page, ...rest } = normalizeSettings(preset.settings);
                update(rest);
                toast(`Applied “${preset.name}”`);
              }}
              onDelete={(preset) => setPresets((prev) => prev.filter((p) => p.id !== preset.id))}
            />
            <LayersPanel
              layers={layers}
              activeLayerId={activeLayerId}
              onSelect={switchToLayer}
              onToggleVisible={(id) => setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l)))}
              onRemove={removeLayer}
            />
          </aside>

          <CanvasView
            ref={canvasRef}
            output={imageFile ? preview?.canvas : null}
            outputVersion={previewVersion}
            pixelRatio={preview?.dpr || 1}
            pixelated={!settings.applyGenerative}
            background={settings.canvasBgColor}
            overlays={overlays}
            busy={rendering || exporting}
            isPickingCenter={isPickingCenter}
            onPickCenter={(x, y) => { update({ generativeCenterX: x, generativeCenterY: y }); setIsPickingCenter(false); }}
            emptyHint="Drop an image anywhere, paste one, or use New layer"
          >
            {({ scale, fit }) => imageFile && (
              <>
                <FrameControls
                  frameCount={frameCount}
                  frameIndex={frameIndex}
                  playing={playing}
                  onTogglePlay={() => setPlaying((p) => !p)}
                  onStep={stepFrame}
                  onAddFrame={addFrameFromFile}
                />
                <ZoomControls
                  scale={scale}
                  fit={fit}
                  onZoomIn={() => canvasRef.current?.zoomIn()}
                  onZoomOut={() => canvasRef.current?.zoomOut()}
                  onFit={() => canvasRef.current?.fit()}
                  onActual={() => canvasRef.current?.actualSize()}
                  onSetZoom={(z) => canvasRef.current?.setZoom(z)}
                />
                <LineWidthControl value={settings.strokeWidth} onChange={(v) => set('strokeWidth', v)} />
              </>
            )}
          </CanvasView>

          <aside className="w-[260px] flex-shrink-0 min-h-0 border-l border-dither-border flex flex-col">
            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-4 flex flex-col gap-5">
              <DitherPanel />
              <div className="border-t border-dither-border" />
              <GenerativePanel isPickingCenter={isPickingCenter} onPickCenter={() => setIsPickingCenter((v) => !v)} />
            </div>
            <div className="flex-shrink-0 border-t border-dither-border p-4 max-h-[55vh] overflow-y-auto">
              <ExportPanel
                frameCount={frameCount}
                busy={exporting}
                canExport={canExport}
                onExport={handleExport}
                onSendToAnimate={handleSendToAnimate}
              />
            </div>
          </aside>
        </main>
      </div>
    </DitherContext.Provider>
  );
}

export default function AppDither() {
  return (
    <ToastProvider>
      <DitherApp />
    </ToastProvider>
  );
}

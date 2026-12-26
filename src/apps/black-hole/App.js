import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Dices, Download, Image as ImageIcon, Pause, Play, RotateCcw } from 'lucide-react';
import AppHeader from '../../shared/ui/AppHeader';
import Slider from '../../shared/ui/Slider';
import { Button, IconButton, Section, Segmented, Select, Toggle } from '../../shared/ui/controls';
import { downloadBlob, downloadText } from '../../shared/lib/download';
import { buildDots, measureView, seedCount } from './dots';
import { createRenderer } from './renderer';
import { MIXES, randomInks, resampleInks } from './mix';
import { buildSvg } from './exportSvg';
import {
  DEFAULTS, MAX_COLORS, PAPERS, clean, loadSettings, paperColor, paperSize, shiftInks, storeSettings, viewOf,
} from './settings';

const PAD = 24;
const TIME_RATE = 20; // simulated time (in M) per second at speed 1
const START_TIME = 400;

const hasDefaultInks = (s) => s.inks.join() === shiftInks(s.colors, s.dark).join();
// Keep the current palette when the number of pens changes.
const withPens = (s, n) => (s.colors === 1 || n === 1 || hasDefaultInks(s) ? shiftInks(n, s.dark) : resampleInks(s.inks, n));

export default function App() {
  const [settings, setSettings] = useState(loadSettings);
  const [playing, setPlaying] = useState(true);
  const [error, setError] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [box, setBox] = useState(null);
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const simRef = useRef(null);
  const dragRef = useRef(null);
  const live = useRef({});
  live.current.settings = settings;
  live.current.playing = playing;

  const set = useCallback((patch) => setSettings((s) => clean({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) })), []);
  const slider = (key, label, min, max, step, unit) => (
    <Slider
      label={label}
      min={min}
      max={max}
      step={step}
      unit={unit}
      value={settings[key]}
      defaultValue={DEFAULTS[key]}
      onChange={(v) => set({ [key]: v })}
    />
  );

  // The simulation: one renderer and one animation loop for the app's lifetime.
  useEffect(() => {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:100%';
    canvasRef.current.appendChild(canvas);
    const sim = { canvas, time: START_TIME, dots: null, measure: null, key: null, dirty: true };
    let raf = 0;
    let last = performance.now();

    const start = () => {
      sim.renderer = createRenderer(canvas);
      if (sim.dots) sim.renderer.setDots(sim.dots);
      sim.dirty = true;
    };
    // Bring dots and measurements in line with the current settings.
    sim.update = () => {
      const s = live.current.settings;
      const seeds = seedCount(s.trail);
      if (!sim.dots || sim.dots.rOut !== s.rOut || sim.dots.seeds !== seeds) {
        sim.dots = buildDots(s.rOut, seeds);
        sim.renderer.setDots(sim.dots);
        sim.key = null;
      }
      const view = viewOf(s);
      if (sim.key !== s) {
        sim.measure = measureView(sim.dots, view);
        sim.key = s;
        sim.dirty = true;
      }
      return { s, view };
    };
    sim.render = () => {
      const { s, view } = sim.update();
      sim.renderer.draw({
        view,
        measure: sim.measure,
        time: sim.time,
        dotPx: (s.pen * canvas.width) / paperSize(s)[0],
        paper: paperColor(s),
        inks: s.inks,
      });
      sim.dirty = false;
    };
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!sim.renderer) return;
      const s = live.current.settings;
      const moving = live.current.playing && s.speed > 0;
      if (moving) sim.time += dt * s.speed * TIME_RATE;
      if (moving || sim.dirty || sim.key !== s) sim.render();
    };
    const onLost = (e) => {
      e.preventDefault();
      sim.renderer = null;
    };
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', start);

    try {
      start();
      raf = requestAnimationFrame(frame);
    } catch (e) {
      setError(e.message);
    }
    simRef.current = sim;
    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', start);
      if (sim.renderer) {
        sim.renderer.dispose();
        const gl = canvas.getContext('webgl2');
        const ext = gl && gl.getExtension('WEBGL_lose_context');
        if (ext) ext.loseContext();
      }
      canvas.remove();
      simRef.current = null;
    };
  }, []);

  // Fit the sheet of paper into the window.
  const [paperW, paperH] = paperSize(settings);
  useEffect(() => {
    const stage = stageRef.current;
    const fit = () => {
      const k = Math.min((stage.clientWidth - 2 * PAD) / paperW, (stage.clientHeight - 2 * PAD) / paperH);
      const w = Math.max(50, Math.floor(paperW * k));
      const h = Math.max(50, Math.floor(paperH * k));
      setBox({ w, h });
      const sim = simRef.current;
      if (!sim) return;
      const dpr = window.devicePixelRatio || 1;
      sim.canvas.width = Math.round(w * dpr);
      sim.canvas.height = Math.round(h * dpr);
      sim.dirty = true;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [paperW, paperH]);

  useEffect(() => {
    const t = setTimeout(() => storeSettings(settings), 300);
    return () => clearTimeout(t);
  }, [settings]);

  // Scroll to zoom (needs a non-passive listener) and space to pause.
  useEffect(() => {
    const stage = stageRef.current;
    const onWheel = (e) => {
      e.preventDefault();
      set((s) => ({ zoom: s.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)) }));
    };
    const onKey = (e) => {
      if (e.code !== 'Space' || e.target.closest?.('input:not([type=range]), select, textarea, button')) return;
      e.preventDefault();
      setPlaying((p) => !p);
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey);
    return () => {
      stage.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
    };
  }, [set]);

  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    dragRef.current = { x: e.clientX, y: e.clientY };
    set((s) => ({ tilt: s.tilt - dy * 0.2, roll: s.roll - dx * 0.1 }));
  };

  const mix = MIXES.find((m) => m.id === settings.mix);
  const fileName = (ext) => `black-hole-${Math.round(settings.tilt)}deg.${ext}`;
  const exportSvg = () => {
    const sim = simRef.current;
    if (!sim || !sim.renderer || exporting) return;
    setExporting(true);
    const { time } = sim;
    // Let the button repaint before the main thread gets busy.
    setTimeout(() => {
      try {
        const { s } = sim.update();
        downloadText(buildSvg(s, sim.dots, sim.measure, time).svg, fileName('svg'));
      } catch (e) {
        setError(`Export failed: ${e.message}`);
      }
      setExporting(false);
    }, 30);
  };
  const exportPng = () => {
    const sim = simRef.current;
    if (!sim || !sim.renderer) return;
    sim.render();
    sim.canvas.toBlob((blob) => blob && downloadBlob(blob, fileName('png')), 'image/png');
  };

  return (
    <div className="h-screen min-h-0 flex flex-col overflow-hidden bg-dither-bg text-dither-text">
      <AppHeader>
        <IconButton title={playing ? 'Pause (space)' : 'Play (space)'} onClick={() => setPlaying((p) => !p)} className="!w-8 !h-8">
          {playing ? <Pause size={14} /> : <Play size={14} />}
        </IconButton>
        <IconButton title="Reset everything" onClick={() => set({ ...DEFAULTS })} className="!w-8 !h-8">
          <RotateCcw size={14} />
        </IconButton>
        <IconButton title="Save PNG" onClick={exportPng} className="!w-8 !h-8">
          <ImageIcon size={14} />
        </IconButton>
        <Button variant="primary" onClick={exportSvg} disabled={exporting} className="!py-1.5 !px-3 !text-xs">
          <Download size={14} /> {exporting ? 'Exporting…' : 'SVG'}
        </Button>
      </AppHeader>
      <main className="flex-1 flex min-h-0">
        <aside className="w-[260px] flex-shrink-0 border-r border-dither-border overflow-y-auto p-4 flex flex-col gap-6">
          <Section title="View">
            {slider('tilt', 'Tilt', 0, 89, 0.1, '°')}
            {slider('roll', 'Roll', -180, 180, 0.1, '°')}
            {slider('zoom', 'Zoom', 0.4, 12, 0.01, '×')}
          </Section>
          <Section title="Disk">
            {slider('speed', 'Speed', 0, 5, 0.01, '×')}
            {slider('rOut', 'Size', 15, 200, 1)}
            {slider('contrast', 'Contrast', 0.2, 2, 0.01)}
            <Toggle label="Photon ring" checked={settings.ring} onChange={(ring) => set({ ring })} />
          </Section>
          <Section title="Marks">
            {slider('amount', 'Dots', 2000, 200000, 1000)}
            {slider('trail', 'Trail', 0, 60, 0.5)}
            {slider('scatter', 'Scatter', 0, 1, 0.01)}
          </Section>
          <Section
            title="Pens"
            actions={(
              <IconButton title="Random inks" onClick={() => set((s) => ({ inks: randomInks(s.colors, s.dark) }))}>
                <Dices size={13} />
              </IconButton>
            )}
          >
            {slider('pen', 'Width', 0.1, 1.5, 0.05, ' mm')}
            <Slider
              label="Colours"
              min={1}
              max={MAX_COLORS}
              value={settings.colors}
              defaultValue={1}
              onChange={(v) => {
                const colors = Math.max(1, Math.min(MAX_COLORS, Math.round(v)));
                set((s) => ({ colors, inks: withPens(s, colors) }));
              }}
            />
            <div className="flex flex-wrap gap-1.5">
              {settings.inks.map((c, i) => (
                <input
                  key={i}
                  type="color"
                  value={c}
                  aria-label={`Pen ${i + 1}`}
                  title={`Pen ${i + 1}`}
                  onChange={(e) => set((s) => ({ inks: s.inks.map((x, k) => (k === i ? e.target.value : x)) }))}
                  className="w-6 h-6 p-0 border border-dither-border rounded cursor-pointer bg-dither-panel"
                />
              ))}
            </div>
            <Select
              label="Mix"
              value={settings.mix}
              // A mix needs at least two pens to show.
              onChange={(mix) => set((s) => (s.colors > 1 ? { mix } : { mix, colors: 4, inks: withPens(s, 4) }))}
              options={MIXES.map((m) => ({ value: m.id, label: m.label }))}
            />
            {!mix.random && settings.colors > 1 && slider('blend', 'Blend', 0, 1, 0.01)}
          </Section>
          <Section title="Paper">
            <Select
              value={settings.paper}
              onChange={(paper) => set({ paper })}
              options={Object.keys(PAPERS).map((p) => ({ value: p, label: p }))}
            />
            <Segmented
              value={settings.portrait}
              onChange={(portrait) => set({ portrait })}
              options={[{ value: false, label: 'Landscape' }, { value: true, label: 'Portrait' }]}
            />
            <Segmented
              value={settings.dark}
              onChange={(dark) => set((s) => ({ dark, inks: hasDefaultInks(s) ? shiftInks(s.colors, dark) : s.inks }))}
              options={[{ value: true, label: 'Black' }, { value: false, label: 'White' }]}
            />
          </Section>
        </aside>
        <div
          ref={stageRef}
          className="flex-1 min-w-0 min-h-0 relative flex items-center justify-center bg-black cursor-grab active:cursor-grabbing touch-none"
          onPointerDown={(e) => {
            dragRef.current = { x: e.clientX, y: e.clientY };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={onPointerMove}
          onPointerUp={() => { dragRef.current = null; }}
          onPointerCancel={() => { dragRef.current = null; }}
        >
          <div ref={canvasRef} style={box ? { width: box.w, height: box.h } : undefined} />
          {error && <p role="alert" className="absolute bottom-4 left-4 right-4 text-center text-xs text-red-400">{error}</p>}
        </div>
      </main>
    </div>
  );
}

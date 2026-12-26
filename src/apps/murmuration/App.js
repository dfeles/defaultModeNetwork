import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Shuffle, SlidersHorizontal } from 'lucide-react';
import { HomeLink } from '../../shared/ui/AppHeader';
import AppMenu from '../../shared/ui/AppMenu';
import { ToastProvider, useToast } from '../../shared/ui/Toast';
import { downloadBlob, downloadText } from '../../shared/lib/download';
import { Engine, UnsupportedError } from './engine/engine';
import { DEFAULTS, MAX_PEOPLE, MIN_PEOPLE, SCENES } from './scenes';
import { THEMES } from './themes';
import { Notebook, notebookSvg } from './notebook';
import { threadsSvg } from './exportSvg';
import useMicrophone from './useMicrophone';
import NotebookPage from './components/NotebookPage';
import Tuning from './components/Tuning';
import './murmuration.css';

const JOURNEY_SECONDS = 40;
const PLOT_LIMIT = 3000; // more threads than this and a pen plot takes days
const FOLLOWING = 0.35; // past this the app is about a person, not the group

const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];
const sceneById = (id) => SCENES.find((s) => s.id === id) || SCENES[0];
const settingsFor = (scene) => {
  const { reseed, ...mind } = scene.mind;
  return { ...DEFAULTS, ...mind };
};

// ?scene=camps&people=250000&paper=notebook opens a particular moment
const readAddress = () => {
  const q = new URLSearchParams(window.location.search);
  const people = parseInt(q.get('people'), 10);
  return {
    scene: sceneById(q.get('scene')).id,
    people: Number.isFinite(people) ? Math.min(MAX_PEOPLE, Math.max(MIN_PEOPLE, people)) : 20000,
    paper: THEMES.some((t) => t.id === q.get('paper')) ? q.get('paper') : null,
  };
};

const COLOR_KEYS = ['paperTop', 'paperBottom', 'inkA', 'inkMid', 'inkB', 'inkSpark'];
const easeTheme = (from, to, k) => {
  const mix = (a, b) => a + (b - a) * k;
  const out = { glow: mix(from.glow, to.glow), grain: mix(from.grain, to.grain) };
  COLOR_KEYS.forEach((key) => { out[key] = from[key].map((v, i) => mix(v, to[key][i])); });
  return out;
};

function Murmuration() {
  const toast = useToast();
  const start = useMemo(readAddress, []);
  const canvas = useRef(null);
  const engine = useRef(null);
  const [failure, setFailure] = useState(null);
  const [sceneId, setSceneId] = useState(start.scene);
  const [people, setPeople] = useState(start.people);
  const [peopleDraft, setPeopleDraft] = useState(start.people);
  const [paper, setPaper] = useState(start.paper);
  const [settings, setSettings] = useState(() => settingsFor(sceneById(start.scene)));
  const [zoom, setZoom] = useState(0);
  const [paused, setPaused] = useState(false);
  const [journey, setJourney] = useState(false);
  const [tuning, setTuning] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [holding, setHolding] = useState(null);
  const notebook = useMemo(() => new Notebook(), []);

  const scene = sceneById(sceneId);
  const theme = themeById(paper || scene.paper);
  const following = zoom > FOLLOWING;

  // What the animation loop reads, without restarting it on every change
  const live = useRef({});
  Object.assign(live.current, { settings, theme, zoom, paused });
  const set = useCallback((patch) => setSettings((s) => ({ ...s, ...patch })), []);

  // ---- the machine ----------------------------------------------------------

  useEffect(() => {
    let stopped = false;
    let raf;
    let instance;

    const run = (e) => {
      let last = performance.now();
      let owed = 0;
      let inFlight = 0;
      let slow = 0;
      let quality = 1;
      let warned = false;
      let weather = 0;
      let shown = live.current.theme;

      e.onSense = (mind) => notebook.observe(mind);

      const tick = (now) => {
        raf = requestAnimationFrame(tick);
        if (document.hidden) { last = now; return; }
        if (inFlight > 1) return; // the GPU is still busy with the last two frames
        const elapsed = Math.min(0.1, (now - last) / 1000);
        last = now;
        const { settings: s, theme: t, zoom: z, paused: p } = live.current;

        // Give up resolution first, then threads, before asking for a smaller group.
        slow = elapsed > 0.03 ? slow + 1 : Math.max(0, slow - 2);
        if (slow > 45) {
          slow = 0;
          if (quality > 0.55) quality *= 0.8;
          else if (e.trailShare > 0.3) e.trailShare *= 0.6;
          else if (!warned) {
            warned = true;
            toast('This group is a lot for your GPU. A smaller one will move more smoothly.');
          }
        }
        const ratio = Math.min(2, window.devicePixelRatio || 1) * quality;
        e.resize(canvas.current.clientWidth * ratio, canvas.current.clientHeight * ratio);

        shown = easeTheme(shown, t, 1 - Math.exp(-elapsed * 2.2));
        e.theme = shown;
        e.settings = s;
        e.view.zoom += (z - e.view.zoom) * (1 - Math.exp(-elapsed * 3.2));
        if (Math.abs(z - e.view.zoom) < 0.0005) e.view.zoom = z;

        let steps = 0;
        if (!p) {
          owed += elapsed * 60;
          steps = Math.min(2, Math.floor(owed + 0.2));
          owed = Math.max(-0.5, Math.min(1, owed - steps));
          weather += elapsed;
          if (s.weather > 0 && weather > s.weather) {
            weather = 0;
            const near = () => (Math.random() - 0.5) * 1.2;
            e.strike(near(), near(), 1 + Math.floor(Math.random() * 3));
          }
        }
        inFlight += 1;
        e.frame(steps);
        e.device.queue.onSubmittedWorkDone().then(() => { inFlight -= 1; }, () => {});
      };
      raf = requestAnimationFrame(tick);
    };

    Engine.create(canvas.current)
      .then((e) => {
        if (stopped) { e.destroy(); return; }
        instance = e;
        engine.current = e;
        e.setCount(start.people);
        e.reseed = sceneById(start.scene).mind.reseed || 0;
        e.device.lost.then(() => { if (!stopped) setFailure('lost'); });
        e.device.addEventListener('uncapturederror', (event) => console.error(event.error.message));
        run(e);
      })
      .catch((error) => {
        if (stopped) return;
        if (!(error instanceof UnsupportedError)) console.error(error);
        setFailure(error instanceof UnsupportedError ? 'unsupported' : 'lost');
      });

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      engine.current = null;
      if (instance) instance.destroy();
    };
  }, [notebook, start, toast]);

  // ---- choices --------------------------------------------------------------

  const chooseScene = useCallback((id) => {
    const next = sceneById(id);
    setSceneId(id);
    setSettings(settingsFor(next));
    if (engine.current) engine.current.reseed = next.mind.reseed || 0;
  }, []);

  const choosePeople = useCallback((count) => {
    setPeople(count);
    setPeopleDraft(count);
    if (engine.current) engine.current.setCount(count);
  }, []);

  // Resizing the group rebuilds it, so wait until the slider rests.
  useEffect(() => {
    if (peopleDraft === people) return undefined;
    const timer = setTimeout(() => choosePeople(peopleDraft), 220);
    return () => clearTimeout(timer);
  }, [peopleDraft, people, choosePeople]);

  useEffect(() => {
    const q = new URLSearchParams({ scene: sceneId, people });
    if (paper) q.set('paper', paper);
    try {
      window.history.replaceState(null, '', `?${q}`);
    } catch (e) {
      // Embedded previews don't allow changing the address; the app works without it.
    }
  }, [sceneId, people, paper]);

  const turnScene = useCallback((by) => {
    const i = SCENES.findIndex((s) => s.id === sceneId);
    chooseScene(SCENES[(i + by + SCENES.length) % SCENES.length].id);
  }, [sceneId, chooseScene]);

  useEffect(() => {
    if (!journey) return undefined;
    const timer = setTimeout(() => turnScene(1), JOURNEY_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [journey, turnScene]);

  const strikeAnywhere = useCallback((size) => {
    const spot = () => (Math.random() - 0.5) * 1.2;
    if (engine.current) engine.current.strike(spot(), spot(), size);
  }, []);
  const micError = useCallback((message) => toast(message, 'error'), [toast]);
  const [listening, listen] = useMicrophone(strikeAnywhere, micError);

  const nextPerson = useCallback(() => {
    if (engine.current) engine.current.followSomeone();
  }, []);

  // ---- saving ---------------------------------------------------------------

  const savePng = async () => {
    try {
      downloadBlob(await engine.current.toPng(2), `murmuration-${sceneId}.png`);
    } catch (e) {
      console.error(e);
      toast('The image could not be saved. Try a smaller window.', 'error');
    }
  };

  const saveSvg = async () => {
    try {
      if (following) {
        const { colors } = theme;
        const svg = notebookSvg(notebook, { width: 1400, height: 480, ink: colors.inkMid, accent: theme.accent, paper: colors.paperBottom });
        downloadText(svg, 'murmuration-notebook.svg');
      } else {
        downloadText(threadsSvg(await engine.current.readThreads(PLOT_LIMIT), theme), `murmuration-${sceneId}.svg`);
      }
    } catch (e) {
      console.error(e);
      toast('The drawing could not be saved. Try again in a moment.', 'error');
    }
  };

  // ---- touching the group ---------------------------------------------------

  const pointers = useRef(new Map());
  const gesture = useRef(null);

  const onPointerDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.current.size === 1) {
      gesture.current = { x: e.clientX, y: e.clientY, at: performance.now(), moved: false };
      setHolding([e.clientX, e.clientY]);
    } else {
      if (gesture.current) gesture.current.moved = true;
      setHolding(null);
    }
  };

  const onPointerMove = (e) => {
    const was = pointers.current.get(e.pointerId);
    if (!was || !engine.current) return;
    const all = pointers.current;
    if (all.size === 2) {
      const other = [...all.entries()].find(([id]) => id !== e.pointerId)[1];
      const before = Math.hypot(was[0] - other[0], was[1] - other[1]);
      const after = Math.hypot(e.clientX - other[0], e.clientY - other[1]);
      setZoom((z) => Math.min(1, Math.max(0, z + (after - before) * 0.004)));
    } else if (gesture.current) {
      const g = gesture.current;
      if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) > 6) {
        g.moved = true;
        setHolding(null);
      }
      if (g.moved) {
        const box = e.currentTarget.getBoundingClientRect();
        engine.current.pointer = [((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2];
      }
    }
    all.set(e.pointerId, [e.clientX, e.clientY]);
  };

  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId);
    if (engine.current) engine.current.pointer = null;
    const g = gesture.current;
    if (pointers.current.size > 0) return;
    setHolding(null);
    gesture.current = null;
    if (!g || g.moved || e.type === 'pointercancel' || !engine.current) return;
    const box = e.currentTarget.getBoundingClientRect();
    const held = performance.now() - g.at;
    engine.current.strike(
      ((e.clientX - box.left) / box.width) * 2 - 1,
      1 - ((e.clientY - box.top) / box.height) * 2,
      held < 300 ? 1 : held < 900 ? 2 : 3
    );
  };

  useEffect(() => {
    const el = canvas.current;
    const onWheel = (e) => {
      e.preventDefault();
      setZoom((z) => Math.min(1, Math.max(0, z - e.deltaY * (e.ctrlKey ? 0.006 : 0.0009))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (e.key === ' ') {
        if (e.target.tagName === 'BUTTON') return;
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.key === 'h') setHidden((v) => !v);
      else if (e.key === 'n') nextPerson();
      else if (e.key === 'ArrowRight') turnScene(1);
      else if (e.key === 'ArrowLeft') turnScene(-1);
      else if (e.key === 'j') setJourney((v) => !v);
      else if (e.key === 'Escape') setHidden(false);
      else if (SCENES[Number(e.key) - 1]) chooseScene(SCENES[Number(e.key) - 1].id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chooseScene, turnScene, nextPerson]);

  // ---- page -----------------------------------------------------------------

  const ink = useMemo(() => ({
    ink: theme.dark ? '#f1eee6' : '#17171c',
    accent: theme.accent,
  }), [theme]);
  const style = {
    '--ink': ink.ink,
    '--paper': theme.colors.paperBottom,
    '--accent': ink.accent,
  };

  if (failure) {
    return (
      <main className="mm-failure">
        <div className="mm-home"><HomeLink /><AppMenu /></div>
        {failure === 'unsupported' ? (
          <>
            <h1>This browser can’t run the murmuration</h1>
            <p>It needs WebGPU. Try Chrome or Edge, Safari 26 or later, or a current Firefox on Windows or an Apple silicon Mac.</p>
          </>
        ) : (
          <>
            <h1>The murmuration stopped</h1>
            <p>The graphics card gave up, often because the group was too large for it. Start again with fewer people.</p>
            <a href="?people=20000">Start again with 20,000</a>
          </>
        )}
      </main>
    );
  }

  return (
    <main className={`mm ${theme.dark ? 'mm-dark' : 'mm-light'} ${hidden ? 'mm-bare' : ''}`} style={style}>
      <canvas
        ref={canvas}
        className="mm-canvas"
        aria-label="The murmuration"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
      {holding && (
        <span className="mm-hold" style={{ left: holding[0], top: holding[1] }} aria-hidden="true"><i /><i /><i /></span>
      )}

      <div className="mm-home"><HomeLink /><AppMenu /></div>
      <button type="button" className="mm-menu" onClick={() => setTuning((v) => !v)} aria-pressed={tuning} title="Settings" aria-label="Settings">
        <SlidersHorizontal size={17} />
      </button>

      <NotebookPage notebook={notebook} theme={ink} hidden={!following || hidden} />

      <nav className="mm-scene" aria-label="Scene">
        {following ? (
          <button type="button" onClick={nextPerson} title="Follow someone else (N)" aria-label="Follow someone else"><Shuffle size={16} /></button>
        ) : (
          <>
            <button type="button" onClick={() => turnScene(-1)} title="Previous scene (←)" aria-label="Previous scene"><ChevronLeft size={16} /></button>
            <span aria-live="polite">{scene.name}</span>
            <button type="button" onClick={() => turnScene(1)} title="Next scene (→)" aria-label="Next scene"><ChevronRight size={16} /></button>
          </>
        )}
      </nav>

      {tuning && !hidden && (
        <Tuning
          scene={scene} chooseScene={chooseScene}
          people={peopleDraft} setPeople={setPeopleDraft} zoom={zoom} setZoom={setZoom}
          settings={settings} set={set} paper={paper} setPaper={setPaper}
          listening={listening} onListen={listen} onPng={savePng} onSvg={saveSvg}
        />
      )}
    </main>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <Murmuration />
    </ToastProvider>
  );
}

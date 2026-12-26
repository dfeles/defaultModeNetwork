import React from 'react';
import { COLOR_MODES, SCENES, groupName, toCount, toSlider } from '../scenes';
import Compass from './Compass';
import { THEMES } from '../themes';

function Range({ label, hint, value, min, max, step = 0.01, format, onChange }) {
  return (
    <label className="mm-range" title={hint}>
      <span>{label}</span>
      <output>{format ? format(value) : value.toFixed(2)}</output>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
    </label>
  );
}

const percent = (v) => `${Math.round(v * 100)}%`;
const hears = (v) => (v >= 2 ? 'everyone' : v < 0.7 ? 'the like-minded' : 'most people');
const seconds = (v) => (v ? `every ${v}s` : 'never');

const MIND = [
  { key: 'spread', label: 'Difference', min: 0, max: 1, format: percent, hint: 'How unlike each other people are' },
  { key: 'committed', label: 'Committed', min: 0, max: 0.6, format: percent, hint: 'People who will never change their mind. In The quarter, try either side of 25%' },
  { key: 'tolerance', label: 'Listens to', min: 0.2, max: 2.1, format: hears, hint: 'How far an opinion can be from yours and still reach you' },
  { key: 'influence', label: 'Influence', min: 0, max: 2, hint: 'How quickly people take on what they hear' },
  { key: 'sync', label: 'Shared rhythm', min: 0, max: 5, hint: 'How strongly inner rhythms pull on each other' },
  { key: 'contagion', label: 'Contagion', min: 0, max: 2, hint: 'How easily a shock passes from one person to the next' },
  { key: 'weather', label: 'Events', min: 0, max: 30, step: 1, format: seconds, hint: 'How often something happens by itself' },
];
const GROUPS = [
  { key: 'groups', label: 'Groups', min: 0, max: 12, step: 1, format: (v) => v || 'none', hint: 'How many groups people belong to' },
  { key: 'stretch', label: 'Stretch', min: 1, max: 4, hint: 'Round and compact, or long and thin' },
  { key: 'wander', label: 'Wandering', min: 0, max: 2 },
  { key: 'pace', label: 'Pace', min: 0.2, max: 2 },
];
const DRAWING = [
  { key: 'trails', label: 'Threads', min: 0, max: 2.5, hint: 'Everyone’s memory of where they have been' },
  { key: 'memory', label: 'Memory', min: 0.05, max: 1, format: percent, hint: 'How far back each line reaches' },
  { key: 'threads', label: 'Thread count', min: 0.02, max: 1, format: percent },
  { key: 'brush', label: 'Brush', min: 0, max: 12, step: 0.5, hint: 'Width of the few thick strokes' },
  { key: 'birds', label: 'Individuals', min: 0, max: 2.5 },
  { key: 'birdSize', label: 'Size', min: 0.4, max: 4 },
  { key: 'ties', label: 'Ties', min: 0, max: 1, hint: 'Lines to the three nearest neighbours' },
  { key: 'pulse', label: 'Pulse', min: 0, max: 1, hint: 'Show each person’s inner rhythm as light' },
];

export default function Tuning({
  scene, chooseScene, people, setPeople, zoom, setZoom, settings, set, paper, setPaper, listening, onListen, onPng, onSvg,
}) {
  const sliders = (list) =>
    list.map(({ key, ...rest }) => <Range key={key} {...rest} value={settings[key]} onChange={(v) => set({ [key]: v })} />);
  return (
    <aside className="mm-tuning" aria-label="Settings">
      <div className="mm-scenes">
        {SCENES.map((s) => (
          <button key={s.id} type="button" aria-pressed={s.id === scene.id} onClick={() => chooseScene(s.id)}>{s.name}</button>
        ))}
      </div>
      <p className="mm-line">
        {scene.line} <a href={scene.source.href} target="_blank" rel="noopener noreferrer">{scene.source.label}</a>
      </p>

      <Range label="People" value={toSlider(people)} min={0} max={1} step={0.001} format={() => `${people.toLocaleString('en')}, ${groupName(people)}`} onChange={(v) => setPeople(toCount(v))} />
      <Range label="Closeness" value={zoom} min={0} max={1} step={0.001} format={(v) => (v < 0.35 ? 'collective' : 'individual')} hint="Or scroll on the drawing" onChange={setZoom} />
      <Compass seek={settings.seek} align={settings.align} spread={settings.spread} onChange={set} />
      <div className="mm-save">
        <button type="button" onClick={onPng}>Save image</button>
        <button type="button" onClick={onSvg}>Save for plotter</button>
      </div>

      <details>
      <summary>Fine tuning</summary>
      <h2>Paper</h2>
      <div className="mm-papers">
        {THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            title={paper === t.id ? `${t.name}. Click to let scenes choose again` : `${t.name}. Keep it for every scene`}
            aria-label={t.name}
            aria-pressed={paper === t.id}
            onClick={() => setPaper(paper === t.id ? null : t.id)}
            style={{ background: `linear-gradient(${t.colors.paperTop}, ${t.colors.paperBottom})` }}
          >
            {['inkA', 'inkMid', 'inkB'].map((k) => <i key={k} style={{ background: t.colors[k] }} />)}
          </button>
        ))}
      </div>

      <h2>Mind</h2>
      {sliders(MIND)}
      <h2>Groups</h2>
      {sliders(GROUPS)}
      <label className="mm-row">
        <span>Opinion decides your group</span>
        <input type="checkbox" checked={settings.byOpinion} onChange={(e) => set({ byOpinion: e.target.checked, groups: e.target.checked ? 2 : settings.groups })} />
      </label>
      <h2>Drawing</h2>
      {sliders(DRAWING)}
      <label className="mm-row">
        <span>Colour shows</span>
        <select value={settings.colorMode} onChange={(e) => set({ colorMode: Number(e.target.value) })}>
          {COLOR_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </label>
      <label className="mm-row">
        <span>Dashed threads</span>
        <input type="checkbox" checked={settings.dashed} onChange={(e) => set({ dashed: e.target.checked })} />
      </label>
      <label className="mm-row" title="Claps, laughter and loud voices become events in the group. Nothing is recorded.">
        <span>Listen to the room</span>
        <input type="checkbox" checked={listening} onChange={(e) => onListen(e.target.checked)} />
      </label>
      </details>
    </aside>
  );
}

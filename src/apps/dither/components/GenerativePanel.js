import React from 'react';
import { Crosshair, Dices, Minus } from 'lucide-react';
import { Button, IconButton, Section, Select, SubHeading, Toggle } from '../../../shared/ui/controls';
import { useDither } from '../DitherContext';
import { GENERATIVE_MODES } from '../constants';
import { AddEffectRow } from './DitherPanel';
import SettingSlider from './AnimSlider';

// Controls for each generative mode, top to bottom. Each entry is one of:
//   ['slider', key, label, min, max, step?, unit?]
//   ['toggle', key, label, title?]
//   ['select', key, label, options]
//   ['heading', text]
//   ['center', buttonLabel]          – "click the image to set the center"
// with an optional { when: (settings) => bool } as the last element.
const slider = (key, label, min, max, step = 1, unit = '', extra) => ['slider', key, label, min, max, step, unit, extra];
const when = (fn) => ({ when: fn });

const MASK = ['toggle', 'generativeMaskOn', 'Mask transparent area', 'Only draw over non-transparent, non-background pixels'];
const coverMask = (label, optionLabels) => [
  ['select', 'generativeMaskCoveringLines', label, [
    { value: 'off', label: 'Off' },
    { value: 'top-down', label: optionLabels[0] },
    { value: 'bottom-up', label: optionLabels[1] },
  ]],
  slider('generativeMaskCoverPadding', 'Mask padding', 0, 200, 1, 'px', when((s) => s.generativeMaskCoveringLines !== 'off')),
];
const DENSITY = slider('generativeDensity', 'Density', 1, 500);
const LINE_NOISE = [
  slider('generativeRegularity', 'Regularity', 0, 100),
  slider('generativeDislocate', 'Dislocate', -50, 50, 0.1),
  ['heading', 'Noise'],
  slider('generativeNoiseAmplitude', 'Amplitude', 0, 50, 0.1),
  slider('generativeNoiseFrequency', 'Frequency', 0.1, 10, 0.1),
  ['heading', 'Perlin'],
  slider('generativePerlinAmplitude', 'Amplitude', 0, 100, 0.5),
  slider('generativePerlinFrequency', 'Frequency', 1, 500),
  ['heading', 'Sine'],
  slider('generativeSineAmplitude', 'Amplitude', 0, 100, 0.5),
  slider('generativeSineFrequency', 'Frequency', 0.5, 50, 0.5),
];
const HIDE_BACK = ['toggle', 'generativeSpiralDepthMask', 'Hide back side', 'Hide the lines behind the sphere'];

const MODE_CONTROLS = {
  lines: [
    MASK,
    ...coverMask('Mask covering lines', ['Top-down', 'Bottom-up']),
    slider('generativeRotation', 'Rotation', 0, 360, 1, '°'),
    ['toggle', 'generativeLinesPerspective', 'Perspective', 'Lines radiate from a center point'],
    slider('generativeCenterX', 'Center X', 0, 1, 0.01, '', when((s) => s.generativeLinesPerspective)),
    slider('generativeCenterY', 'Center Y', 0, 1, 0.01, '', when((s) => s.generativeLinesPerspective)),
    ['center', 'Set center', when((s) => s.generativeLinesPerspective)],
    DENSITY,
    ...LINE_NOISE,
  ],
  circles: [
    MASK,
    ...coverMask('Mask covering lines', ['Top-down', 'Bottom-up']),
    slider('generativeRotation', 'Rotation', 0, 360, 1, '°'),
    ['center', 'Set center'],
    DENSITY,
    ...LINE_NOISE,
  ],
  spiral: [
    MASK,
    ...coverMask('Mask covering spirals', ['Inside-out', 'Outside-in']),
    slider('generativeRotation', 'Rotation', 0, 360, 1, '°'),
    ['center', 'Set center'],
    DENSITY,
    slider('generativeSpiralDent', 'Dent', 0, 100),
    slider('generativeSpiralTurns', 'Turns', 1, 20, 0.5),
    HIDE_BACK,
  ],
  spirals: [
    MASK,
    ['center', 'Set tilt center'],
    slider('generativeDensity', 'Spirals', 1, 100),
    slider('generativeSpiralSize', 'Size', 1, 100),
    slider('generativeSpiralSizeVariance', 'Size variance', 0, 100),
    slider('generativeSpiralDent', 'Tilt', 0, 100),
    slider('generativeSpiralTurns', 'Turns', 1, 20, 0.5),
    HIDE_BACK,
  ],
  particles: [
    MASK,
    DENSITY,
    slider('generativeParticleTilt', 'Tilt', 0, 3000),
    slider('generativeParticleGrain', 'Grain', 0, 100),
    slider('generativeParticleRotation', 'Rotation', 0, 360, 1, '°'),
    slider('generativeParticleSmoothness', 'Smoothness', 0, 100),
    ['heading', 'Wind'],
    slider('generativeParticleWindX', 'X', -100, 100),
    slider('generativeParticleWindY', 'Y', -100, 100),
    ['heading', 'Perlin'],
    slider('generativeParticlePerlinAmp', 'Amplitude', 0, 100),
    slider('generativeParticlePerlinFreq', 'Frequency', 1, 100),
    ['heading', 'Flocking'],
    slider('generativeSeparation', 'Separation', 0, 100),
    slider('generativeCohesion', 'Cohesion', 0, 100),
    slider('generativeAlignment', 'Alignment', 0, 100),
    slider('generativeAvoidLines', 'Avoid lines', 0, 100),
    ['heading', 'Life & simulation'],
    slider('generativeSimulationLength', 'Simulation steps', 100, 10000, 100),
    slider('generativeParticleLifetime', 'Particle life (steps)', 0, 2000, 50),
    ['select', 'generativeSpawnMode', 'Spawn mode', [
      { value: 'once', label: 'Once (all at start)' },
      { value: 'respawn', label: 'Respawn (replace on death)' },
      { value: 'drip', label: 'Drip (add over time)' },
    ]],
    slider('generativeSpawnInterval', 'Spawn interval (steps)', 10, 200, 5, '', when((s) => s.generativeSpawnMode === 'drip')),
    slider('generativeMaxParticles', 'Max particles', 500, 5000, 100, '', when((s) => s.generativeSpawnMode === 'drip')),
  ],
  topomap: [
    MASK,
    DENSITY,
    slider('generativeTopomapSmoothness', 'Smoothness', 0, 100),
  ],
};

function Control({ spec, isPickingCenter, onPickCenter }) {
  const { settings, set } = useDither();
  const last = spec[spec.length - 1];
  if (last && typeof last === 'object' && !Array.isArray(last) && last.when && !last.when(settings)) return null;
  const [type, a, b, c, d, e, f] = spec;
  switch (type) {
    case 'slider':
      return <SettingSlider k={a} label={b} min={c} max={d} step={e} unit={f || ''} />;
    case 'toggle':
      return <Toggle label={b} checked={!!settings[a]} onChange={(v) => set(a, v)} title={c} />;
    case 'select':
      return <Select label={b} value={settings[a]} onChange={(v) => set(a, v)} options={c} />;
    case 'heading':
      return <SubHeading>{a}</SubHeading>;
    case 'center':
      return (
        <Button variant={isPickingCenter ? 'active' : 'secondary'} onClick={onPickCenter}>
          <Crosshair size={14} aria-hidden />
          {isPickingCenter ? 'Click the image… (Esc to cancel)' : a}
        </Button>
      );
    default:
      return null;
  }
}

export default function GenerativePanel({ isPickingCenter, onPickCenter }) {
  const { settings, set } = useDither();

  if (!settings.applyGenerative) {
    return (
      <Section title="Generative">
        <AddEffectRow label="Add generative" onAdd={() => set('applyGenerative', true)} />
      </Section>
    );
  }

  const mode = settings.generativeMode || 'lines';
  const controls = MODE_CONTROLS[mode] || MODE_CONTROLS.lines;

  return (
    <Section
      title="Generative"
      actions={<IconButton title="Remove generative" onClick={() => set('applyGenerative', false)}><Minus size={12} /></IconButton>}
    >
      <Select label="Mode" value={mode} onChange={(v) => set('generativeMode', v)} options={GENERATIVE_MODES} />
      {controls.map((spec, i) => (
        <Control key={`${mode}-${i}`} spec={spec} isPickingCenter={isPickingCenter} onPickCenter={onPickCenter} />
      ))}
      <SubHeading>Seed / Time</SubHeading>
      <div className="flex items-end gap-2">
        <div className="flex-1 min-w-0">
          <SettingSlider k="generativeSeed" label="Seed" min={0} max={9999} round />
        </div>
        <IconButton title="Random seed (R)" onClick={() => set('generativeSeed', Math.floor(Math.random() * 10000))} className="mb-0.5">
          <Dices size={13} />
        </IconButton>
      </div>
      <SettingSlider k="generativeTime" label="Time" min={0} max={100} step={0.1} />
    </Section>
  );
}

import React from 'react';
import { RotateCcw, Minus, Plus } from 'lucide-react';
import { IconButton, Section, Select, Toggle } from '../../../shared/ui/controls';
import { useDither } from '../DitherContext';
import { DITHER_METHODS } from '../constants';
import { BLACK_WHITE, DEFAULT_SETTINGS } from '../settings';
import SettingSlider from './AnimSlider';

/** "Add X +" row shown while an effect is switched off. */
export function AddEffectRow({ label, onAdd }) {
  return (
    <button
      type="button"
      onClick={onAdd}
      className="flex items-center justify-between w-full py-2 px-0 bg-transparent border-0 cursor-pointer text-left hover:opacity-80"
      title={label}
    >
      <span className="text-[13px] text-dither-muted-light">{label}</span>
      <Plus size={14} className="text-dither-muted" />
    </button>
  );
}

export default function DitherPanel() {
  const { settings, set, update } = useDither();

  if (!settings.applyDithering) {
    return (
      <Section title="Dithering">
        <AddEffectRow label="Add dithering" onAdd={() => set('applyDithering', true)} />
      </Section>
    );
  }

  const reset = () =>
    update({
      method: DEFAULT_SETTINGS.method,
      resolution: DEFAULT_SETTINGS.resolution,
      threshold: DEFAULT_SETTINGS.threshold,
      usePalette: false,
      paletteCount: 2,
      colorPalette: [...BLACK_WHITE],
    });

  return (
    <Section
      title="Dithering"
      actions={
        <>
          <IconButton title="Reset dithering to defaults" onClick={reset}><RotateCcw size={12} /></IconButton>
          <IconButton title="Remove dithering" onClick={() => set('applyDithering', false)}><Minus size={12} /></IconButton>
        </>
      }
    >
      <Select label="Method" value={settings.method} onChange={(v) => set('method', v)} options={DITHER_METHODS} />
      <SettingSlider k="resolution" label="Resolution" min={50} max={1000} step={10} unit="px" />
      <SettingSlider k="threshold" label="Threshold" min={0} max={255} />
      <Toggle label="Color palette" checked={settings.usePalette} onChange={(v) => set('usePalette', v)} />
      {settings.usePalette && (
        <>
          <SettingSlider k="paletteCount" label="Colors" min={2} max={16} round animatable={false} />
          <div className="flex flex-wrap gap-1.5">
            {settings.colorPalette.map((hex, i) => (
              <input
                key={i}
                type="color"
                value={hex}
                aria-label={`Palette color ${i + 1}`}
                onChange={(e) => {
                  const next = [...settings.colorPalette];
                  next[i] = e.target.value;
                  set('colorPalette', next);
                }}
                className="w-7 h-7 p-0 border border-dither-border-active rounded cursor-pointer bg-transparent"
              />
            ))}
          </div>
        </>
      )}
    </Section>
  );
}

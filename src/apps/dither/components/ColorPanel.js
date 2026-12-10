import React from 'react';
import { RotateCcw } from 'lucide-react';
import { ColorSwatches, IconButton, Label, NumberInput, Section, SubHeading } from '../../../shared/ui/controls';
import { useDither } from '../DitherContext';
import { DEFAULT_SETTINGS } from '../settings';
import SettingSlider from './AnimSlider';

function KeyRow({ label, enabledKey, thresholdKey, title }) {
  const { settings, set } = useDither();
  const on = settings[enabledKey];
  return (
    <div className="flex items-center justify-between gap-1.5">
      <label className="text-[11px] text-dither-muted cursor-pointer select-none flex items-center gap-1.5">
        <input type="checkbox" checked={on} onChange={(e) => set(enabledKey, e.target.checked)} className="w-3.5 h-3.5 accent-dither-muted cursor-pointer" />
        {label}
      </label>
      <NumberInput
        value={settings[thresholdKey]}
        onChange={(v) => set(thresholdKey, v)}
        min={0}
        max={255}
        disabled={!on}
        title={title}
        className="w-12"
      />
    </div>
  );
}

/** Canvas background/foreground colors and the color adjustments. */
export default function ColorPanel() {
  const { settings, set, update } = useDither();
  const resetColor = () =>
    update({
      contrast: DEFAULT_SETTINGS.contrast,
      brightness: DEFAULT_SETTINGS.brightness,
      levelsBlack: DEFAULT_SETTINGS.levelsBlack,
      levelsWhite: DEFAULT_SETTINGS.levelsWhite,
      levelsGamma: DEFAULT_SETTINGS.levelsGamma,
    });

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label>Background</Label>
        <ColorSwatches label="Background" value={settings.canvasBgColor} onChange={(c) => set('canvasBgColor', c)} presets={['#0a0a0a', '#ffffff']} />
        <KeyRow label="Make transparent" enabledKey="removeBg" thresholdKey="removeBgThreshold" title="How close a color must be to the background to be removed (0–255)" />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label>Foreground</Label>
        <ColorSwatches label="Foreground" value={settings.accentColor} onChange={(c) => set('accentColor', c)} presets={['#ffffff', '#000000']} />
        <KeyRow label="Keep only this color" enabledKey="keepFg" thresholdKey="keepFgThreshold" title="How close a color must be to the foreground to be kept (0–255)" />
      </div>

      <Section
        title="Color"
        actions={<IconButton title="Reset color adjustments" onClick={resetColor}><RotateCcw size={12} /></IconButton>}
      >
        <SettingSlider k="contrast" label="Contrast" min={-100} max={100} />
        <SettingSlider k="brightness" label="Brightness" min={-100} max={100} />
        <SubHeading>Levels</SubHeading>
        <SettingSlider k="levelsBlack" label="Black" min={0} max={255} />
        <SettingSlider k="levelsWhite" label="White" min={0} max={255} />
        <SettingSlider k="levelsGamma" label="Mid (γ)" min={0.25} max={4} step={0.05} />
      </Section>
    </>
  );
}

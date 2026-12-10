import React from 'react';
import { Download, FileDown, Send } from 'lucide-react';
import { Button, Section, Segmented, Select, Toggle } from '../../../shared/ui/controls';
import { useDither } from '../DitherContext';
import SettingSlider from './AnimSlider';

/** Which SVG the export produces, given the effects that are switched on. */
export function resolveSvgSource(s) {
  const canPixels = s.applyDithering;
  const canGenerative = s.applyGenerative;
  if (s.exportSvgSource === 'pixels' && canPixels) return 'pixels';
  if (s.exportSvgSource === 'generative' && canGenerative) return 'generative';
  if (canGenerative) return 'generative';
  if (canPixels) return 'pixels';
  return null;
}

function PixelSvgOptions() {
  const { settings, set } = useDither();
  return (
    <>
      <Select
        label="SVG mode"
        value={settings.exportMode}
        onChange={(v) => set('exportMode', v)}
        options={[
          { value: 'optimized', label: 'Optimized (merged shapes)' },
          { value: 'simple', label: 'Simple (one shape per pixel)' },
        ]}
      />
      <SettingSlider k="pixelScale" label="Pixel size" min={1} max={100} unit="%" />
      <Select
        label="Pixel shape"
        value={settings.pixelShape}
        onChange={(v) => set('pixelShape', v)}
        options={[{ value: 'square', label: 'Square' }, { value: 'circle', label: 'Circle' }]}
      />
      <Toggle
        label="Transparent, stroke only"
        checked={settings.exportTransparentStrokeOnly}
        onChange={(v) => set('exportTransparentStrokeOnly', v)}
        title="Transparent background and outlines only, for pen plotters"
      />
      <Toggle
        label="Render background"
        checked={settings.renderBackground}
        onChange={(v) => set('renderBackground', v)}
        disabled={settings.exportTransparentStrokeOnly}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-dither-muted-light">Stroke</span>
        <div className="flex items-center gap-2">
          {settings.strokeColor && (
            <input
              type="color"
              value={settings.strokeColor}
              onChange={(e) => set('strokeColor', e.target.value)}
              className="w-6 h-6 p-0 border border-dither-border-active rounded cursor-pointer bg-dither-panel"
              title="Stroke color"
            />
          )}
          <Toggle label="" checked={!!settings.strokeColor} onChange={(on) => set('strokeColor', on ? '#000000' : null)} />
        </div>
      </div>
      {settings.strokeColor && <SettingSlider k="strokeWidth" label="Stroke width" min={0.1} max={5} step={0.1} />}
    </>
  );
}

export default function ExportPanel({ frameCount, busy, canExport, onExport, onSendToAnimate }) {
  const { settings, set } = useDither();
  const svgSource = resolveSvgSource(settings);
  const isSvg = settings.exportFormat === 'svg';
  const frames = frameCount > 1 ? ` (${frameCount} frames)` : '';

  return (
    <Section title="Export" collapsible open={settings.exportOpen} onToggle={() => set('exportOpen', !settings.exportOpen)}>
      <Segmented
        value={settings.exportFormat}
        onChange={(v) => set('exportFormat', v)}
        options={[
          { value: 'png', label: 'PNG', title: 'The preview as an image' },
          { value: 'svg', label: 'SVG', title: 'Vector file, for plotters and editing' },
        ]}
      />
      {isSvg && settings.applyDithering && settings.applyGenerative && (
        <Segmented
          value={svgSource}
          onChange={(v) => set('exportSvgSource', v)}
          options={[
            { value: 'pixels', label: 'Dither pixels' },
            { value: 'generative', label: 'Generative lines' },
          ]}
        />
      )}
      {isSvg && svgSource === 'pixels' && <PixelSvgOptions />}
      {isSvg && svgSource === 'generative' && (
        <Toggle
          label="Frame around drawing"
          checked={settings.generativeRenderBackground}
          onChange={(v) => set('generativeRenderBackground', v)}
          title="Adds a rectangle around the drawing, handy as a crop mark when plotting"
        />
      )}
      {isSvg && !svgSource && (
        <p className="text-[11px] text-dither-muted leading-relaxed">Turn on dithering or a generative effect to export an SVG.</p>
      )}
      <Button
        variant="primary"
        onClick={onExport}
        disabled={!canExport || busy || (isSvg && !svgSource)}
        title={`Download (${navigator.platform?.startsWith('Mac') ? '⌘' : 'Ctrl+'}E)`}
      >
        {isSvg ? <FileDown size={16} aria-hidden /> : <Download size={16} aria-hidden />}
        {busy ? 'Working…' : `Download ${isSvg ? 'SVG' : 'PNG'}${frames}`}
      </Button>
      {isSvg && svgSource && (
        <Button onClick={onSendToAnimate} disabled={!canExport || busy} title="Make the SVG and add it to the Animate page">
          <Send size={14} aria-hidden />
          Send to Animate{frames}
        </Button>
      )}
    </Section>
  );
}

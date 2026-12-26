import React, { useMemo, useState } from 'react';
import { FileDown, Plus, X } from 'lucide-react';
import { hersheyPaths, HERSHEY_FONTS } from '../../../shared/lib/hersheyFont';
import { randomColor } from '../../../shared/lib/color';
import { Button, NumberInput, Section, Segmented, Toggle, inputClass } from '../../../shared/ui/controls';
import { useDither } from '../DitherContext';
import { CORNERS, kentoCorners, orderFrames } from '../animateExport';

const imagesOnly = (files) => Array.from(files || []).filter((f) => f.type.startsWith('image/'));
export const frameFromFile = (f) => ({
  id: `al-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  name: f.name,
  imagePreviewUrl: URL.createObjectURL(f),
});

function KentoLabel({ kento, label, style }) {
  const size = kento.size || 10;
  const { paths, width } = useMemo(
    () => hersheyPaths(label, { font: kento.font || 'futural', size, x: 0, y: 0 }),
    [label, kento.font, size]
  );
  return (
    <div className="absolute pointer-events-none" style={style}>
      <svg width={width + 4} height={size + 4} style={{ overflow: 'visible' }}>
        {paths.map((d, i) => (
          <path key={i} d={d} stroke={kento.color || '#ffffff'} strokeWidth={1} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </svg>
    </div>
  );
}

/** A cross centred on a point of the cell. */
function Cross({ left, top, arm, color }) {
  return (
    <svg className="absolute pointer-events-none z-10" style={{ left, top, overflow: 'visible' }} width="1" height="1" aria-hidden>
      <path d={`M${-arm} 0H${arm}M0 ${-arm}V${arm}`} stroke={color || '#ffffff'} strokeWidth="0.5" fill="none" strokeLinecap="round" />
    </svg>
  );
}

/** Crosses at this cell's grid corners. Each corner is drawn by one cell only. */
function GridCorners({ col, row, settings: s }) {
  const half = s.animateGridPadding / 2;
  const xs = [col === 0 ? 0 : -half];
  const ys = [row === 0 ? 0 : -half];
  if (col === s.animateGridCols - 1) xs.push('100%');
  if (row === s.animateGridRows - 1) ys.push('100%');
  return xs.flatMap((x) => ys.map((y) => (
    <Cross key={`${x} ${y}`} left={x} top={y} arm={s.animateGridCornerSize} color={s.animateGridCornerColor} />
  )));
}

function GridPreview({ frames }) {
  const { settings: s } = useDither();
  const ordered = orderFrames(frames, s.animateGridReverse);
  const perPage = Math.max(1, s.animateGridCols * s.animateGridRows);
  const pageCount = Math.max(1, Math.ceil(ordered.length / perPage));
  const m = s.animateGridMargin;
  const inset = (k) => (k.outsidePad ? -s.animateGridPadding / 2 : m + 4);
  const cornerPos = (corner, k) => {
    const [y, x] = corner.split('-');
    return { [y]: inset(k), [x]: inset(k) };
  };
  const crossPos = (corner, k) => ({
    left: corner.endsWith('left') ? inset(k) : `calc(100% - ${inset(k)}px)`,
    top: corner.startsWith('top') ? inset(k) : `calc(100% - ${inset(k)}px)`,
  });
  const spills = s.animateGridCorners || s.animateKentos.some((k) => k.outsidePad);
  return (
    <div className="flex flex-col gap-6 items-center w-full">
      {Array.from({ length: pageCount }).map((_, p) => (
        <div key={p} className="w-full max-w-[900px]">
          {pageCount > 1 && <div className="text-[11px] text-dither-muted-mid mb-2 select-none">Page {p + 1} / {pageCount}</div>}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${s.animateGridCols}, 1fr)`,
              gap: `${s.animateGridPadding}px`,
              padding: `${m}px`,
            }}
          >
            {Array.from({ length: perPage }).map((__, i) => {
              const index = p * perPage + i;
              const frame = ordered[index];
              return (
                <div key={i} className={`aspect-square relative outline outline-1 outline-white/[0.04] ${spills ? '' : 'overflow-hidden'}`}>
                  {frame && <img src={frame.imagePreviewUrl} alt={frame.name} className="w-full h-full object-contain" style={{ padding: `${m}px` }} />}
                  {s.animateGridCorners && <GridCorners col={i % s.animateGridCols} row={Math.floor(i / s.animateGridCols)} settings={s} />}
                  {s.animateKentos.flatMap((k) => kentoCorners(k).map((corner) => {
                    const key = `${k.id}-${corner}`;
                    if (k.type === 'cross') return <Cross key={key} {...crossPos(corner, k)} arm={k.size || 10} color={k.color} />;
                    if (k.type === 'number' || k.type === 'text') {
                      const label = k.type === 'text' ? (k.text || '') : String(index + 1);
                      return label ? <KentoLabel key={key} kento={k} label={label} style={cornerPos(corner, k)} /> : null;
                    }
                    return k.svgUrl ? (
                      <div key={key} className="absolute pointer-events-none" style={cornerPos(corner, k)}>
                        <img src={k.svgUrl} alt="" className="w-5 h-5 object-contain" />
                      </div>
                    ) : null;
                  }))}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function KentoEditor({ kento: k, onChange, onRemove }) {
  return (
    <div className="flex flex-col gap-2.5 border border-dither-border rounded-md p-3">
      <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-dither-muted-mid">
        <span title="A corner mark printed on every frame">Kento</span>
        <button type="button" onClick={onRemove} className="p-1 text-dither-muted hover:text-red-400 hover:bg-white/[0.06] rounded cursor-pointer bg-transparent border-0" title="Remove">
          <X size={13} />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-1">
        {[...CORNERS, 'all'].map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange({ corner: c })}
            className={`px-2 py-1 text-[11px] rounded border cursor-pointer transition-colors ${
              k.corner === c ? 'border-dither-border-active text-dither-text bg-white/[0.06]' : 'border-dither-border text-dither-muted bg-transparent hover:bg-white/[0.04]'
            } ${c === 'all' ? 'col-span-2' : ''}`}
          >
            {c === 'all' ? 'all corners' : c}
          </button>
        ))}
      </div>
      <Toggle label="Outside padding" checked={!!k.outsidePad} onChange={(v) => onChange({ outsidePad: v })} />
      <Segmented
        value={k.type}
        onChange={(t) => onChange({ type: t })}
        options={[{ value: 'number', label: 'Number' }, { value: 'text', label: 'Text' }, { value: 'svg', label: 'SVG' }, { value: 'cross', label: 'Cross' }]}
      />
      {k.type === 'cross' && (
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-dither-muted-light">Arm size</span>
          <NumberInput value={k.size ?? 10} min={1} max={100} onChange={(v) => onChange({ size: v })} />
        </div>
      )}
      {(k.type === 'number' || k.type === 'text') && (
        <>
          {k.type === 'text' && (
            <input type="text" placeholder="Static text…" value={k.text || ''} onChange={(e) => onChange({ text: e.target.value })} className={`w-full ${inputClass}`} />
          )}
          <select value={k.font || 'futural'} onChange={(e) => onChange({ font: e.target.value })} className={`w-full ${inputClass} cursor-pointer`} aria-label="Font">
            {HERSHEY_FONTS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-dither-muted-light">Size</span>
            <NumberInput value={k.size ?? 10} min={4} max={100} onChange={(v) => onChange({ size: v })} />
          </div>
        </>
      )}
      {k.type === 'svg' && (
        <label className="relative border border-dashed border-dither-border-active rounded py-1.5 px-2 text-center cursor-pointer hover:bg-white/[0.04] transition-colors">
          <input
            type="file"
            accept=".svg,image/svg+xml"
            className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              if (k.svgUrl) URL.revokeObjectURL(k.svgUrl);
              onChange({ svgUrl: URL.createObjectURL(f) });
              e.target.value = '';
            }}
          />
          <span className="text-[11px] text-dither-muted-mid">{k.svgUrl ? 'Replace SVG' : 'Upload SVG'}</span>
        </label>
      )}
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-dither-muted-light">Color</span>
        <input type="color" value={k.color || '#ffffff'} onChange={(e) => onChange({ color: e.target.value })} className="w-8 h-6 rounded cursor-pointer border border-dither-border bg-transparent" />
      </div>
    </div>
  );
}

const dashedButton =
  'flex items-center gap-2 w-full px-3 py-2 text-[12px] text-dither-muted-mid border border-dashed border-dither-border rounded-md bg-transparent hover:bg-white/[0.04] hover:text-dither-text transition-colors cursor-pointer';

/** The Animate page: collect SVG frames, lay them out on a grid and export. */
export default function AnimatePage({ frames, setFrames, onExport }) {
  const { settings: s, set, update } = useDither();
  const [dragging, setDragging] = useState(false);
  const addFiles = (files) => {
    const imgs = imagesOnly(files);
    if (imgs.length) setFrames((prev) => [...prev, ...imgs.map(frameFromFile)]);
  };
  const removeFrame = (id) =>
    setFrames((prev) => {
      const f = prev.find((x) => x.id === id);
      if (f?.imagePreviewUrl) URL.revokeObjectURL(f.imagePreviewUrl);
      return prev.filter((x) => x.id !== id);
    });
  const setKentos = (fn) => set('animateKentos', fn(s.animateKentos));

  return (
    <main
      className={`flex-1 flex min-h-0 ${dragging ? 'bg-white/[0.02]' : ''}`}
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDragging(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setDragging(false); addFiles(e.dataTransfer.files); }}
    >
      <aside className="w-[260px] flex-shrink-0 min-h-0 border-r border-dither-border flex flex-col overflow-y-auto overflow-x-hidden p-4 gap-3">
        <label className="relative border-2 border-dashed border-dither-border-active rounded-md py-2 px-3 text-center cursor-pointer transition-colors hover:bg-white/[0.04]">
          <input type="file" accept="image/*" multiple onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} className="absolute inset-0 opacity-0 cursor-pointer w-full h-full" />
          <span className="text-[12px] text-dither-muted-mid">Add frames</span>
        </label>
        {frames.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-dither-muted-light uppercase tracking-wider">Frames ({frames.length})</span>
              <button type="button" onClick={() => { frames.forEach((f) => URL.revokeObjectURL(f.imagePreviewUrl)); setFrames([]); }} className="text-[11px] text-dither-muted hover:text-red-400 bg-transparent border-0 cursor-pointer">
                Clear
              </button>
            </div>
            {frames.map((f) => (
              <div key={f.id} className="flex items-center gap-2 rounded border overflow-hidden border-dither-border-light">
                <img src={f.imagePreviewUrl} alt="" className="w-10 h-10 object-contain flex-shrink-0 bg-dither-panel/50 pointer-events-none" />
                <span className="text-[11px] text-dither-muted truncate min-w-0 flex-1" title={f.name}>{f.name}</span>
                <button type="button" onClick={() => removeFrame(f.id)} className="p-1.5 flex-shrink-0 text-dither-muted hover:text-red-400 hover:bg-white/10 cursor-pointer bg-transparent border-0" title="Remove">
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </aside>

      <div className="flex-1 min-w-0 flex items-start justify-center p-6 overflow-auto" style={{ backgroundColor: s.animateBgColor }}>
        {frames.length === 0 ? (
          <div className={`border-2 border-dashed rounded-xl w-[480px] max-w-full h-[320px] flex flex-col gap-2 items-center justify-center text-dither-muted-mid text-base select-none transition-colors ${dragging ? 'border-dither-border-active bg-white/[0.04]' : 'border-dither-border'}`}>
            <span>Drop frames here</span>
            <span className="text-[12px] text-dither-muted">or use “Send to Animate” on the Dither tab</span>
          </div>
        ) : s.animateGridEnabled ? (
          <GridPreview frames={frames} />
        ) : (
          <div className="flex flex-col items-center gap-4 w-full max-w-[900px]">
            <div className="text-[12px] text-dither-muted-mid">Add a grid on the right to lay these frames out for export.</div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2 w-full">
              {frames.map((f) => <img key={f.id} src={f.imagePreviewUrl} alt={f.name} className="w-full aspect-square object-contain bg-white/[0.02] rounded" />)}
            </div>
          </div>
        )}
      </div>

      <aside className="w-[260px] flex-shrink-0 min-h-0 border-l border-dither-border flex flex-col overflow-y-auto overflow-x-hidden p-4 gap-3">
        <div className="flex items-center justify-between">
          <span className="text-[12px] text-dither-muted-light">Background</span>
          <div className="flex items-center gap-1.5">
            {['#0a0a0a', '#ffffff'].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => set('animateBgColor', c)}
                className={`w-5 h-5 p-0 rounded-sm border cursor-pointer ${s.animateBgColor === c ? 'border-dither-border-light ring-1 ring-dither-border-light' : 'border-dither-border'}`}
                style={{ backgroundColor: c }}
                title={c}
                aria-label={`Background ${c}`}
              />
            ))}
            <input type="color" value={s.animateBgColor} onChange={(e) => set('animateBgColor', e.target.value)} className="w-5 h-5 rounded-sm cursor-pointer border border-dither-border bg-transparent" title="Custom color" aria-label="Background color" />
          </div>
        </div>
        {!s.animateGridEnabled ? (
          <button type="button" onClick={() => set('animateGridEnabled', true)} className={dashedButton}>
            <Plus size={14} /> Grid
          </button>
        ) : (
          <div className="border border-dither-border rounded-md p-3">
            <Section
              title="Grid"
              actions={
                <button type="button" onClick={() => set('animateGridEnabled', false)} className="p-1 text-dither-muted hover:text-red-400 hover:bg-white/[0.06] rounded cursor-pointer bg-transparent border-0" title="Remove grid">
                  <X size={13} />
                </button>
              }
            >
              {[
                { label: 'Columns', key: 'animateGridCols', min: 1, max: 20 },
                { label: 'Rows', key: 'animateGridRows', min: 1, max: 20 },
                { label: 'Gap', key: 'animateGridPadding', min: 0, max: 100 },
                { label: 'Margin', key: 'animateGridMargin', min: 0, max: 100 },
              ].map(({ label, key, min, max }) => (
                <div key={key} className="flex items-center justify-between">
                  <span className="text-[12px] text-dither-muted-light">{label}</span>
                  <NumberInput value={s[key]} min={min} max={max} onChange={(v) => update({ [key]: v })} />
                </div>
              ))}
              <Toggle label="Reverse order" checked={s.animateGridReverse} onChange={(v) => set('animateGridReverse', v)} />
              <Toggle label="Corner marks" checked={s.animateGridCorners} onChange={(v) => set('animateGridCorners', v)} />
              {s.animateGridCorners && (
                <div className="flex items-center justify-between">
                  <span className="text-[12px] text-dither-muted-light">Arm size</span>
                  <div className="flex items-center gap-2">
                    <NumberInput value={s.animateGridCornerSize} min={1} max={100} onChange={(v) => set('animateGridCornerSize', v)} />
                    <input type="color" value={s.animateGridCornerColor} onChange={(e) => set('animateGridCornerColor', e.target.value)} className="w-8 h-6 rounded cursor-pointer border border-dither-border bg-transparent" aria-label="Corner mark color" />
                  </div>
                </div>
              )}
            </Section>
          </div>
        )}

        {s.animateKentos.map((k) => (
          <KentoEditor
            key={k.id}
            kento={k}
            onChange={(patch) => setKentos((prev) => prev.map((x) => (x.id === k.id ? { ...x, ...patch } : x)))}
            onRemove={() => {
              if (k.svgUrl) URL.revokeObjectURL(k.svgUrl);
              setKentos((prev) => prev.filter((x) => x.id !== k.id));
            }}
          />
        ))}
        <button
          type="button"
          onClick={() => setKentos((prev) => [...prev, { id: `k-${Date.now()}`, corner: 'top-left', type: 'number', font: 'futural', size: 10, text: '', color: randomColor(), svgUrl: null }])}
          className={dashedButton}
          title="A corner mark (frame number, text or an SVG) on every frame"
        >
          <Plus size={14} /> Kento
        </button>

        <div className="mt-auto pt-3 border-t border-dither-border">
          <Button variant="primary" className="w-full" onClick={onExport} disabled={!s.animateGridEnabled || frames.length === 0} title={!s.animateGridEnabled ? 'Add a grid first' : 'Download the grid pages as SVG'}>
            <FileDown size={14} /> Export SVG
          </Button>
        </div>
      </aside>
    </main>
  );
}

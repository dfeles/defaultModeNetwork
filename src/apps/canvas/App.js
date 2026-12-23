import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal,
  AlignStartVertical, Download, Keyboard, Link, Plus, Unlink,
} from 'lucide-react';
import AppHeader from '../../shared/ui/AppHeader';
import { ToastProvider, useToast } from '../../shared/ui/Toast';
import { downloadText } from '../../shared/lib/download';
import Editor, { SCREEN_SCALE, isMac, isSvgFile } from './engine/editor';
import { exportSvg } from './engine/exportSvg';

const PAGES = {
  A5: [148, 210],
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
  Letter: [215.9, 279.4],
  Tabloid: [279.4, 431.8],
};

const MOD = isMac ? '⌘' : 'Ctrl ';
const ALT = isMac ? '⌥' : 'Alt ';
const SHIFT = isMac ? '⇧' : 'Shift ';

const SHORTCUTS = [
  ['Select sub path', `${MOD}click`],
  ['Select sub paths in an area', `${MOD}drag`],
  ['Select whole path', 'Double-click'],
  ['Up a level / into sub paths', 'Esc / Enter'],
  ['Add to selection', `${SHIFT}click`],
  ['Rotate', 'Drag just outside a corner'],
  ['Rotate in 15° steps', `${SHIFT}drag`],
  ['Scale freely / from centre', `${SHIFT}drag / ${ALT}drag`],
  ['Move without snapping', `Hold ${MOD}`],
  ['Duplicate', `${MOD}D or ${ALT}drag`],
  ['Nudge 1 mm / 10 mm', `Arrows / ${SHIFT}arrows`],
  ['Front / back', '] / ['],
  ['Forward / backward', `${MOD}] / ${MOD}[`],
  ['Align', `${ALT}A H D W V S`],
  ['Pan', 'Space drag or scroll'],
  ['Zoom', `${MOD}scroll, ${MOD}+ / ${MOD}−`],
  ['Zoom to fit / selection', `${SHIFT}1 / ${SHIFT}2`],
  ['Zoom to 100%', `${MOD}0`],
  ['Undo / redo', `${MOD}Z / ${SHIFT}${MOD}Z`],
  ['Import / export', `${MOD}O / ${MOD}E`],
];

const round = (v) => String(Math.round(v * 100) / 100);

/** Number input that commits on Enter or blur. */
function Field({ label, title, value, onCommit, disabled }) {
  const [text, setText] = useState(null);
  const shown = text === null ? round(value) : text;
  const commit = () => {
    if (text !== null) {
      const v = parseFloat(text.replace(',', '.'));
      if (Number.isFinite(v) && round(v) !== round(value)) onCommit(v);
    }
    setText(null);
  };
  return (
    <label className="flex items-center gap-1.5 h-7 px-2 rounded bg-[#111] border border-dither-border focus-within:border-dither-border-light" title={title}>
      <span className="w-3 text-[11px] text-dither-muted-mid">{label}</span>
      <input
        className="w-full min-w-0 bg-transparent border-0 outline-none text-xs text-dither-text"
        inputMode="decimal"
        aria-label={title}
        value={shown}
        disabled={disabled}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setText(null);
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const v = parseFloat(shown);
            if (Number.isFinite(v)) {
              setText(null);
              onCommit(v + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1));
            }
          }
        }}
      />
    </label>
  );
}

function Tool({ title, onClick, children, active }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      onClick={onClick}
      className={`flex items-center justify-center h-7 min-w-[28px] px-1.5 rounded border-0 cursor-pointer text-xs ${
        active ? 'bg-white/10 text-dither-text' : 'bg-transparent text-dither-muted-light hover:bg-white/5 hover:text-dither-text'
      }`}
    >
      {children}
    </button>
  );
}

const Heading = ({ children }) => (
  <div className="text-[11px] font-semibold uppercase tracking-wider text-dither-muted-mid truncate">{children}</div>
);

function selectionTitle(editor) {
  const { sel } = editor;
  if (sel.subs) {
    let n = 0;
    sel.subs.forEach((s) => (n += s.size));
    return n === 1 ? 'Sub path' : `${n.toLocaleString('en')} sub paths`;
  }
  if (sel.ids.size === 1) return editor.object([...sel.ids][0]).name;
  return `${sel.ids.size} SVGs`;
}

function SelectionPanel({ editor, metrics }) {
  const [lock, setLock] = useState(true);
  const set = (key) => (v) => editor.setMetric(key, v, lock);
  const align = [
    ['left', 'Align left', 'A', AlignStartVertical],
    ['centerX', 'Align centre', 'H', AlignCenterVertical],
    ['right', 'Align right', 'D', AlignEndVertical],
    ['top', 'Align top', 'W', AlignStartHorizontal],
    ['centerY', 'Align middle', 'V', AlignCenterHorizontal],
    ['bottom', 'Align bottom', 'S', AlignEndHorizontal],
  ];
  return (
    <section className="flex flex-col gap-2.5 p-3 border-b border-dither-border">
      <Heading>{selectionTitle(editor)}</Heading>
      <div className="flex justify-between">
        {align.map(([side, label, key, Icon]) => (
          <Tool key={side} title={`${label} (${ALT}${key})`} onClick={() => editor.align(side)}>
            <Icon size={14} />
          </Tool>
        ))}
      </div>
      <div className="grid grid-cols-[1fr_1fr_28px] gap-1.5">
        <Field label="X" title="Left, mm" value={metrics.x} onCommit={set('x')} />
        <Field label="Y" title="Top, mm" value={metrics.y} onCommit={set('y')} />
        <span />
        <Field label="W" title="Width, mm" value={metrics.w} onCommit={set('w')} />
        <Field label="H" title="Height, mm" value={metrics.h} onCommit={set('h')} />
        <Tool title={lock ? 'Proportions locked' : 'Proportions free'} active={lock} onClick={() => setLock(!lock)}>
          {lock ? <Link size={13} /> : <Unlink size={13} />}
        </Tool>
        <Field label="°" title="Rotation, degrees" value={metrics.r} onCommit={set('r')} />
        <button
          type="button"
          className="h-7 rounded border border-dither-border bg-transparent text-xs text-dither-muted-light hover:text-dither-text hover:border-dither-border-light cursor-pointer"
          onClick={() => editor.fitToPage()}
        >
          Fit to page
        </button>
      </div>
    </section>
  );
}

function PagePanel({ editor }) {
  const { page, pen } = editor.doc;
  const landscape = page.w > page.h;
  const setSize = (size) => {
    if (!PAGES[size]) {
      editor.setPage({ size });
      return;
    }
    const [w, h] = PAGES[size];
    editor.setPage(landscape ? { size, w: h, h: w } : { size, w, h });
  };
  const setSide = (key) => (v) => v > 0 && editor.setPage({ size: 'Custom', [key]: v });
  return (
    <section className="flex flex-col gap-2.5 p-3 border-b border-dither-border">
      <Heading>Paper</Heading>
      <div className="grid grid-cols-2 gap-1.5">
        <select
          aria-label="Paper size"
          className="h-7 px-1.5 rounded bg-[#111] border border-dither-border text-xs text-dither-text outline-none"
          value={page.size}
          onChange={(e) => {
            setSize(e.target.value);
            e.target.blur();
          }}
        >
          {[...Object.keys(PAGES), 'Custom'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <button
          type="button"
          className="h-7 rounded border border-dither-border bg-transparent text-xs text-dither-muted-light hover:text-dither-text hover:border-dither-border-light cursor-pointer"
          onClick={() => editor.setPage({ w: page.h, h: page.w })}
        >
          {landscape ? 'Landscape' : 'Portrait'}
        </button>
        <Field label="W" title="Paper width, mm" value={page.w} onCommit={setSide('w')} />
        <Field label="H" title="Paper height, mm" value={page.h} onCommit={setSide('h')} />
      </div>
      <div className="grid grid-cols-2 gap-1.5 items-center text-xs text-dither-muted-light">
        Pen width, mm
        <Field label="" title="Pen width, mm" value={pen} onCommit={(v) => editor.setPen(v)} />
      </div>
    </section>
  );
}

function Canvas() {
  const toast = useToast();
  const [editor] = useState(() => new Editor({ toast }));
  useSyncExternalStore(editor.subscribe, editor.getVersion);
  const canvasRef = useRef(null);
  const fileRef = useRef(null);
  const [dropping, setDropping] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => editor.attach(canvasRef.current), [editor]);

  const doExport = () => {
    if (!editor.doc.objects.length) {
      toast('Nothing to export yet');
      return;
    }
    const { svg, paths, cut } = exportSvg(editor.doc);
    if (!paths) {
      toast('Nothing is on the paper', 'error');
      return;
    }
    downloadText(svg, `plot-${editor.doc.page.size.toLowerCase()}.svg`);
    toast(
      cut
        ? `Exported. ${cut.toLocaleString('en')} ${cut === 1 ? 'path was' : 'paths were'} cut at the paper edge or left out`
        : `Exported ${paths.toLocaleString('en')} ${paths === 1 ? 'path' : 'paths'}`
    );
  };
  editor.onExport = doExport;
  editor.onOpen = () => fileRef.current.click();

  const hasFiles = (e) => [...e.dataTransfer.types].includes('Files');
  const metrics = editor.metrics();
  const empty = !editor.doc.objects.length;

  return (
    <div
      className="flex flex-col w-screen h-screen overflow-hidden bg-dither-bg text-dither-text select-none"
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setDropping(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDropping(false);
        const files = [...e.dataTransfer.files].filter(isSvgFile);
        if (!files.length) {
          toast('Drop SVG files here', 'error');
          return;
        }
        editor.importFiles(files, editor.toWorld(...editor.local(e)));
      }}
    >
      <AppHeader title="Canvas">
        <Tool title="Keyboard shortcuts" active={help} onClick={() => setHelp(!help)}>
          <Keyboard size={16} />
        </Tool>
        <button
          type="button"
          title={`Import SVGs (${MOD}O)`}
          className="flex items-center gap-1.5 h-7 px-2.5 rounded border border-dither-border-active bg-transparent text-xs text-dither-text hover:border-dither-border-light cursor-pointer"
          onClick={() => fileRef.current.click()}
        >
          <Plus size={14} /> Import
        </button>
        <button
          type="button"
          title={`Export SVG (${MOD}E)`}
          className="flex items-center gap-1.5 h-7 px-2.5 rounded border-0 bg-white text-xs font-medium text-black hover:bg-white/90 cursor-pointer"
          onClick={doExport}
        >
          <Download size={14} /> Export
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".svg,image/svg+xml"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = [...e.target.files];
            e.target.value = '';
            if (files.length) editor.importFiles(files);
          }}
        />
      </AppHeader>

      <div className="flex flex-1 min-h-0">
        <main className="relative flex-1 min-w-0">
          <canvas ref={canvasRef} className="absolute inset-0 w-full h-full touch-none" aria-label="Canvas" />
          {empty && !editor.busy && !dropping && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-[13px] text-black/50">
              Drop SVGs here, or paste them
            </div>
          )}
          {dropping && <div className="absolute inset-0 border-2 border-[#0099ff] bg-[#0099ff]/10 pointer-events-none" />}
          {editor.busy && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <span className="px-3 py-2 rounded-md bg-black/80 text-xs">{editor.busy}</span>
            </div>
          )}
          {help && (
            <div className="absolute top-3 right-3 w-[340px] max-h-[calc(100%-24px)] overflow-y-auto p-3 rounded-lg bg-[#161616]/95 border border-dither-border-active shadow-xl text-xs">
              {SHORTCUTS.map(([what, keys]) => (
                <div key={what} className="flex justify-between gap-3 py-[3px]">
                  <span className="text-dither-muted-light">{what}</span>
                  <span className="text-right">{keys}</span>
                </div>
              ))}
            </div>
          )}
        </main>
        <aside className="w-60 flex-shrink-0 flex flex-col border-l border-dither-border overflow-y-auto">
          {metrics && <SelectionPanel editor={editor} metrics={metrics} />}
          <PagePanel editor={editor} />
          <div className="mt-auto flex items-center justify-between p-2">
            <div className="flex">
              <Tool title={`Zoom out (${MOD}−)`} onClick={() => editor.zoomAt(0.5)}>−</Tool>
              <Tool title={`Zoom to 100% (${MOD}0)`} onClick={() => editor.zoomAt(SCREEN_SCALE / editor.view.s)}>
                {Math.round((editor.view.s / SCREEN_SCALE) * 100)}%
              </Tool>
              <Tool title={`Zoom in (${MOD}+)`} onClick={() => editor.zoomAt(2)}>+</Tool>
            </div>
            <Tool title={`Zoom to fit (${SHIFT}1)`} onClick={() => editor.zoomToFit()}>Fit</Tool>
          </div>
        </aside>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <Canvas />
    </ToastProvider>
  );
}

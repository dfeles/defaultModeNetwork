import React from 'react';
import { Eye, EyeOff, X } from 'lucide-react';

/** Image layers. Each keeps its own settings; exported SVGs can be overlaid on the canvas. */
export default function LayersPanel({ layers, activeLayerId, onSelect, onToggleVisible, onRemove }) {
  if (!layers.length) return null;
  return (
    <div className="flex-shrink-0 border-t border-dither-border p-3 flex flex-col gap-2 max-h-[min(280px,35vh)] overflow-y-auto overflow-x-hidden">
      <div className="text-[11px] font-medium text-dither-muted-light uppercase tracking-wider">Layers</div>
      {layers.map((layer) => {
        const active = layer.id === activeLayerId;
        return (
          <div
            key={layer.id}
            className={`flex items-center gap-2 flex-shrink-0 rounded border overflow-hidden cursor-pointer transition-all ${
              active
                ? 'border-dither-border-active bg-white/[0.04]'
                : layer.visible
                  ? 'border-dither-border-light hover:border-dither-border-active'
                  : 'opacity-50 border-dither-border hover:opacity-70'
            }`}
            onClick={() => onSelect(layer.id)}
            role="button"
            tabIndex={0}
            aria-pressed={active}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(layer.id); } }}
          >
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onToggleVisible(layer.id); }}
              disabled={!layer.svgUrl}
              className="p-1.5 flex-shrink-0 text-dither-muted hover:text-dither-text hover:bg-white/10 cursor-pointer bg-transparent border-0 disabled:opacity-30 disabled:cursor-default"
              title={layer.svgUrl ? (layer.visible ? 'Hide exported SVG overlay' : 'Show exported SVG overlay') : 'Export an SVG to overlay it here'}
            >
              {layer.visible ? <Eye size={14} /> : <EyeOff size={14} />}
            </button>
            <img src={layer.imagePreviewUrl} alt="" className="w-10 h-10 object-contain flex-shrink-0 bg-dither-panel/50 pointer-events-none" />
            <span className="text-[11px] text-dither-muted truncate min-w-0 flex-1" title={layer.name}>{layer.name}</span>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onRemove(layer.id); }}
              className="p-1.5 flex-shrink-0 text-dither-muted hover:text-red-400 hover:bg-white/10 cursor-pointer bg-transparent border-0"
              title="Remove layer"
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

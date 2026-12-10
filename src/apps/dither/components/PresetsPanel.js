import React, { useState } from 'react';
import { X } from 'lucide-react';
import { inputClass } from '../../../shared/ui/controls';

export default function PresetsPanel({ presets, onSave, onApply, onDelete }) {
  const [name, setName] = useState('');
  const save = () => {
    const n = name.trim();
    if (!n) return;
    onSave(n);
    setName('');
  };
  return (
    <div className="flex-shrink-0 border-t border-dither-border p-3 flex flex-col gap-2">
      <div className="text-[11px] font-medium text-dither-muted-light uppercase tracking-wider">Presets</div>
      {presets.length > 0 && (
        <div className="flex flex-col gap-0.5 max-h-[min(160px,20vh)] overflow-y-auto overflow-x-hidden">
          {presets.map((preset) => (
            <div key={preset.id} className="flex items-center gap-1 group/preset">
              <button
                type="button"
                onClick={() => onApply(preset)}
                className="flex-1 min-w-0 text-left text-[11px] text-dither-muted hover:text-dither-text px-2 py-1 rounded hover:bg-white/[0.06] transition-colors truncate cursor-pointer bg-transparent border-0"
                title={`Apply "${preset.name}"`}
              >
                {preset.name}
              </button>
              <button
                type="button"
                onClick={() => onDelete(preset)}
                className="flex-shrink-0 text-dither-muted hover:text-red-400 p-1 rounded cursor-pointer bg-transparent border-0 opacity-0 group-hover/preset:opacity-100 focus:opacity-100 transition-opacity"
                title="Delete preset"
                aria-label={`Delete preset ${preset.name}`}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-1">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
          placeholder="Preset name…"
          className={`flex-1 min-w-0 ${inputClass} placeholder-dither-muted-mid`}
        />
        <button
          type="button"
          onClick={save}
          disabled={!name.trim()}
          className="flex-shrink-0 px-2 py-1 text-[11px] text-dither-text bg-white/[0.06] border border-dither-border-light rounded hover:bg-white/[0.1] transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
        >
          Save
        </button>
      </div>
    </div>
  );
}

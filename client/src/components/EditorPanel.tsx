import React, { useState } from 'react';
import { Sparkles, Sliders, Sun, Plus, Trash2, RotateCcw } from 'lucide-react';
import { EditParams, Preset } from '../types';
import { DEFAULT_EDIT_PARAMS } from '../presets/ducbaPresets';

interface EditorPanelProps {
  presets: Preset[];
  activePresetId: string | null;
  params: EditParams;
  onSelectPreset: (preset: Preset) => void;
  onChangeParams: (next: EditParams) => void;
  onSaveCustomPreset: (name: string) => Promise<void>;
  onDeleteCustomPreset: (id: string) => Promise<void>;
}

type EditorTab = 'presets' | 'skin' | 'color';

interface SliderDef {
  key: keyof EditParams;
  label: string;
  min: number;
  max: number;
  accent?: string;
}

const SKIN_SLIDERS: SliderDef[] = [
  { key: 'skinSmooth', label: 'Làm mịn da (giữ nét mắt & tóc)', min: 0, max: 100 },
  { key: 'skinGlow', label: 'Sáng hồng da tự nhiên', min: 0, max: 100 },
];

const COLOR_SLIDERS: SliderDef[] = [
  { key: 'brickBoost', label: 'Đỏ gạch Nhà Thờ Đức Bà', min: 0, max: 100 },
  { key: 'exposure', label: 'Độ sáng (Exposure)', min: -100, max: 100 },
  { key: 'contrast', label: 'Tương phản (Contrast)', min: -100, max: 100 },
  { key: 'highlights', label: 'Vùng sáng (Highlights)', min: -100, max: 100 },
  { key: 'shadows', label: 'Vùng tối (Shadows)', min: -100, max: 100 },
  { key: 'temperature', label: 'Ấm / Lạnh (Temp)', min: -100, max: 100 },
  { key: 'tint', label: 'Ám xanh / Hồng (Tint)', min: -100, max: 100 },
  { key: 'vibrance', label: 'Tươi màu (Vibrance)', min: -100, max: 100 },
  { key: 'saturation', label: 'Độ bão hòa (Saturation)', min: -100, max: 100 },
  { key: 'fade', label: 'Độ lì Film (Fade)', min: 0, max: 100 },
  { key: 'grain', label: 'Hạt Film (Grain)', min: 0, max: 100 },
  { key: 'vignette', label: 'Tối góc (Vignette)', min: 0, max: 100 },
];

export const EditorPanel: React.FC<EditorPanelProps> = ({
  presets,
  activePresetId,
  params,
  onSelectPreset,
  onChangeParams,
  onSaveCustomPreset,
  onDeleteCustomPreset,
}) => {
  const [tab, setTab] = useState<EditorTab>('presets');
  const [savingName, setSavingName] = useState('');
  const [showSaveInput, setShowSaveInput] = useState(false);

  const updateField = (key: keyof EditParams, value: number) => {
    onChangeParams({ ...params, [key]: value });
  };

  const handleSave = async () => {
    const trimmed = savingName.trim();
    if (!trimmed) return;
    await onSaveCustomPreset(trimmed);
    setSavingName('');
    setShowSaveInput(false);
  };

  return (
    <div className="bg-[#1b1310] border-t border-white/10 rounded-t-2xl select-none">
      {/* Sub-navigation tabs */}
      <div className="flex items-center justify-between px-3 pt-2 pb-1.5 border-b border-white/5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('presets')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition ${
              tab === 'presets'
                ? 'bg-[#d96b43] text-white shadow-sm'
                : 'bg-white/5 text-[#cbb8ae] hover:bg-white/10'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Bộ lọc Đức Bà
          </button>
          <button
            type="button"
            onClick={() => setTab('skin')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition ${
              tab === 'skin'
                ? 'bg-[#d96b43] text-white shadow-sm'
                : 'bg-white/5 text-[#cbb8ae] hover:bg-white/10'
            }`}
          >
            <Sun className="w-3.5 h-3.5" />
            Mịn da ({params.skinSmooth}%)
          </button>
          <button
            type="button"
            onClick={() => setTab('color')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition ${
              tab === 'color'
                ? 'bg-[#d96b43] text-white shadow-sm'
                : 'bg-white/5 text-[#cbb8ae] hover:bg-white/10'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            Chỉnh tay
          </button>
        </div>

        <button
          type="button"
          onClick={() => onChangeParams({ ...DEFAULT_EDIT_PARAMS })}
          title="Đặt lại mặc định"
          className="p-1.5 rounded-full text-[#b9a398] hover:text-white hover:bg-white/10"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>

      {/* Tab Content */}
      <div className="px-3 py-2.5">
        {tab === 'presets' && (
          <div className="space-y-2">
            <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
              {presets.map((preset) => {
                const isSelected = activePresetId === preset.id;
                return (
                  <div key={preset.id} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelectPreset(preset)}
                      className={`w-28 text-left p-2 rounded-xl border transition active:scale-95 ${
                        isSelected
                          ? 'border-[#ffb563] bg-[#2c1d18] shadow-[0_0_0_1px_rgba(255,181,99,0.4)]'
                          : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.08]'
                      }`}
                    >
                      <div
                        className="h-9 rounded-lg mb-1.5 flex items-end justify-between p-1.5"
                        style={{
                          background: `linear-gradient(135deg, ${preset.swatch[0]}, ${preset.swatch[1]})`,
                        }}
                      >
                        <span className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-black/45 text-white">
                          {preset.badge}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-[#faf3ee] truncate">
                        {preset.name}
                      </div>
                      <div className="text-[10px] text-[#b49d92] truncate">
                        {preset.subtitle}
                      </div>
                    </button>
                    {preset.isCustom && (
                      <button
                        type="button"
                        onClick={() => onDeleteCustomPreset(preset.id)}
                        className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center shadow"
                        title="Xóa bộ lọc"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}

              {/* Save current settings as custom preset */}
              <button
                type="button"
                onClick={() => setShowSaveInput((v) => !v)}
                className="w-24 shrink-0 h-[96px] rounded-xl border border-dashed border-white/20 bg-white/[0.02] hover:bg-white/[0.06] flex flex-col items-center justify-center gap-1 text-[#d7c3b8]"
              >
                <Plus className="w-5 h-5 text-[#ffb563]" />
                <span className="text-[11px] font-medium text-center px-1">
                  Lưu bộ lọc riêng
                </span>
              </button>
            </div>

            {showSaveInput && (
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={savingName}
                  onChange={(e) => setSavingName(e.target.value)}
                  placeholder="Tên bộ lọc của bạn (vd: Đức Bà Áo Dài)..."
                  className="flex-1 bg-black/40 border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#ffb563]"
                />
                <button
                  type="button"
                  onClick={handleSave}
                  className="px-3.5 py-2 rounded-xl bg-[#ffb563] text-[#1a110e] text-xs font-bold"
                >
                  Lưu
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'skin' && (
          <div className="space-y-2.5 max-h-40 overflow-y-auto pr-1">
            {SKIN_SLIDERS.map((s) => (
              <div key={s.key}>
                <div className="flex justify-between text-xs mb-0.5">
                  <span className="text-[#e6d6cd] font-medium">{s.label}</span>
                  <span className="text-[#ffb563] font-semibold tabular-nums">
                    {params[s.key]}
                  </span>
                </div>
                <input
                  type="range"
                  min={s.min}
                  max={s.max}
                  value={params[s.key]}
                  onChange={(e) => updateField(s.key, Number(e.target.value))}
                  className="studio-slider"
                />
              </div>
            ))}
            <p className="text-[11px] text-[#9e897e]">
              Mẹo: Mức 40–55% giúp da mịn tự nhiên mà vẫn giữ rõ nét mắt, tóc và gạch Nhà thờ.
            </p>
          </div>
        )}

        {tab === 'color' && (
          <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
            {COLOR_SLIDERS.map((s) => (
              <div key={s.key}>
                <div className="flex justify-between text-xs">
                  <span className="text-[#e6d6cd]">{s.label}</span>
                  <span className="text-[#ffb563] font-semibold tabular-nums">
                    {params[s.key]}
                  </span>
                </div>
                <input
                  type="range"
                  min={s.min}
                  max={s.max}
                  value={params[s.key]}
                  onChange={(e) => updateField(s.key, Number(e.target.value))}
                  className="studio-slider"
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

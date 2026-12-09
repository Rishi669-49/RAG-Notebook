import { useState } from "react";
import { X } from "lucide-react";
import type { RagSettings, ResponseStyle } from "../types";

interface SettingsModalProps {
  open: boolean;
  settings: RagSettings;
  onClose: () => void;
  onSave: (patch: Partial<RagSettings>) => Promise<void>;
}

const STYLE_OPTIONS: { value: ResponseStyle; label: string; desc: string }[] = [
  {
    value: "concise",
    label: "Concise",
    desc: "Short bullet points and key facts.",
  },
  {
    value: "balanced",
    label: "Balanced",
    desc: "Clear student-friendly explanations.",
  },
  {
    value: "detailed",
    label: "Detailed",
    desc: "Step-by-step deep dive with full context.",
  },
  {
    value: "quiz",
    label: "Study quiz",
    desc: "Practice questions with answer key.",
  },
];

export function SettingsModal({
  open,
  settings,
  onClose,
  onSave,
}: SettingsModalProps) {
  const [topK, setTopK] = useState(settings.top_k);
  const [minSimilarity, setMinSimilarity] = useState(settings.min_similarity);
  const [style, setStyle] = useState<ResponseStyle>(settings.response_style);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  async function handleSave() {
    setSaving(true);
    try {
      await onSave({
        top_k: topK,
        min_similarity: minSimilarity,
        response_style: style,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0e101a]/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[#dce5f6] dark:border-[#2f324a] bg-white dark:bg-[#1c1f33] shadow-2xl p-6">
        <div className="flex items-center justify-between pb-4 border-b border-[#dce5f6] dark:border-[#2f324a]">
          <div>
            <h2
              id="settings-title"
              className="font-display text-lg font-semibold text-[#202642] dark:text-[#f4f5ff]"
            >
              Retrieval & Answer Settings
            </h2>
            <p className="text-[12px] text-[#5e6886] dark:text-[#aeb2c5]">
              Tune FAISS passage retrieval and anti-hallucination strictness.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-9 h-9 rounded-lg grid place-items-center text-[#5e6886] dark:text-[#aeb2c5] hover:bg-[#e5efff] dark:hover:bg-[#242841]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="py-5 flex flex-col gap-5">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="topk-range"
                className="text-[13px] font-semibold text-[#202642] dark:text-[#f4f5ff]"
              >
                Retrieved passages (Top-K)
              </label>
              <span className="font-mono tabular-nums text-[13px] font-semibold text-[#5864ca] dark:text-[#7885ff]">
                {topK} chunks
              </span>
            </div>
            <input
              id="topk-range"
              type="range"
              min={1}
              max={10}
              step={1}
              value={topK}
              onChange={(e) => setTopK(Number(e.target.value))}
              className="w-full accent-[#5b54cf]"
            />
            <p className="text-[12px] text-[#5e6886] dark:text-[#aeb2c5] mt-1">
              Number of top matching FAISS document chunks supplied to the answer generator.
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="sim-range"
                className="text-[13px] font-semibold text-[#202642] dark:text-[#f4f5ff]"
              >
                Grounding threshold (Cosine similarity)
              </label>
              <span className="font-mono tabular-nums text-[13px] font-semibold text-[#5864ca] dark:text-[#7885ff]">
                {minSimilarity.toFixed(2)}
              </span>
            </div>
            <input
              id="sim-range"
              type="range"
              min={0.15}
              max={0.7}
              step={0.05}
              value={minSimilarity}
              onChange={(e) => setMinSimilarity(Number(e.target.value))}
              className="w-full accent-[#5b54cf]"
            />
            <p className="text-[12px] text-[#5e6886] dark:text-[#aeb2c5] mt-1">
              Higher values reject weakly matching questions to prevent unsupported answers.
            </p>
          </div>

          <div>
            <span className="block text-[13px] font-semibold text-[#202642] dark:text-[#f4f5ff] mb-2">
              Answer style
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              {STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setStyle(opt.value)}
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    style === opt.value
                      ? "border-[#5b54cf] bg-[#e5e8ff]/70 dark:bg-[#5b54cf]/20"
                      : "border-[#dce5f6] dark:border-[#2f324a] hover:border-[#7885ff]/40"
                  }`}
                >
                  <div className="text-[13px] font-semibold text-[#202642] dark:text-[#f4f5ff]">
                    {opt.label}
                  </div>
                  <div className="text-[11px] text-[#5e6886] dark:text-[#aeb2c5] mt-0.5">
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-[#dce5f6] dark:border-[#2f324a]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[#dce5f6] dark:border-[#2f324a] text-[13px] font-medium text-[#5e6886] dark:text-[#aeb2c5] hover:text-[#202642] dark:hover:text-[#f4f5ff]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="send-grad px-4 py-2 rounded-xl text-white text-[13px] font-semibold disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save settings"}
          </button>
        </div>
      </div>
    </div>
  );
}

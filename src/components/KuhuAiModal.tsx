import React, { useState } from 'react';
import { Check, Send, Sparkles, Wand2, X } from 'lucide-react';
import {
  askGeminiCoach,
  isGeminiAvailable,
  parseCheckinWithGemini,
  parseNaturalCheckinOffline,
} from '../lib/geminiAi';
import { createEmptyLog } from '../lib/storage';
import type { CyclePrediction, DailyLog, UserSettings } from '../types/cycle';
import { MascotCompanion } from './MascotCompanion';

interface KuhuAiModalProps {
  dateKey: string;
  initialLog?: DailyLog;
  logs: DailyLog[];
  prediction: CyclePrediction;
  settings: UserSettings;
  onSaveLog: (log: DailyLog) => Promise<void>;
  onOpenProfile?: () => void;
  onClose: () => void;
}

const STARTER_PROMPTS = [
  'Why might I feel this way today?',
  'Explain my BBT & fertile window',
  'Warm drink & gentle movement ideas',
];

export const KuhuAiModal: React.FC<KuhuAiModalProps> = ({
  dateKey,
  initialLog,
  logs,
  prediction,
  settings,
  onSaveLog,
  onOpenProfile,
  onClose,
}) => {
  const [mode, setMode] = useState<'ask' | 'smart_log'>('ask');
  const [query, setQuery] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [parsedPreview, setParsedPreview] = useState<DailyLog | null>(null);
  const aiReady = isGeminiAvailable(settings.geminiApiKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAsk = async (promptText?: string) => {
    const q = (promptText ?? query).trim();
    if (!q || busy) return;
    if (!aiReady) {
      setError('Add a Gemini key in Profile → Kuhu AI (Gemini), or use Smart chat-to-log offline.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const reply = await askGeminiCoach(settings.geminiApiKey, q, prediction, logs, settings);
      setAnswer(reply);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach Gemini right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleParseLog = async () => {
    const raw = query.trim();
    if (!raw || busy) return;
    const base = initialLog ?? createEmptyLog(dateKey);

    setBusy(true);
    setError(null);
    try {
      const result = aiReady
        ? await parseCheckinWithGemini(settings.geminiApiKey, raw, base)
        : parseNaturalCheckinOffline(raw, base);
      setParsedPreview(result);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyParsed = async () => {
    if (!parsedPreview) return;
    await onSaveLog(parsedPreview);
    onClose();
  };

  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="Ask Kuhu AI">
      <div className="sheet-panel">
        <div className="sheet-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <MascotCompanion phase={prediction.currentPhase} size={42} mood="happy" />
            <div>
              <h2 className="section-heading" style={{ margin: 0 }}>
                Ask Kuhu AI
              </h2>
              <p className="section-sub">
                {aiReady ? 'Gemini 2.5 Flash · De-identified' : 'Offline smart parser ready'}
              </p>
            </div>
          </div>
          <button type="button" className="cal-nav-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="sheet-body">
          {/* Clean mode toggle */}
          <div className="chip-group">
            <button
              type="button"
              className={`chip ${mode === 'ask' ? 'active menstrual' : ''}`}
              onClick={() => {
                setMode('ask');
                setError(null);
              }}
            >
              <Sparkles size={14} />
              Ask cycle coach
            </button>
            <button
              type="button"
              className={`chip ${mode === 'smart_log' ? 'active fertile' : ''}`}
              onClick={() => {
                setMode('smart_log');
                setError(null);
              }}
            >
              <Wand2 size={14} />
              Smart chat-to-log
            </button>
          </div>

          {!aiReady && mode === 'ask' && onOpenProfile && (
            <div className="bridge-guide-box" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <span>AI chat needs a Gemini key in Profile settings.</span>
              <button
                type="button"
                className="chip active"
                onClick={() => {
                  onClose();
                  onOpenProfile();
                }}
              >
                Open Profile
              </button>
            </div>
          )}

          {mode === 'ask' && (
            <>
              <div className="quick-chip-scroll">
                {STARTER_PROMPTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className="chip"
                    onClick={() => {
                      setQuery(p);
                      void handleAsk(p);
                    }}
                  >
                    {p}
                  </button>
                ))}
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  className="text-input"
                  placeholder="Ask about cramps, phase, BBT, cravings..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleAsk();
                  }}
                />
                <button
                  type="button"
                  className="btn-primary"
                  style={{ flex: '0 0 auto' }}
                  disabled={busy}
                  onClick={() => void handleAsk()}
                >
                  <Send size={16} />
                </button>
              </div>

              {answer && (
                <div className="bridge-guide-box" style={{ color: 'var(--ink-primary)', whiteSpace: 'pre-line' }}>
                  {answer}
                </div>
              )}
            </>
          )}

          {mode === 'smart_log' && (
            <>
              <textarea
                rows={2}
                className="textarea-input"
                placeholder='Type naturally, e.g. "drawing pain, bloated, stress, walking, slept 7.5h, 1.5 L water, temp 36.7"'
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => void handleParseLog()}>
                <Wand2 size={16} />
                {busy ? 'Reading note...' : 'Extract check-in fields'}
              </button>

              {parsedPreview && (
                <div className="bridge-guide-box" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <strong>Ready to save for {dateKey}:</strong>
                  <div className="chip-group">
                    {parsedPreview.flow !== 'none' && (
                      <span className="chip active menstrual">Flow: {parsedPreview.flow}</span>
                    )}
                    {parsedPreview.symptoms.map((s) => (
                      <span key={s} className="chip active">
                        {s}
                      </span>
                    ))}
                    {parsedPreview.moods.map((m) => (
                      <span key={m} className="chip active">
                        {m}
                      </span>
                    ))}
                    {(parsedPreview.triggers ?? []).map((t) => (
                      <span key={t} className="chip active">
                        {t}
                      </span>
                    ))}
                    {(parsedPreview.activities ?? []).map((a) => (
                      <span key={a} className="chip active fertile">
                        {a}
                      </span>
                    ))}
                    {parsedPreview.bbtCelsius !== undefined && (
                      <span className="chip active fertile">{parsedPreview.bbtCelsius}°C</span>
                    )}
                    {parsedPreview.sleepHours !== undefined && (
                      <span className="chip active fertile">{parsedPreview.sleepHours}h sleep</span>
                    )}
                    {parsedPreview.waterLitres !== undefined && (
                      <span className="chip active fertile">{parsedPreview.waterLitres} L water</span>
                    )}
                    {parsedPreview.ovulationTest !== 'none' && (
                      <span className="chip active fertile">LH: {parsedPreview.ovulationTest}</span>
                    )}
                  </div>
                  <button type="button" className="btn-primary" onClick={() => void handleApplyParsed()}>
                    <Check size={16} />
                    Save to today
                  </button>
                </div>
              )}
            </>
          )}

          {error && (
            <p style={{ margin: 0, color: 'var(--accent-menstrual)', fontSize: '0.84rem', fontWeight: 600 }}>
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

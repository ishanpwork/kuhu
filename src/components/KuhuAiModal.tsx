import React, { useState } from 'react';
import { Check, Send, X } from 'lucide-react';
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

function looksLikeQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.endsWith('?')) return true;
  return /^(why|how|what|when|where|who|can|could|should|would|is|are|do|does|explain|tell|give|suggest|help)\b/i.test(
    trimmed
  );
}

function hasExtractedLogSignals(parsed: DailyLog, base: DailyLog): boolean {
  return (
    parsed.flow !== base.flow ||
    parsed.symptoms.length > base.symptoms.length ||
    parsed.moods.length > base.moods.length ||
    (parsed.triggers?.length ?? 0) > (base.triggers?.length ?? 0) ||
    (parsed.activities?.length ?? 0) > (base.activities?.length ?? 0) ||
    parsed.bbtCelsius !== base.bbtCelsius ||
    parsed.sleepHours !== base.sleepHours ||
    parsed.waterLitres !== base.waterLitres ||
    parsed.ovulationTest !== base.ovulationTest ||
    parsed.pillTaken !== base.pillTaken
  );
}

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
  const aiReady = isGeminiAvailable(settings.geminiApiKey);
  const [query, setQuery] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [parsedPreview, setParsedPreview] = useState<DailyLog | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (promptText?: string) => {
    const raw = (promptText ?? query).trim();
    if (!raw || busy) return;

    const base = initialLog ?? createEmptyLog(dateKey);
    const offlineParsed = parseNaturalCheckinOffline(raw, base);
    const isQuestion = looksLikeQuestion(raw);

    setBusy(true);
    setError(null);
    setAnswer(null);
    setParsedPreview(null);

    try {
      if (isQuestion) {
        if (hasExtractedLogSignals(offlineParsed, base)) {
          setParsedPreview(offlineParsed);
        }
        if (aiReady) {
          const reply = await askGeminiCoach(settings.geminiApiKey, raw, prediction, logs, settings);
          setAnswer(reply);
        } else if (!hasExtractedLogSignals(offlineParsed, base)) {
          setError('Add a free Gemini key in Profile → Kuhu AI for Q&A, or type symptoms/vitals to log offline.');
        }
        return;
      }

      const parsed = aiReady
        ? await parseCheckinWithGemini(settings.geminiApiKey, raw, base)
        : offlineParsed;

      if (hasExtractedLogSignals(parsed, base)) {
        setParsedPreview(parsed);
      } else if (aiReady) {
        const reply = await askGeminiCoach(settings.geminiApiKey, raw, prediction, logs, settings);
        setAnswer(reply);
      } else {
        setParsedPreview(parsed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach Gemini right now.');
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
                {aiReady
                  ? 'Ask anything or type how you feel to log'
                  : 'Type how you feel to quick-log offline'}
              </p>
            </div>
          </div>
          <button type="button" className="cal-nav-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="sheet-body">
          {!aiReady && onOpenProfile && (
            <div
              className="bridge-guide-box"
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}
            >
              <span>Quick-logging works offline. Add a Gemini key in Profile for AI Q&amp;A.</span>
              <button
                type="button"
                className="chip active"
                onClick={() => {
                  onClose();
                  onOpenProfile();
                }}
              >
                Profile
              </button>
            </div>
          )}

          <div className="quick-chip-scroll">
            {STARTER_PROMPTS.map((p) => (
              <button
                key={p}
                type="button"
                className="chip"
                onClick={() => {
                  setQuery(p);
                  void handleSubmit(p);
                }}
              >
                {p}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <textarea
              rows={2}
              className="textarea-input"
              placeholder='Ask a question, or type e.g. "drawing pain, bloated, 1.5 L water"'
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
            />
            <button
              type="button"
              className="btn-primary"
              style={{ flex: '0 0 auto', minHeight: 44 }}
              disabled={busy}
              aria-label="Send"
              onClick={() => void handleSubmit()}
            >
              <Send size={16} />
            </button>
          </div>

          {answer && (
            <div className="bridge-guide-box" style={{ color: 'var(--ink-primary)', whiteSpace: 'pre-line' }}>
              {answer}
            </div>
          )}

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

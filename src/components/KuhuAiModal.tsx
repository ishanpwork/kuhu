import React, { useEffect, useRef, useState } from 'react';
import { Brain, Check, Send, Trash2, X } from 'lucide-react';
import {
  appendAndCompactAiMemory,
  askGeminiCoach,
  assessAiInputGuardrail,
  getGeminiProxyUrl,
  isGeminiAvailable,
  parseCheckinWithGemini,
  parseNaturalCheckinOffline,
  resolveGeminiModel,
} from '../lib/geminiAi';
import {
  clearAiChatMemory,
  createEmptyAiChatMemory,
  createEmptyLog,
  loadAiChatMemory,
  saveAiChatMemory,
} from '../lib/storage';
import {
  GEMINI_MODEL_OPTIONS,
  type AiChatMemoryState,
  type AiChatMessage,
  type CyclePrediction,
  type DailyLog,
  type UserSettings,
} from '../types/cycle';
import { MascotCompanion } from './MascotCompanion';

interface KuhuAiModalProps {
  dateKey: string;
  initialLog?: DailyLog;
  logs: DailyLog[];
  prediction: CyclePrediction;
  settings: UserSettings;
  onUpdateSettings?: (next: UserSettings) => void;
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

function makeMessageId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export const KuhuAiModal: React.FC<KuhuAiModalProps> = ({
  dateKey,
  initialLog,
  logs,
  prediction,
  settings,
  onUpdateSettings,
  onSaveLog,
  onOpenProfile,
  onClose,
}) => {
  const proxyUrl = getGeminiProxyUrl(settings.aiProxyUrl);
  const aiReady = isGeminiAvailable(settings.geminiApiKey, settings.aiProxyUrl);
  const activeModel = resolveGeminiModel(settings.geminiModel);
  const visibleModels = GEMINI_MODEL_OPTIONS.filter((opt) =>
    opt.provider === 'workers-ai' ? Boolean(proxyUrl) : Boolean(settings.geminiApiKey?.trim() || proxyUrl)
  );
  const [query, setQuery] = useState('');
  const [memory, setMemory] = useState<AiChatMemoryState>(() => createEmptyAiChatMemory());
  const [showMemory, setShowMemory] = useState(false);
  const [parsedPreview, setParsedPreview] = useState<DailyLog | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    void loadAiChatMemory().then((loaded) => {
      if (active) setMemory(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [memory.messages.length, parsedPreview, busy]);

  const recordTurn = async (userText: string, assistantText: string) => {
    const now = new Date().toISOString();
    const additions: AiChatMessage[] = [
      { id: makeMessageId('u'), role: 'user', text: userText, createdAt: now },
      { id: makeMessageId('a'), role: 'assistant', text: assistantText, createdAt: now },
    ];
    const nextMemory = await appendAndCompactAiMemory(memory, additions, {
      apiKey: settings.geminiApiKey,
      model: activeModel,
      proxyUrl: settings.aiProxyUrl,
    });
    setMemory(nextMemory);
    await saveAiChatMemory(nextMemory);
  };

  const handleSubmit = async (promptText?: string) => {
    const raw = (promptText ?? query).trim();
    if (!raw || busy) return;

    const guardrail = assessAiInputGuardrail(raw);
    if (guardrail.status === 'crisis' && guardrail.directReply) {
      setError(null);
      setParsedPreview(null);
      await recordTurn(raw, guardrail.directReply);
      setQuery('');
      return;
    }

    const base = initialLog ?? createEmptyLog(dateKey);
    const offlineParsed = parseNaturalCheckinOffline(raw, base);
    const isQuestion = looksLikeQuestion(raw);

    setBusy(true);
    setError(null);
    setParsedPreview(null);

    try {
      if (isQuestion) {
        if (hasExtractedLogSignals(offlineParsed, base)) {
          setParsedPreview(offlineParsed);
        }
        if (aiReady) {
          const reply = await askGeminiCoach(
            settings.geminiApiKey,
            raw,
            prediction,
            logs,
            settings,
            memory
          );
          await recordTurn(raw, reply);
          setQuery('');
        } else if (hasExtractedLogSignals(offlineParsed, base)) {
          const prefix = guardrail.urgentNotice ? `${guardrail.urgentNotice}\n\n` : '';
          await recordTurn(
            raw,
            `${prefix}Spotted check-in details for ${dateKey} below. Tap Save to today to add them, or connect Workers AI / Gemini in Profile for full Q&A.`
          );
          setQuery('');
        } else if (guardrail.urgentNotice) {
          await recordTurn(raw, guardrail.urgentNotice);
          setQuery('');
        } else {
          setError('Connect a free Cloudflare Worker URL or add a Gemini key in Profile → Kuhu AI for Q&A, or type symptoms/vitals to log offline.');
        }
        return;
      }

      const parsed = aiReady
        ? await parseCheckinWithGemini(
            settings.geminiApiKey,
            raw,
            base,
            activeModel,
            settings.aiProxyUrl
          )
        : offlineParsed;

      if (hasExtractedLogSignals(parsed, base)) {
        setParsedPreview(parsed);
        await recordTurn(
          raw,
          `Ready to save what you shared for ${dateKey}. Tap Save to today below whenever it looks right.`
        );
        setQuery('');
      } else if (aiReady) {
        const reply = await askGeminiCoach(
          settings.geminiApiKey,
          raw,
          prediction,
          logs,
          settings,
          memory
        );
        await recordTurn(raw, reply);
        setQuery('');
      } else {
        setParsedPreview(parsed);
        await recordTurn(raw, `Prepared a note check-in for ${dateKey} below.`);
        setQuery('');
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
    const savedMsg: AiChatMessage = {
      id: makeMessageId('s'),
      role: 'assistant',
      text: `Saved your log for ${dateKey}.`,
      createdAt: new Date().toISOString(),
      savedLogDate: dateKey,
    };
    const nextMemory = await appendAndCompactAiMemory(memory, [savedMsg], {
      apiKey: settings.geminiApiKey,
      model: activeModel,
      forceGemini: false,
    });
    setMemory(nextMemory);
    await saveAiChatMemory(nextMemory);
    setParsedPreview(null);
  };

  const handleClearMemory = async () => {
    await clearAiChatMemory();
    setMemory(createEmptyAiChatMemory());
    setShowMemory(false);
    setParsedPreview(null);
    setError(null);
  };

  const hasThread = memory.messages.length > 0 || Boolean(memory.compactedSummary);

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
                  ? 'Running chat with on-device memory'
                  : 'Type how you feel to quick-log offline'}
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {hasThread && (
              <button
                type="button"
                className="cal-nav-btn"
                onClick={() => void handleClearMemory()}
                aria-label="Clear chat memory"
                title="Clear chat & memory"
              >
                <Trash2 size={16} />
              </button>
            )}
            <button type="button" className="cal-nav-btn" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>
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

          {aiReady && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <div className="chip-group" role="group" aria-label="AI model">
                {visibleModels.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`chip ${activeModel === opt.id ? 'active fertile' : ''}`}
                    disabled={!onUpdateSettings}
                    onClick={() => onUpdateSettings?.({ ...settings, geminiModel: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {memory.compactedSummary && (
                <button
                  type="button"
                  className={`chip ${showMemory ? 'active' : ''}`}
                  onClick={() => setShowMemory((v) => !v)}
                >
                  <Brain size={13} style={{ marginRight: 4 }} />
                  Memory ({memory.compactedTurnCount})
                </button>
              )}
            </div>
          )}

          {showMemory && memory.compactedSummary && (
            <div className="bridge-guide-box" style={{ fontSize: '0.82rem' }}>
              <strong>On-device compacted memory ({memory.compactedTurnCount} older turns):</strong>
              <p style={{ margin: '6px 0 0', whiteSpace: 'pre-line', color: 'var(--ink-secondary)' }}>
                {memory.compactedSummary}
              </p>
            </div>
          )}

          {memory.messages.length > 0 && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                maxHeight: 230,
                overflowY: 'auto',
                paddingRight: 2,
              }}
            >
              {memory.messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className="bridge-guide-box"
                    style={{
                      alignSelf: isUser ? 'flex-end' : 'flex-start',
                      maxWidth: '90%',
                      background: isUser ? 'var(--accent-fertile-soft, rgba(124, 152, 133, 0.14))' : undefined,
                      color: 'var(--ink-primary)',
                      whiteSpace: 'pre-line',
                    }}
                  >
                    <strong style={{ display: 'block', fontSize: '0.74rem', color: 'var(--ink-secondary)', marginBottom: 2 }}>
                      {isUser ? 'You' : 'Kuhu'}
                    </strong>
                    {msg.text}
                  </div>
                );
              })}
              <div ref={threadEndRef} />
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

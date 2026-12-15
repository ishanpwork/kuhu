import React, { useEffect, useMemo, useState } from 'react';
import {
  BotMessageSquare,
  Check,
  Droplets,
  HeartHandshake,
  HeartPulse,
  Lock,
  Send,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import {
  buildCareSyncBackUrl,
  buildTailoredCareAdvice,
  createCareSyncEvent,
  enqueueLocalCareEvent,
  fetchCareSnapshotFromRelay,
  pushCareEventToRelay,
  saveCarerSession,
  type CareSanitizedLog,
  type CareSnapshot,
  type CarerSession,
  type CareSyncEvent,
} from '../lib/careCircle';
import { addDays, formatShortDate, todayKey } from '../lib/dates';
import { askCareAi, getGeminiProxyUrl } from '../lib/geminiAi';
import {
  CARE_ACTION_OPTIONS,
  CARE_ROLE_LABELS,
  SYMPTOM_OPTIONS,
  type FlowIntensity,
} from '../types/cycle';
import { MascotCompanion } from './MascotCompanion';
import { FlowGlyph, SymptomIcon } from './SymbolIcons';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

interface CarerHelperViewProps {
  initialSession: CarerSession;
  onExitCarerMode: () => void;
}

const FLOW_OPTIONS: Array<{ value: FlowIntensity; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'spotting', label: 'Spotting' },
  { value: 'light', label: 'Light' },
  { value: 'medium', label: 'Medium' },
  { value: 'heavy', label: 'Heavy' },
  { value: 'clots', label: 'Clots' },
];

const CARER_STARTER_PROMPTS = [
  'How can I help with cramps right now?',
  'What snacks or drinks help in this phase?',
  'Best way to support without hovering?',
];

const PRIMARY_SYMPTOM_COUNT = 6;

export const CarerHelperView: React.FC<CarerHelperViewProps> = ({
  initialSession,
  onExitCarerMode,
}) => {
  const [session, setSession] = useState<CarerSession>(initialSession);
  const [carerTab, setCarerTab] = useState<'log' | 'advice' | 'ai'>('log');
  const today = todayKey();
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [showAllSymptoms, setShowAllSymptoms] = useState(false);
  const [showPinBanner, setShowPinBanner] = useState(true);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [lastSyncLink, setLastSyncLink] = useState<string | null>(null);

  // Ask Care AI state
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiReply, setAiReply] = useState<string | null>(null);
  const [aiMode, setAiMode] = useState<'gemini' | 'offline' | null>(null);
  const [aiBusy, setAiBusy] = useState(false);

  const snapshot: CareSnapshot = session.snapshot;
  const relayUrl = getGeminiProxyUrl();

  const initialDayLog = useMemo<CareSanitizedLog>(() => {
    const found = snapshot.recentLogs.find((l) => l.date === selectedDate);
    return (
      found ?? {
        date: selectedDate,
        flow: 'none',
        symptoms: [],
        moods: [],
        careActions: [],
        updatedAt: new Date().toISOString(),
      }
    );
  }, [snapshot.recentLogs, selectedDate]);

  const [draftFlow, setDraftFlow] = useState<FlowIntensity>(initialDayLog.flow);
  const [draftSymptoms, setDraftSymptoms] = useState<string[]>(initialDayLog.symptoms);
  const [draftCare, setDraftCare] = useState<string[]>(initialDayLog.careActions);

  useEffect(() => {
    setDraftFlow(initialDayLog.flow);
    setDraftSymptoms(initialDayLog.symptoms);
    setDraftCare(initialDayLog.careActions);
  }, [initialDayLog]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', snapshot.theme || 'rose_cream');
  }, [snapshot.theme]);

  // Configure dynamic PWA manifest + title so "Add to Home Screen" pins Carer Helper Mode directly
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const prevTitle = document.title;
    const careTitle = `${snapshot.recipientName}'s Care Circle`;
    document.title = careTitle;

    const appleMeta = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    const prevAppleTitle = appleMeta?.getAttribute('content') ?? 'Kuhu';
    appleMeta?.setAttribute('content', 'Care Circle');

    const manifestLink = document.querySelector('link[rel="manifest"]');
    const prevManifestHref = manifestLink?.getAttribute('href') ?? './manifest.webmanifest';

    if (manifestLink && typeof window !== 'undefined') {
      const icon192 = new URL('./icons/icon-192.png', window.location.href).toString();
      const icon512 = new URL('./icons/icon-512.png', window.location.href).toString();
      const dynamicManifest = {
        name: careTitle,
        short_name: 'Care Circle',
        description: `Private Care Circle helper for ${snapshot.recipientName}.`,
        start_url: window.location.href,
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#FDF8F8',
        theme_color: '#FDF8F8',
        icons: [
          { src: icon192, sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: icon512, sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      };
      try {
        const encoded = encodeURIComponent(JSON.stringify(dynamicManifest));
        manifestLink.setAttribute('href', `data:application/manifest+json,${encoded}`);
      } catch {
        // ignore manifest override issues
      }
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);

    return () => {
      document.title = prevTitle;
      appleMeta?.setAttribute('content', prevAppleTitle);
      if (manifestLink) manifestLink.setAttribute('href', prevManifestHref);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    };
  }, [snapshot.recipientName]);

  // Refresh encrypted snapshot from relay + flush any offline queued events
  useEffect(() => {
    if (!relayUrl) return;
    let active = true;

    const syncWithRelay = async () => {
      const fresh = await fetchCareSnapshotFromRelay(relayUrl, session.circleId, session.circleKey);
      if (!active) return;

      let nextPending = [...session.pendingEvents];
      if (nextPending.length > 0) {
        const stillPending: CareSyncEvent[] = [];
        for (const ev of nextPending) {
          const ok = await pushCareEventToRelay(relayUrl, session.circleId, session.circleKey, ev);
          if (!ok) stillPending.push(ev);
        }
        nextPending = stillPending;
      }

      if (fresh) {
        const updatedSession: CarerSession = {
          ...session,
          snapshot: fresh,
          pendingEvents: nextPending,
          savedAt: new Date().toISOString(),
        };
        setSession(updatedSession);
        saveCarerSession(updatedSession);
      } else if (nextPending.length !== session.pendingEvents.length) {
        const updatedSession: CarerSession = {
          ...session,
          pendingEvents: nextPending,
          savedAt: new Date().toISOString(),
        };
        setSession(updatedSession);
        saveCarerSession(updatedSession);
      }
    };

    void syncWithRelay();
    const onOnline = () => void syncWithRelay();
    window.addEventListener('online', onOnline);
    return () => {
      active = false;
      window.removeEventListener('online', onOnline);
    };
  }, [relayUrl, session.circleId, session.circleKey]);

  const showNotice = (msg: string) => {
    setStatusToast(msg);
    window.setTimeout(() => setStatusToast(null), 3200);
  };

  const toggleItem = (list: string[], item: string) =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

  const liveActiveLog: CareSanitizedLog = useMemo(
    () => ({
      date: selectedDate,
      flow: draftFlow,
      symptoms: draftSymptoms,
      moods: initialDayLog.moods,
      careActions: draftCare,
      careUpdatedBy: snapshot.carerName,
      updatedAt: new Date().toISOString(),
    }),
    [selectedDate, draftFlow, draftSymptoms, initialDayLog.moods, draftCare, snapshot.carerName]
  );

  const careAdvice = useMemo(
    () => buildTailoredCareAdvice(snapshot, liveActiveLog),
    [snapshot, liveActiveLog]
  );

  const persistAndSyncEvent = async (
    nextFlow: FlowIntensity,
    nextSymptoms: string[],
    nextCare: string[]
  ) => {
    if (snapshot.paused) {
      showNotice(`Care Circle is paused by ${snapshot.recipientName}.`);
      return;
    }
    setSaving(true);
    try {
      const event = createCareSyncEvent(
        session.circleId,
        snapshot.carerName,
        selectedDate,
        nextFlow,
        nextSymptoms,
        nextCare
      );

      // Update local carer snapshot immediately
      const updatedRecentLogs = [
        ...snapshot.recentLogs.filter((l) => l.date !== selectedDate),
        {
          date: selectedDate,
          flow: nextFlow,
          symptoms: nextSymptoms,
          moods: initialDayLog.moods,
          careActions: nextCare,
          careUpdatedBy: snapshot.carerName,
          updatedAt: event.updatedAt,
        },
      ].sort((a, b) => a.date.localeCompare(b.date));

      const nextSnapshot: CareSnapshot = {
        ...snapshot,
        recentLogs: updatedRecentLogs,
        updatedAt: event.updatedAt,
      };

      // Always deliver to same-device local channel
      enqueueLocalCareEvent(event);

      let relaySynced = false;
      if (relayUrl) {
        relaySynced = await pushCareEventToRelay(
          relayUrl,
          session.circleId,
          session.circleKey,
          event
        );
      }

      const nextPending = relaySynced
        ? session.pendingEvents
        : [...session.pendingEvents, event].slice(-30);

      const nextSession: CarerSession = {
        ...session,
        snapshot: nextSnapshot,
        pendingEvents: nextPending,
        savedAt: event.updatedAt,
      };
      setSession(nextSession);
      saveCarerSession(nextSession);

      if (!relayUrl && typeof window !== 'undefined') {
        const baseHref = `${window.location.origin}${window.location.pathname}`;
        const syncLink = await buildCareSyncBackUrl(baseHref, session.circleKey, event);
        setLastSyncLink(syncLink);
      } else {
        setLastSyncLink(null);
      }

      showNotice(
        relaySynced
          ? `Auto-saved for ${snapshot.recipientName} — no morning approval needed.`
          : relayUrl
            ? 'Saved offline — will auto-sync as soon as online.'
            : `Saved locally for ${snapshot.recipientName}.`
      );
    } finally {
      setSaving(false);
    }
  };

  const handleQuickLogCareFromAdvice = async (careAction: string) => {
    const nextCare = draftCare.includes(careAction) ? draftCare : [...draftCare, careAction];
    setDraftCare(nextCare);
    await persistAndSyncEvent(draftFlow, draftSymptoms, nextCare);
  };

  const handleAskCareAi = async (preset?: string) => {
    const q = (preset ?? aiQuestion).trim();
    if (!q || aiBusy) return;
    setAiBusy(true);
    try {
      const res = await askCareAi(undefined, q, snapshot, liveActiveLog);
      setAiReply(res.reply);
      setAiMode(res.mode);
    } finally {
      setAiBusy(false);
    }
  };

  const handleShareSyncLink = async () => {
    if (!lastSyncLink) return;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `Care update for ${snapshot.recipientName}`,
          text: `Tap to auto-save ${snapshot.carerName}'s Care Circle check-in:`,
          url: lastSyncLink,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(lastSyncLink);
      showNotice('Sync link copied.');
    } catch {
      showNotice('Could not copy link.');
    }
  };

  const dayChoices = [
    { label: 'Today', date: today },
    { label: 'Yesterday', date: addDays(today, -1) },
    { label: formatShortDate(addDays(today, -2)), date: addDays(today, -2) },
  ];

  const visibleSymptoms = showAllSymptoms
    ? SYMPTOM_OPTIONS
    : SYMPTOM_OPTIONS.slice(0, PRIMARY_SYMPTOM_COUNT);

  const phaseLabel = snapshot.prediction.currentPhase
    ? snapshot.prediction.currentPhase.charAt(0).toUpperCase() +
      snapshot.prediction.currentPhase.slice(1)
    : 'Steady rhythm';

  return (
    <div className="app-frame">
      <header className="top-header">
        <div className="brand-wrap">
          <div className="brand-date-line">
            Care Circle · {snapshot.carerName} ({CARE_ROLE_LABELS[snapshot.role]})
          </div>
          <h1 className="brand-title">Helping {snapshot.recipientName}</h1>
        </div>
        <div className="header-right-group">
          <span className="goal-pill" title="Private notes stay hidden">
            <Lock size={13} aria-hidden="true" />
            <span className="goal-pill-label">Notes hidden</span>
          </span>
          <MascotCompanion phase={snapshot.prediction.currentPhase} size={38} mood="happy" />
        </div>
      </header>

      <main className="main-content">
        {/* Safe Cycle Context Hero */}
        <section className="surface-card" style={{ padding: '16px 18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--accent-menstrual)' }}>
                {phaseLabel}
                {snapshot.prediction.currentCycleDay !== null
                  ? ` · Cycle Day ${snapshot.prediction.currentCycleDay}`
                  : ''}
              </div>
              <div style={{ fontWeight: 600, fontSize: '0.96rem', marginTop: 2 }}>
                {snapshot.prediction.daysUntilNextPeriod !== null
                  ? snapshot.prediction.daysUntilNextPeriod === 0
                    ? 'Period expected around today'
                    : `Next period in ~${snapshot.prediction.daysUntilNextPeriod}d`
                  : snapshot.prediction.pregnancyWeek !== undefined
                    ? `Pregnancy Week ${snapshot.prediction.pregnancyWeek}`
                    : 'Ready to log comfort & flow'}
              </div>
            </div>
            <span
              className="hero-symbol-chip"
              style={{
                background: 'var(--accent-fertile-soft)',
                color: 'var(--accent-fertile)',
                borderColor: 'transparent',
              }}
            >
              <ShieldCheck size={13} aria-hidden="true" />
              Auto-saves
            </span>
          </div>
        </section>

        {snapshot.paused && (
          <section
            className="surface-card"
            style={{
              padding: '14px 16px',
              background: 'var(--accent-gold-soft)',
              borderColor: 'var(--accent-gold)',
            }}
          >
            <strong style={{ fontSize: '0.88rem' }}>Care Circle is paused</strong>
            <p className="section-sub" style={{ marginTop: 2 }}>
              {snapshot.recipientName} paused Care Circle for now. You can still view Care Advice
              anytime.
            </p>
          </section>
        )}

        {showPinBanner && (
          <section className="mascot-whisper-card" style={{ padding: '12px 14px', gap: 10 }}>
            <Smartphone
              size={18}
              style={{ color: 'var(--accent-menstrual)', flexShrink: 0 }}
              aria-hidden="true"
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: '0.84rem' }}>Pin to Home Screen</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>
                Safari: Share → Add to Home Screen · Chrome: Menu → Add to Home screen
              </div>
            </div>
            {installPrompt && (
              <button
                type="button"
                className="chip active menstrual"
                style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.78rem' }}
                onClick={() => void installPrompt.prompt()}
              >
                Install
              </button>
            )}
            <button
              type="button"
              className="cal-nav-btn"
              aria-label="Dismiss Home Screen tip"
              onClick={() => setShowPinBanner(false)}
            >
              <X size={16} />
            </button>
          </section>
        )}

        {/* Mode Switcher */}
        <div className="chip-group" role="tablist" aria-label="Carer Helper Mode sections">
          <button
            type="button"
            role="tab"
            aria-selected={carerTab === 'log'}
            className={`chip ${carerTab === 'log' ? 'active menstrual' : ''}`}
            onClick={() => setCarerTab('log')}
          >
            <HeartHandshake size={14} />
            Log support
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={carerTab === 'advice'}
            className={`chip ${carerTab === 'advice' ? 'active fertile' : ''}`}
            onClick={() => setCarerTab('advice')}
          >
            <Sparkles size={14} />
            Care Advice
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={carerTab === 'ai'}
            className={`chip ${carerTab === 'ai' ? 'active' : ''}`}
            onClick={() => setCarerTab('ai')}
          >
            <BotMessageSquare size={14} />
            Ask Care AI
          </button>
        </div>

        {carerTab === 'log' && (
          <section className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="chip-group">
              {dayChoices.map((dc) => (
                <button
                  key={dc.date}
                  type="button"
                  className={`chip ${selectedDate === dc.date ? 'active' : ''}`}
                  onClick={() => setSelectedDate(dc.date)}
                >
                  {dc.label}
                </button>
              ))}
            </div>

            <div>
              <span className="field-label field-label-icon">
                <Droplets size={14} aria-hidden="true" />
                Flow
              </span>
              <div className="chip-group">
                {FLOW_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={snapshot.paused}
                    className={`chip ${draftFlow === opt.value ? 'active menstrual' : ''}`}
                    onClick={() => setDraftFlow(opt.value)}
                  >
                    <FlowGlyph flow={opt.value} />
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="field-label field-label-icon">
                <HeartPulse size={14} aria-hidden="true" />
                Symptoms noticed
              </span>
              <div className="chip-group">
                {visibleSymptoms.map((symptom) => (
                  <button
                    key={symptom}
                    type="button"
                    disabled={snapshot.paused}
                    className={`chip ${draftSymptoms.includes(symptom) ? 'active' : ''}`}
                    onClick={() => setDraftSymptoms((prev) => toggleItem(prev, symptom))}
                  >
                    <SymptomIcon symptom={symptom} size={13} />
                    {symptom}
                  </button>
                ))}
                <button
                  type="button"
                  className="chip"
                  style={{ borderStyle: 'dashed', color: 'var(--accent-menstrual)' }}
                  onClick={() => setShowAllSymptoms((v) => !v)}
                >
                  {showAllSymptoms
                    ? 'Less'
                    : `+${SYMPTOM_OPTIONS.length - PRIMARY_SYMPTOM_COUNT} more`}
                </button>
              </div>
            </div>

            <div>
              <span className="field-label field-label-icon">
                <HeartHandshake size={14} aria-hidden="true" />
                Care given
              </span>
              <div className="chip-group">
                {CARE_ACTION_OPTIONS.map((care) => (
                  <button
                    key={care}
                    type="button"
                    disabled={snapshot.paused}
                    className={`chip ${draftCare.includes(care) ? 'active fertile' : ''}`}
                    onClick={() => setDraftCare((prev) => toggleItem(prev, care))}
                  >
                    {care}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              className="btn-primary"
              disabled={saving || snapshot.paused}
              onClick={() => void persistAndSyncEvent(draftFlow, draftSymptoms, draftCare)}
            >
              <Check size={16} />
              {saving
                ? 'Saving...'
                : `Auto-save for ${snapshot.recipientName}`}
            </button>

            {lastSyncLink && (
              <div className="bridge-guide-box" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span style={{ fontSize: '0.82rem' }}>
                  No cloud relay configured—tap below to send this encrypted check-in to{' '}
                  {snapshot.recipientName}:
                </span>
                <button type="button" className="btn-secondary" onClick={() => void handleShareSyncLink()}>
                  <Share2 size={15} />
                  Send update link
                </button>
              </div>
            )}
          </section>
        )}

        {carerTab === 'advice' && (
          <section className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <h2 className="section-heading" style={{ margin: 0 }}>
                {careAdvice.headline}
              </h2>
              <p className="section-sub" style={{ marginTop: 4 }}>
                {careAdvice.summary}
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {careAdvice.suggestions.map((item) => {
                const alreadyLogged =
                  item.careAction !== undefined && draftCare.includes(item.careAction);
                return (
                  <div
                    key={item.title}
                    style={{
                      padding: '12px 14px',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--bg-paper)',
                      border: '1px solid var(--border-hairline)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{item.title}</div>
                    <div style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
                      {item.detail}
                    </div>
                    {item.careAction && !snapshot.paused && (
                      <div>
                        <button
                          type="button"
                          className={`chip ${alreadyLogged ? 'active fertile' : ''}`}
                          style={{ minHeight: 34, fontSize: '0.8rem' }}
                          onClick={() => void handleQuickLogCareFromAdvice(item.careAction!)}
                        >
                          {alreadyLogged ? `Logged: ${item.careAction}` : `+ Log ${item.careAction}`}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <p className="section-sub" style={{ fontSize: '0.8rem', margin: 0 }}>
              {careAdvice.gentleReminder}
            </p>
          </section>
        )}

        {carerTab === 'ai' && (
          <section className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <h2 className="section-heading" style={{ margin: 0 }}>
                Ask Care AI
              </h2>
              <p className="section-sub" style={{ marginTop: 3 }}>
                Tailored support ideas using non-private cycle &amp; symptom context only.
              </p>
            </div>

            <div className="quick-chip-scroll">
              {CARER_STARTER_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="chip"
                  onClick={() => {
                    setAiQuestion(p);
                    void handleAskCareAi(p);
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
                placeholder="Ask how to help right now..."
                value={aiQuestion}
                onChange={(e) => setAiQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleAskCareAi();
                }}
              />
              <button
                type="button"
                className="btn-primary"
                style={{ flex: '0 0 auto' }}
                disabled={aiBusy}
                onClick={() => void handleAskCareAi()}
              >
                <Send size={16} />
              </button>
            </div>

            {aiReply && (
              <div className="bridge-guide-box" style={{ color: 'var(--ink-primary)', whiteSpace: 'pre-line' }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-menstrual)', marginBottom: 4 }}>
                  {aiMode === 'gemini' ? 'Care AI (Gemini)' : 'Care Guide'}
                </div>
                {aiReply}
              </div>
            )}
          </section>
        )}

        <button
          type="button"
          className="btn-ghost"
          style={{ alignSelf: 'center', fontSize: '0.8rem' }}
          onClick={onExitCarerMode}
        >
          Switch to personal Kuhu journal
        </button>
      </main>

      {statusToast && (
        <div className="toast-pill" role="status" aria-live="polite">
          {statusToast}
        </div>
      )}
    </div>
  );
};

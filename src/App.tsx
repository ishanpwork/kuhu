import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, BotMessageSquare, Calendar as CalendarIcon, CloudDownload, Moon, Pencil, Plus, Sparkles, User, X } from 'lucide-react';
import { CalendarView } from './components/CalendarView';
import { CycleRangePicker } from './components/CycleRangePicker';
import { CycleRing } from './components/CycleRing';
import { DailyLogSheet } from './components/DailyLogSheet';
import { InsightsView } from './components/InsightsView';
import { KuhuAiModal } from './components/KuhuAiModal';
import { MascotCompanion } from './components/MascotCompanion';
import { OnboardingFlow } from './components/OnboardingFlow';
import { PinLockScreen } from './components/PinLockScreen';
import { ProfileView } from './components/ProfileView';
import { RunningInsightTip } from './components/RunningInsightTip';
import { PhaseIcon, SymptomIcon } from './components/SymbolIcons';
import { parseIncomingShortcutUrl } from './lib/appleHealthBridge';
import {
  buildInsightTickerItems,
  getBrandTitle,
  getDailyPepNote,
  getSaveToast,
} from './lib/copy';
import {
  formatShortDate,
  getScrollableCalendarStrip,
  parseDateKey,
  todayKey,
} from './lib/dates';
import { getDailyGeminiTip, isGeminiAvailable } from './lib/geminiAi';
import { buildDaySummary, computePrediction, isPeriodFlow } from './lib/predictions';
import {
  buildDemoLogs,
  clearAllData,
  createEmptyLog,
  DEFAULT_SETTINGS,
  deleteDailyLog,
  exportSafeBackupToDevice,
  isLogEmpty,
  loadAllLogs,
  loadSettings,
  mergeImportedBackup,
  needsWeeklyBackup,
  replaceAllData,
  requestPersistentStorage,
  saveDailyLog,
  saveSettings,
} from './lib/storage';
import { GOAL_LABELS, type AppBackup, type DailyLog, type UserSettings } from './types/cycle';

type TabKey = 'today' | 'calendar' | 'insights' | 'profile';

const QUICK_SYMPTOMS = ['Cramps', 'Bloating', 'Headache', 'Fatigue', 'Cravings', 'Tender breasts'];

export const App: React.FC = () => {
  const [tab, setTab] = useState<TabKey>('today');
  const [logs, setLogs] = useState<DailyLog[]>([]);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [isPersistent, setIsPersistent] = useState(false);
  const [selectedWeekDay, setSelectedWeekDay] = useState(todayKey());
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const [showAiModal, setShowAiModal] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showRangeEditor, setShowRangeEditor] = useState(false);
  const [rangePromptMin, setRangePromptMin] = useState<number>(26);
  const [rangePromptMax, setRangePromptMax] = useState<number>(30);
  const [namePromptDraft, setNamePromptDraft] = useState('');
  const [aiDailyTip, setAiDailyTip] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const weekStripRef = useRef<HTMLDivElement>(null);
  const todayDayBtnRef = useRef<HTMLButtonElement>(null);
  const hasCenteredStripRef = useRef(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme || 'rose_cream');
  }, [settings.theme]);

  const isLockedScreen = Boolean(settings.pinHash && settings.pinSalt && !unlocked);
  const isDarkChrome = isLockedScreen || showOnboarding;

  useEffect(() => {
    const computed = getComputedStyle(document.documentElement);
    const chromeColor = computed
      .getPropertyValue(isDarkChrome ? '--bg-celestial' : '--bg-paper')
      .trim();
    if (chromeColor) {
      document.body.style.backgroundColor = chromeColor;
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', chromeColor);
    }
  }, [isDarkChrome, settings.theme]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2800);
  };

  useEffect(() => {
    let active = true;
    (async () => {
      const [loadedLogs, loadedSettings, persisted] = await Promise.all([
        loadAllLogs(),
        loadSettings(),
        requestPersistentStorage(),
      ]);
      if (!active) return;

      let workingLogs = loadedLogs;
      const workingSettings = loadedSettings;

      // Check for iPhone Shortcuts / Watch bridge query params (?action=..., ?tab=..., ?healthImport=...)
      const intent = parseIncomingShortcutUrl(window.location.search);
      if (intent.importedLogs.length > 0) {
        const merged = new Map(workingLogs.map((l) => [l.date, l]));
        for (const incoming of intent.importedLogs) {
          const prev = merged.get(incoming.date);
          const combined: DailyLog = prev
            ? {
                ...prev,
                flow: incoming.flow !== 'none' ? incoming.flow : prev.flow,
                bbtCelsius: incoming.bbtCelsius ?? prev.bbtCelsius,
                ovulationTest:
                  incoming.ovulationTest !== 'none' ? incoming.ovulationTest : prev.ovulationTest,
                updatedAt: new Date().toISOString(),
              }
            : incoming;
          await saveDailyLog(combined);
          merged.set(incoming.date, combined);
        }
        workingLogs = Array.from(merged.values()).sort((a, b) => a.date.localeCompare(b.date));
        showToast(`Synced ${intent.importedLogs.length} day(s) from Apple Health Shortcut.`);
      }

      if (intent.tab) setTab(intent.tab);
      if (intent.action === 'checkin') {
        setEditingDate(todayKey());
      } else if (intent.action === 'log-period') {
        const tKey = todayKey();
        const existing = workingLogs.find((l) => l.date === tKey) ?? createEmptyLog(tKey);
        if (!isPeriodFlow(existing.flow)) {
          const updated = { ...existing, flow: 'medium' as const, updatedAt: new Date().toISOString() };
          await saveDailyLog(updated);
          workingLogs = [...workingLogs.filter((l) => l.date !== tKey), updated].sort((a, b) =>
            a.date.localeCompare(b.date)
          );
          showToast('Period logged via Shortcut.');
        }
      }

      if (window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      }

      setLogs(workingLogs);
      setSettings(workingSettings);
      setRangePromptMin(
        workingSettings.cycleLengthMin ?? Math.max(18, workingSettings.defaultCycleLength - 2)
      );
      setRangePromptMax(
        workingSettings.cycleLengthMax ?? Math.min(60, workingSettings.defaultCycleLength + 2)
      );
      setIsPersistent(persisted);
      setUnlocked(!workingSettings.pinHash);
      setShowOnboarding(!workingSettings.onboardingCompleted && workingLogs.length === 0);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const logMap = useMemo(() => new Map(logs.map((l) => [l.date, l])), [logs]);
  const prediction = useMemo(() => computePrediction(logs, settings), [logs, settings]);
  const today = todayKey();
  const scrollableDays = useMemo(() => getScrollableCalendarStrip(today, 45, 45), [today]);
  const todaySummary = buildDaySummary(today, logMap, prediction);
  const selectedDaySummary = buildDaySummary(selectedWeekDay, logMap, prediction);
  const insightTickerItems = useMemo(
    () =>
      buildInsightTickerItems(
        prediction,
        logs,
        todaySummary.log,
        settings.copyTone,
        aiDailyTip
      ),
    [prediction, logs, todaySummary.log, settings.copyTone, aiDailyTip]
  );

  const scrollTodayIntoView = (smooth: boolean) => {
    const btn = todayDayBtnRef.current;
    if (!btn || typeof btn.scrollIntoView !== 'function') return;
    btn.scrollIntoView({
      behavior: smooth ? 'smooth' : 'auto',
      inline: 'center',
      block: 'nearest',
    });
  };

  useEffect(() => {
    if (loading || showOnboarding || isLockedScreen || tab !== 'today') return;
    const smooth = hasCenteredStripRef.current;
    const raf = window.requestAnimationFrame(() => {
      scrollTodayIntoView(smooth);
      hasCenteredStripRef.current = true;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [loading, showOnboarding, isLockedScreen, tab]);

  useEffect(() => {
    if (loading || showOnboarding || !isGeminiAvailable(settings.geminiApiKey)) return;
    let active = true;
    getDailyGeminiTip(settings.geminiApiKey, prediction, logs, settings, today).then((tip) => {
      if (active && tip) setAiDailyTip(tip);
    });
    return () => {
      active = false;
    };
  }, [
    loading,
    showOnboarding,
    settings,
    prediction.currentPhase,
    prediction.currentCycleDay,
    logs,
    today,
  ]);

  const handleSaveLog = async (nextLog: DailyLog, silentToast = false) => {
    if (isLogEmpty(nextLog)) {
      await deleteDailyLog(nextLog.date);
      setLogs((prev) => prev.filter((l) => l.date !== nextLog.date));
      if (!silentToast) showToast('Day cleared.');
      return;
    }
    await saveDailyLog(nextLog);
    setLogs((prev) => {
      const filtered = prev.filter((l) => l.date !== nextLog.date);
      return [...filtered, nextLog].sort((a, b) => a.date.localeCompare(b.date));
    });
    if (!silentToast) showToast(getSaveToast(nextLog, settings.displayName));
  };

  const handleTogglePeriodForDate = async (dateKey: string) => {
    const existing = logMap.get(dateKey) ?? createEmptyLog(dateKey);
    const nextFlow = isPeriodFlow(existing.flow) ? 'none' : 'medium';
    await handleSaveLog({ ...existing, flow: nextFlow, updatedAt: new Date().toISOString() });
  };

  const handleToggleQuickSymptom = async (symptom: string) => {
    const existing = logMap.get(selectedWeekDay) ?? createEmptyLog(selectedWeekDay);
    const has = existing.symptoms.includes(symptom);
    const nextSymptoms = has
      ? existing.symptoms.filter((s) => s !== symptom)
      : [...existing.symptoms, symptom];
    await handleSaveLog({
      ...existing,
      symptoms: nextSymptoms,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleUpdateSettings = async (next: UserSettings) => {
    setSettings(next);
    await saveSettings(next);
  };

  const handleImportBackup = async (backup: AppBackup) => {
    const merged = mergeImportedBackup(logs, settings, backup);
    await replaceAllData(merged);
    setLogs(merged.logs);
    setSettings(merged.settings);
  };

  const handleLoadDemo = async () => {
    const demoLogs = buildDemoLogs();
    await replaceAllData({
      version: 1,
      exportedAt: new Date().toISOString(),
      settings,
      logs: demoLogs,
    });
    setLogs(demoLogs);
    showToast('Sample cycles loaded.');
  };

  const handleClearAll = async () => {
    await clearAllData();
    setLogs([]);
    setSettings(DEFAULT_SETTINGS);
    setShowOnboarding(true);
    showToast('Fresh slate ready.');
  };

  const handleCompleteOnboarding = async (nextSettings: UserSettings, initialLogs: DailyLog[]) => {
    await saveSettings(nextSettings);
    for (const log of initialLogs) {
      await saveDailyLog(log);
    }
    if (initialLogs.length > 0) {
      setLogs((prev) => {
        const merged = new Map(prev.map((l) => [l.date, l]));
        for (const l of initialLogs) merged.set(l.date, l);
        return Array.from(merged.values()).sort((a, b) => a.date.localeCompare(b.date));
      });
    }
    setSettings(nextSettings);
    setUnlocked(true);
    setShowOnboarding(false);
    setTab('today');
    showToast(
      nextSettings.displayName && nextSettings.displayName !== 'Friend'
        ? `Welcome home, ${nextSettings.displayName}.`
        : 'Welcome home.'
    );
  };

  if (loading) {
    return (
      <div className="app-frame" style={{ justifyContent: 'center', alignItems: 'center' }}>
        <MascotCompanion phase={null} mood="calm" size={76} />
        <p className="section-sub" style={{ marginTop: 10 }}>
          Opening {getBrandTitle(settings.displayName, settings.brandMode)}...
        </p>
      </div>
    );
  }

  if (settings.pinHash && settings.pinSalt && !unlocked) {
    return (
      <PinLockScreen
        displayName={settings.displayName}
        pinHash={settings.pinHash}
        pinSalt={settings.pinSalt}
        onUnlock={() => setUnlocked(true)}
      />
    );
  }

  if (showOnboarding) {
    return (
      <OnboardingFlow
        initialSettings={settings}
        onComplete={handleCompleteOnboarding}
        onImportBackup={async (backup) => {
          await handleImportBackup(backup);
          setShowOnboarding(false);
          setUnlocked(true);
        }}
      />
    );
  }

  const handleQuickBackup = async () => {
    try {
      await exportSafeBackupToDevice(settings, logs);
      await handleUpdateSettings({
        ...settings,
        lastBackupAt: new Date().toISOString(),
        backupSnoozedUntil: undefined,
      });
      showToast('Backup saved—keep it in iCloud Files.');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      showToast('Could not save backup.');
    }
  };

  const handleSnoozeBackup = async () => {
    const threeDaysLater = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    await handleUpdateSettings({ ...settings, backupSnoozedUntil: threeDaysLater });
  };

  const openRangeEditor = () => {
    setRangePromptMin(settings.cycleLengthMin ?? Math.max(18, settings.defaultCycleLength - 2));
    setRangePromptMax(settings.cycleLengthMax ?? Math.min(60, settings.defaultCycleLength + 2));
    setShowRangeEditor(true);
  };

  const rangeChipLabel =
    settings.cycleLengthMin &&
    settings.cycleLengthMax &&
    settings.cycleLengthMax > settings.cycleLengthMin
      ? `${settings.cycleLengthMin}–${settings.cycleLengthMax}d`
      : `${settings.defaultCycleLength}d`;

  const showWeeklyBackupNudge = needsWeeklyBackup(
    logs.length,
    settings.lastBackupAt,
    settings.backupSnoozedUntil
  );
  const dailyNote = getDailyPepNote(
    prediction,
    todaySummary.log,
    settings.displayName,
    settings.customNote,
    settings.copyTone
  );
  const selectedMonthLabel = parseDateKey(selectedWeekDay).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });
  const formattedToday = parseDateKey(today).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div className="app-frame">
      <header className="top-header">
        <div className="brand-wrap">
          <div className="brand-date-line">{formattedToday}</div>
          <h1 className="brand-title">{getBrandTitle(settings.displayName, settings.brandMode)}</h1>
        </div>
        <div className="header-right-group">
          <button type="button" className="goal-pill" onClick={() => setTab('profile')}>
            <PhaseIcon phase={prediction.currentPhase} size={14} />
            <span className="goal-pill-label">{GOAL_LABELS[settings.goal]}</span>
          </button>
          <button
            type="button"
            className="ai-header-btn"
            aria-label="Open Kuhu AI chat"
            title="Kuhu AI chat"
            onClick={() => setShowAiModal(true)}
          >
            <BotMessageSquare size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="mascot-header-btn"
            aria-label="Open companion and profile settings"
            onClick={() => setTab('profile')}
          >
            <MascotCompanion phase={prediction.currentPhase} size={38} />
          </button>
        </div>
      </header>

      <main className="main-content">
        {tab === 'today' && (
          <>
            {/* Running Personalized Cycle Insight & Gemini Tip Strip */}
            <RunningInsightTip
              items={insightTickerItems}
              onOpenAi={() => setShowAiModal(true)}
            />

            {/* Editorial Liquid Silk Horizon Hero */}
            <CycleRing
              prediction={prediction}
              goal={settings.goal}
              displayName={settings.displayName}
              cycleMin={settings.cycleLengthMin ?? settings.defaultCycleLength}
              cycleMax={settings.cycleLengthMax ?? settings.defaultCycleLength}
              isTodayLoggedPeriod={todaySummary.isLoggedPeriod}
              onTogglePeriodToday={() => handleTogglePeriodForDate(today)}
              onOpenLogToday={() => setEditingDate(today)}
              onEditRange={openRangeEditor}
            />

            {/* Hairline Underlined Scrollable 90-Day Calendar Ribbon */}
            <section className="editorial-week-band" aria-label="Scrollable home calendar">
              <div className="week-strip-header">
                <span className="week-strip-month">
                  {selectedMonthLabel}
                  {selectedWeekDay !== today ? ` · ${formatShortDate(selectedWeekDay)}` : ''}
                </span>
                <button
                  type="button"
                  className={`week-today-btn ${selectedWeekDay !== today ? 'highlight' : ''}`}
                  onClick={() => {
                    setSelectedWeekDay(today);
                    scrollTodayIntoView(true);
                  }}
                >
                  Today
                </button>
              </div>
              <div
                ref={weekStripRef}
                className="week-strip"
                role="region"
                aria-label="Scrollable daily strip"
              >
                {scrollableDays.map((dKey) => {
                  const dt = parseDateKey(dKey);
                  const weekdayShort = dt.toLocaleDateString(undefined, { weekday: 'narrow' });
                  const dayNum = dt.getDate();
                  const monthTag =
                    dayNum === 1
                      ? dt.toLocaleDateString(undefined, { month: 'short' })
                      : null;
                  const s = buildDaySummary(dKey, logMap, prediction);

                  const cls = ['week-day-btn'];
                  if (dKey === selectedWeekDay) cls.push('selected');
                  if (dKey === today) cls.push('is-today');
                  if (s.isLoggedPeriod) cls.push('period');
                  else if (s.isOvulation) cls.push('ovulation');
                  else if (s.isPredictedPeriod) cls.push('predicted');
                  else if (s.isFertile) cls.push('fertile');

                  return (
                    <button
                      key={dKey}
                      ref={dKey === today ? todayDayBtnRef : undefined}
                      type="button"
                      className={cls.join(' ')}
                      onClick={() => setSelectedWeekDay(dKey)}
                      aria-label={formatShortDate(dKey)}
                    >
                      <span className="wk-label">{monthTag ?? weekdayShort}</span>
                      <span className="wk-num">{dayNum}</span>
                      <span className="dot-row">{s.hasLog && <span className="mini-dot" />}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Mascot Whisper Card */}
            <section className="mascot-whisper-card" aria-label="Gauraiya daily whisper">
              <div className="mascot-stage">
                <MascotCompanion phase={prediction.currentPhase} size={58} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <h2 className="section-heading" style={{ fontSize: '1.05rem', marginBottom: 3 }}>
                    {dailyNote.title}
                  </h2>
                  <button
                    type="button"
                    className="chip"
                    style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                    onClick={() => setShowAiModal(true)}
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    Ask AI
                  </button>
                </div>
                <p className="section-sub">{dailyNote.body}</p>
              </div>
            </section>

            {/* Editorial Quick Symptom Check-in (Clean symbolic strip) */}
            <section className="editorial-checkin-block" aria-label="Quick symptom check-in">
              <div className="editorial-checkin-head">
                <div>
                  <h2 className="section-heading" style={{ fontSize: '1.04rem', margin: 0 }}>
                    {selectedWeekDay === today ? 'Quick log' : formatShortDate(selectedWeekDay)}
                    {selectedDaySummary.cycleDay ? ` · D${selectedDaySummary.cycleDay}` : ''}
                  </h2>
                </div>
                <button
                  type="button"
                  className="editorial-text-link"
                  onClick={() => setEditingDate(selectedWeekDay)}
                >
                  <Pencil size={13} aria-hidden="true" />
                  Edit log
                </button>
              </div>
              <div className="quick-chip-scroll">
                {QUICK_SYMPTOMS.map((symptom) => {
                  const active = selectedDaySummary.log?.symptoms.includes(symptom) ?? false;
                  return (
                    <button
                      key={symptom}
                      type="button"
                      className={`chip ${active ? 'active' : ''}`}
                      onClick={() => handleToggleQuickSymptom(symptom)}
                    >
                      <SymptomIcon symptom={symptom} size={14} />
                      {symptom}
                    </button>
                  );
                })}
              </div>
            </section>

            {showWeeklyBackupNudge && (
              <section className="mascot-whisper-card" aria-label="Weekly backup reminder" style={{ padding: '12px 14px', gap: 10 }}>
                <CloudDownload size={18} style={{ color: 'var(--accent-menstrual)', flexShrink: 0 }} aria-hidden="true" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: '0.86rem', color: 'var(--ink-primary)' }}>
                    Weekly backup · Save to iCloud
                  </div>
                </div>
                <button
                  type="button"
                  className="chip"
                  style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.78rem' }}
                  onClick={() => void handleSnoozeBackup()}
                >
                  Later
                </button>
                <button
                  type="button"
                  className="chip active menstrual"
                  style={{ minHeight: 32, padding: '4px 11px', fontSize: '0.78rem' }}
                  onClick={() => void handleQuickBackup()}
                >
                  Save
                </button>
              </section>
            )}

            {logs.length === 0 && (
              <section className="surface-card">
                <h2 className="section-heading">Bring over old Flo or Apple Health data</h2>
                <p className="section-sub" style={{ marginBottom: 12 }}>
                  Import Flo JSON/CSV or Apple Health <code>export.xml</code> in Profile, or try sample cycles.
                </p>
                <div className="hero-actions">
                  <button type="button" className="btn-secondary" onClick={() => setTab('profile')}>
                    Import data
                  </button>
                  <button type="button" className="btn-ghost" onClick={handleLoadDemo}>
                    Try sample data
                  </button>
                </div>
              </section>
            )}
          </>
        )}

        {tab === 'calendar' && (
          <CalendarView
            logMap={logMap}
            prediction={prediction}
            onSelectDate={(d) => setEditingDate(d)}
            onTogglePeriodDate={handleTogglePeriodForDate}
          />
        )}

        {tab === 'insights' && (
          <InsightsView
            logs={logs}
            prediction={prediction}
            discreetCalendar={settings.discreetCalendar}
            rangeLabel={settings.goal !== 'track_pregnancy' ? rangeChipLabel : undefined}
            onEditRange={settings.goal !== 'track_pregnancy' ? openRangeEditor : undefined}
          />
        )}

        {tab === 'profile' && (
          <ProfileView
            settings={settings}
            logs={logs}
            prediction={prediction}
            todayLog={todaySummary.log}
            isPersistent={isPersistent}
            onUpdateSettings={handleUpdateSettings}
            onImportBackup={handleImportBackup}
            onLoadDemoData={handleLoadDemo}
            onClearAll={handleClearAll}
            onReplayOnboarding={() => setShowOnboarding(true)}
          />
        )}
      </main>

      {toast && (
        <div className="toast-pill" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      {/* Floating Frosted Mulberry Pill Dock */}
      <nav className="bottom-nav" aria-label="Main navigation">
        <button
          type="button"
          className={`nav-btn ${tab === 'today' ? 'active' : ''}`}
          onClick={() => setTab('today')}
        >
          <Moon size={18} />
          <span>Today</span>
        </button>
        <button
          type="button"
          className={`nav-btn ${tab === 'calendar' ? 'active' : ''}`}
          onClick={() => setTab('calendar')}
        >
          <CalendarIcon size={18} />
          <span>Calendar</span>
        </button>
        <button
          type="button"
          className="nav-fab-btn"
          aria-label="Log today's symptoms"
          onClick={() => setEditingDate(selectedWeekDay)}
        >
          <Plus size={22} />
        </button>
        <button
          type="button"
          className={`nav-btn ${tab === 'insights' ? 'active' : ''}`}
          onClick={() => setTab('insights')}
        >
          <BarChart3 size={18} />
          <span>Insights</span>
        </button>
        <button
          type="button"
          className={`nav-btn ${tab === 'profile' ? 'active' : ''}`}
          onClick={() => setTab('profile')}
        >
          <User size={18} />
          <span>Profile</span>
        </button>
      </nav>

      {editingDate && (
        <DailyLogSheet
          dateKey={editingDate}
          initialLog={logMap.get(editingDate)}
          onSave={handleSaveLog}
          onClose={() => setEditingDate(null)}
        />
      )}

      {showAiModal && (
        <KuhuAiModal
          dateKey={selectedWeekDay}
          initialLog={logMap.get(selectedWeekDay)}
          logs={logs}
          prediction={prediction}
          settings={settings}
          onSaveLog={handleSaveLog}
          onOpenProfile={() => setTab('profile')}
          onClose={() => setShowAiModal(false)}
        />
      )}

      {/* Edit or initialize cycle length range anytime (or prompt older users) */}
      {(showRangeEditor ||
        (settings.onboardingCompleted &&
          !settings.cycleLengthRangeConfigured &&
          !showOnboarding &&
          settings.goal !== 'track_pregnancy')) && (
          <div
            className="sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Edit your cycle length range"
          >
            <div className="sheet-panel">
              <div className="sheet-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <MascotCompanion phase={prediction.currentPhase} size={40} mood="calm" />
                  <div>
                    <h2 className="section-heading" style={{ margin: 0 }}>
                      {showRangeEditor ? 'Edit cycle range' : 'Set your cycle range'}
                    </h2>
                    <p className="section-sub">Pick your shortest &amp; longest cycle days</p>
                  </div>
                </div>
                {showRangeEditor && (
                  <button
                    type="button"
                    className="cal-nav-btn"
                    aria-label="Close cycle range editor"
                    onClick={() => setShowRangeEditor(false)}
                  >
                    <X size={18} />
                  </button>
                )}
              </div>
              <div className="sheet-body">
                <CycleRangePicker
                  minVal={rangePromptMin}
                  maxVal={rangePromptMax}
                  variant="light"
                  onChange={(nextMin, nextMax) => {
                    setRangePromptMin(nextMin);
                    setRangePromptMax(nextMax);
                  }}
                />
                <div className="hero-actions" style={{ marginTop: 4 }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      if (showRangeEditor) {
                        setShowRangeEditor(false);
                      } else {
                        void handleUpdateSettings({
                          ...settings,
                          cycleLengthMin: settings.defaultCycleLength,
                          cycleLengthMax: settings.defaultCycleLength,
                          cycleLengthRangeConfigured: true,
                        });
                      }
                    }}
                  >
                    {showRangeEditor ? 'Cancel' : `Keep ${settings.defaultCycleLength}d exact`}
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => {
                      void handleUpdateSettings({
                        ...settings,
                        cycleLengthMin: rangePromptMin,
                        cycleLengthMax: rangePromptMax,
                        defaultCycleLength: Math.round((rangePromptMin + rangePromptMax) / 2),
                        cycleLengthRangeConfigured: true,
                      });
                      setShowRangeEditor(false);
                      showToast(
                        rangePromptMin === rangePromptMax
                          ? `Saved ${rangePromptMin}d cycle length.`
                          : `Saved ${rangePromptMin}–${rangePromptMax}d cycle range.`
                      );
                    }}
                  >
                    Save range
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

      {/* Prompt user to type their name when blank/default Friend after setup or migration */}
      {settings.onboardingCompleted &&
        !showOnboarding &&
        !showRangeEditor &&
        (settings.cycleLengthRangeConfigured || settings.goal === 'track_pregnancy') &&
        !settings.namePromptCompleted &&
        (!settings.displayName.trim() || settings.displayName.trim().toLowerCase() === 'friend') && (
          <div
            className="sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="What should Kuhu call you?"
          >
            <div className="sheet-panel">
              <div className="sheet-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <MascotCompanion phase={prediction.currentPhase} size={40} mood="happy" />
                  <div>
                    <h2 className="section-heading" style={{ margin: 0 }}>
                      What should Kuhu call you?
                    </h2>
                    <p className="section-sub">Stays 100% private on your phone only</p>
                  </div>
                </div>
              </div>
              <div className="sheet-body">
                <label className="field-label" htmlFor="prompt-display-name">
                  Your first name or nickname
                </label>
                <input
                  id="prompt-display-name"
                  type="text"
                  autoComplete="given-name"
                  placeholder="Type your name..."
                  className="text-input"
                  value={namePromptDraft}
                  onChange={(e) => setNamePromptDraft(e.target.value)}
                />
                <div className="hero-actions" style={{ marginTop: 4 }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      void handleUpdateSettings({
                        ...settings,
                        namePromptCompleted: true,
                      });
                    }}
                  >
                    Skip for now
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => {
                      const typed = namePromptDraft.trim();
                      void handleUpdateSettings({
                        ...settings,
                        displayName: typed || settings.displayName,
                        namePromptCompleted: true,
                      });
                      if (typed) showToast(`Nice to see you, ${typed}.`);
                    }}
                  >
                    Save name
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
    </div>
  );
};

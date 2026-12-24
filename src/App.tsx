import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, BarChart3, BotMessageSquare, Calendar as CalendarIcon, Check, ChevronDown, ChevronUp, CloudDownload, Eye, EyeOff, Moon, Pencil, Plus, RotateCcw, SlidersHorizontal, Sparkles, User, X } from 'lucide-react';
import { CalendarView } from './components/CalendarView';
import { CareCircleCheckInSheet } from './components/CareCircleCheckInSheet';
import { CarerHelperView } from './components/CarerHelperView';
import { CycleRangePicker } from './components/CycleRangePicker';
import { CycleRing } from './components/CycleRing';
import { DailyLogSheet } from './components/DailyLogSheet';
import { InsightsView } from './components/InsightsView';
import { KuhuAiModal } from './components/KuhuAiModal';
import { MascotCompanion } from './components/MascotCompanion';
import { OnboardingFlow } from './components/OnboardingFlow';
import { PinLockScreen } from './components/PinLockScreen';
import { ProfileView } from './components/ProfileView';
import { PhaseIcon, SymptomIcon } from './components/SymbolIcons';
import { parseIncomingShortcutUrl } from './lib/appleHealthBridge';
import {
  getBrandTitle,
  getDailyPepNote,
  getSaveToast,
} from './lib/copy';
import {
  addDays,
  diffDays,
  formatShortDate,
  getScrollableCalendarStrip,
  parseDateKey,
  todayKey,
} from './lib/dates';
import {
  ackCareEventsOnRelay,
  buildCareSnapshot,
  CARE_BROADCAST_CHANNEL,
  clearCarerSession,
  drainLocalCareEvents,
  evaluateCareCircleCheckIn,
  loadCarerSession,
  mergeCareEventIntoLog,
  parseCareSyncBackUrl,
  parseCareUrl,
  pullCareEventsFromRelay,
  pushCareSnapshotToRelay,
  revokeCareCircleOnRelay,
  saveCarerSession,
  type CarerSession,
  type CareSyncEvent,
} from './lib/careCircle';
import { getGeminiProxyUrl } from './lib/geminiAi';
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
import { GOAL_LABELS, type AppBackup, type DailyLog, type TodaySectionId, type UserGoal, type UserSettings } from './types/cycle';

type TabKey = 'today' | 'calendar' | 'insights' | 'profile';

const HEADER_GOAL_LABELS: Record<UserGoal, string> = {
  track_cycle: 'Cycle',
  get_pregnant: 'Conceive',
  track_pregnancy: 'Pregnancy',
  perimenopause: 'Perimenopause',
};
const QUICK_SYMPTOMS = ['Cramps', 'Bloating', 'Headache', 'Fatigue', 'Cravings', 'Tender breasts'];
const DEFAULT_TODAY_ORDER: TodaySectionId[] = ['hero', 'strip', 'checkin', 'whisper'];
const TODAY_SECTION_LABELS: Record<TodaySectionId, string> = {
  ticker: 'Insight ticker (removed)',
  hero: 'Cycle overview',
  strip: '90-day strip',
  whisper: 'Daily whisper',
  checkin: 'Symptoms',
};

export const App: React.FC = () => {
  const [tab, setTab] = useState<TabKey>('today');
  const [logs, setLogs] = useState<DailyLog[]>([]);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [isPersistent, setIsPersistent] = useState(false);
  const [today, setToday] = useState(todayKey);
  const [selectedWeekDay, setSelectedWeekDay] = useState(todayKey);
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const [showAiModal, setShowAiModal] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showRangeEditor, setShowRangeEditor] = useState(false);
  const [showGoalSwitcher, setShowGoalSwitcher] = useState(false);
  const [showLayoutDrawer, setShowLayoutDrawer] = useState(false);
  const [rangePromptMin, setRangePromptMin] = useState<number>(26);
  const [rangePromptMax, setRangePromptMax] = useState<number>(30);
  const [namePromptDraft, setNamePromptDraft] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [carerSession, setCarerSession] = useState<CarerSession | null>(null);
  const [careCheckInDismissed, setCareCheckInDismissed] = useState(false);
  const weekStripRef = useRef<HTMLDivElement>(null);
  const todayDayBtnRef = useRef<HTMLButtonElement>(null);
  const hasCenteredStripRef = useRef(false);
  const logsRef = useRef<DailyLog[]>([]);

  useEffect(() => {
    logsRef.current = logs;
  }, [logs]);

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
      const incomingCare =
        typeof window !== 'undefined' ? await parseCareUrl(window.location.href) : null;
      if (incomingCare) {
        if (!active) return;
        const existingSession = loadCarerSession();
        const session: CarerSession = {
          circleId: incomingCare.circleId,
          circleKey: incomingCare.circleKey,
          snapshot: incomingCare.snapshot,
          pendingEvents:
            existingSession?.circleId === incomingCare.circleId
              ? existingSession.pendingEvents
              : [],
          savedAt: new Date().toISOString(),
        };
        saveCarerSession(session);
        setCarerSession(session);
        setUnlocked(true);
        setLoading(false);
        return;
      }

      const [loadedLogs, loadedSettings, persisted] = await Promise.all([
        loadAllLogs(),
        loadSettings(),
        requestPersistentStorage(),
      ]);
      if (!active) return;

      const pinnedCarerSession =
        !loadedSettings.onboardingCompleted && loadedLogs.length === 0 ? loadCarerSession() : null;
      if (pinnedCarerSession) {
        setCarerSession(pinnedCarerSession);
        setUnlocked(true);
        setLoading(false);
        return;
      }

      let workingLogs = loadedLogs;
      const workingSettings = loadedSettings;

      // Check for Care Circle static sync-back link (?careSync=1#e=...)
      if (typeof window !== 'undefined' && workingSettings.careCircle?.circleKey) {
        const syncEvent = await parseCareSyncBackUrl(
          window.location.href,
          workingSettings.careCircle.circleKey
        );
        if (syncEvent) {
          const prev = workingLogs.find((l) => l.date === syncEvent.date);
          const mergedLog = mergeCareEventIntoLog(prev, syncEvent);
          await saveDailyLog(mergedLog);
          workingLogs = [...workingLogs.filter((l) => l.date !== mergedLog.date), mergedLog].sort(
            (a, b) => a.date.localeCompare(b.date)
          );
          showToast(`Auto-saved update from ${syncEvent.carerName}.`);
        }
      }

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

      if (window.location.search || window.location.hash) {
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
  // A PWA can remain open overnight. Update local calendar date without resetting the cycle.
  useEffect(() => {
    const refresh = () => setToday(todayKey());
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  const previousToday = useRef(today);
  useEffect(() => {
    const oldToday = previousToday.current;
    if (oldToday !== today) {
      setSelectedWeekDay((day) => day === oldToday ? today : day);
      previousToday.current = today;
    }
  }, [today]);
  const prediction = useMemo(() => computePrediction(logs, settings, today), [logs, settings, today]);
  const scrollableDays = useMemo(() => getScrollableCalendarStrip(today, 45, 45), [today]);
  const todaySummary = buildDaySummary(today, logMap, prediction, today);
  const selectedDaySummary = buildDaySummary(selectedWeekDay, logMap, prediction, today);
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

  // Auto-save incoming Carer Helper updates cleanly without morning approval chores
  useEffect(() => {
    const circle = settings.careCircle;
    if (loading || showOnboarding || carerSession || !circle || circle.status !== 'active') {
      return;
    }

    let active = true;
    const relayUrl = getGeminiProxyUrl();

    const applyIncomingEvents = async (events: CareSyncEvent[]) => {
      if (!active || events.length === 0) return;
      const workingMap = new Map(logsRef.current.map((l) => [l.date, l]));
      for (const ev of events) {
        const merged = mergeCareEventIntoLog(workingMap.get(ev.date), ev);
        await saveDailyLog(merged);
        workingMap.set(ev.date, merged);
      }
      if (!active) return;
      const nextLogs = Array.from(workingMap.values()).sort((a, b) => a.date.localeCompare(b.date));
      logsRef.current = nextLogs;
      setLogs(nextLogs);
      const latest = events[events.length - 1];
      showToast(`Auto-saved update from ${latest.carerName}.`);
    };

    const pollCareSync = async () => {
      const localEvents = drainLocalCareEvents(circle.circleId);
      const remoteEvents = relayUrl
        ? await pullCareEventsFromRelay(relayUrl, circle.circleId, circle.circleKey)
        : [];
      const combined = [...localEvents, ...remoteEvents];
      if (combined.length > 0) {
        await applyIncomingEvents(combined);
        if (relayUrl && remoteEvents.length > 0) {
          void ackCareEventsOnRelay(
            relayUrl,
            circle.circleId,
            remoteEvents.map((e) => e.id)
          );
        }
      }
    };

    void pollCareSync();
    const timer = window.setInterval(() => void pollCareSync(), 25000);
    const onFocusOrOnline = () => void pollCareSync();
    window.addEventListener('focus', onFocusOrOnline);
    window.addEventListener('online', onFocusOrOnline);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(CARE_BROADCAST_CHANNEL);
        channel.onmessage = (msg) => {
          const data = msg.data as { type?: string; event?: CareSyncEvent } | undefined;
          if (data?.type === 'care_event' && data.event?.circleId === circle.circleId) {
            drainLocalCareEvents(circle.circleId);
            void applyIncomingEvents([data.event]);
          }
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocusOrOnline);
      window.removeEventListener('online', onFocusOrOnline);
      channel?.close();
    };
  }, [loading, showOnboarding, carerSession, settings.careCircle?.circleId, settings.careCircle?.status, settings.careCircle?.circleKey]);

  // Keep encrypted non-private Care Snapshot fresh on relay whenever cycle logs or settings update
  useEffect(() => {
    const circle = settings.careCircle;
    const relayUrl = getGeminiProxyUrl();
    if (loading || showOnboarding || carerSession || !circle || !relayUrl) return;
    const timer = window.setTimeout(() => {
      const snapshot = buildCareSnapshot(prediction, logs, settings);
      void pushCareSnapshotToRelay(relayUrl, circle, snapshot);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [loading, showOnboarding, carerSession, prediction, logs, settings]);

  const careCheckInEval = useMemo(
    () => evaluateCareCircleCheckIn(logs, settings, Date.now(), today),
    [logs, settings, today]
  );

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

  const fillRunningPeriodDays = async (startKey: string, endKey: string) => {
    let cursor = startKey;
    while (cursor <= endKey) {
      const existing = logMap.get(cursor) ?? createEmptyLog(cursor);
      if (!isPeriodFlow(existing.flow)) {
        await handleSaveLog(
          { ...existing, flow: 'medium', updatedAt: new Date().toISOString() },
          true
        );
      }
      cursor = addDays(cursor, 1);
    }
  };

  const openSymptoms = (dateKey: string) => {
    if (dateKey > today) {
      showToast('Future dates are estimates. Log symptoms on the day they occur.');
      return;
    }
    setEditingDate(dateKey);
  };

  const handleTogglePeriodForDate = async (dateKey: string) => {
    if (dateKey > today) {
      showToast('Log your period when it begins, not on a predicted date.');
      return;
    }
    const existing = logMap.get(dateKey) ?? createEmptyLog(dateKey);
    const summary = buildDaySummary(dateKey, logMap, prediction, today);
    const wasExplicitPeriod = isPeriodFlow(existing.flow);
    const wasPeriod = summary.isLoggedPeriod;
    const nextFlow = wasPeriod ? 'none' : 'medium';

    // An explicit end separates subsequent actual bleeding into a new logged span.
    // Unmarking inside the current period trims its assumed remaining days.
    const endedMap = { ...(settings.periodEndedDates ?? {}) };
    let endedChanged = false;
    const activeStart = prediction.currentCycleStart;
    if (activeStart && prediction.predictedCurrentPeriod) {
      if (
        wasPeriod &&
        dateKey > activeStart &&
        dateKey <= prediction.predictedCurrentPeriod.end
      ) {
        await fillRunningPeriodDays(activeStart, addDays(dateKey, -1));
        endedMap[activeStart] = addDays(dateKey, -1);
        endedChanged = true;
      } else if (wasPeriod && dateKey === activeStart && endedMap[activeStart]) {
        delete endedMap[activeStart];
        endedChanged = true;
      }
    }

    if (endedChanged) {
      await handleUpdateSettings({
        ...settings,
        periodEndedDates: Object.keys(endedMap).length > 0 ? endedMap : undefined,
      });
    }

    const isStartingNewPeriod =
      !wasPeriod &&
      (!prediction.predictedCurrentPeriod ||
        dateKey < prediction.predictedCurrentPeriod.start ||
        dateKey > prediction.predictedCurrentPeriod.end);

    if (wasExplicitPeriod || !wasPeriod) {
      await handleSaveLog(
        { ...existing, flow: nextFlow, updatedAt: new Date().toISOString() },
        isStartingNewPeriod || (wasPeriod && dateKey > (activeStart ?? ''))
      );
    }

    if (isStartingNewPeriod) {
      const ahead = Math.max(0, prediction.averagePeriodLength - 1);
      showToast(
        ahead > 0
          ? `Day 1 logged · ${ahead} expected day${ahead === 1 ? '' : 's'} marked ahead.`
          : 'Period Day 1 logged.'
      );
    } else if (wasPeriod && activeStart && dateKey > activeStart) {
      showToast(`Period ended · ${diffDays(activeStart, dateKey)}d recorded.`);
    }
  };

  const handleHeroPeriodAction = async (dateKey: string) => {
    if (dateKey > today) {
      showToast('Log your period when it begins.');
      return;
    }
    const summary = buildDaySummary(dateKey, logMap, prediction, today);
    const activeStart = prediction.currentCycleStart;
    const dayOffset =
      activeStart && dateKey >= activeStart ? diffDays(activeStart, dateKey) + 1 : null;
    const isEndedHere = Boolean(activeStart && settings.periodEndedDates?.[activeStart] === dateKey);

    if (
      summary.isLoggedPeriod &&
      activeStart &&
      dayOffset !== null &&
      dayOffset >= 2 &&
      !isEndedHere
    ) {
      const manuallyLoggedOnDate = isPeriodFlow(logMap.get(dateKey)?.flow ?? 'none');
      const endKey = manuallyLoggedOnDate ? dateKey : addDays(dateKey, -1);
      await fillRunningPeriodDays(activeStart, endKey);
      const nextEnded = { ...(settings.periodEndedDates ?? {}), [activeStart]: endKey };
      await handleUpdateSettings({ ...settings, periodEndedDates: nextEnded });
      const totalDays = diffDays(activeStart, endKey) + 1;
      showToast(`Period ended · ${totalDays}d recorded.`);
      return;
    }

    await handleTogglePeriodForDate(dateKey);
  };

  const handleToggleQuickSymptom = async (symptom: string) => {
    if (selectedWeekDay > today) return;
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
    // The UI reflects a settings change only once it has been committed.
    // A quick app reload must not silently revert a selected preference.
    await saveSettings(next);
    setSettings(next);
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
    if (settings.careCircle?.circleId) {
      const relayUrl = getGeminiProxyUrl();
      if (relayUrl) void revokeCareCircleOnRelay(relayUrl, settings.careCircle.circleId);
    }
    clearCarerSession();
    await clearAllData();
    setLogs([]);
    setSettings(DEFAULT_SETTINGS);
    setShowOnboarding(true);
    showToast('Fresh slate ready.');
  };

  const enterCarerPreviewFromUrl = async (url: string) => {
    const parsed = await parseCareUrl(url);
    if (!parsed) return;
    const session: CarerSession = {
      circleId: parsed.circleId,
      circleKey: parsed.circleKey,
      snapshot: parsed.snapshot,
      pendingEvents: [],
      savedAt: new Date().toISOString(),
    };
    saveCarerSession(session);
    setCarerSession(session);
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

  if (carerSession) {
    return (
      <CarerHelperView
        initialSession={carerSession}
        onExitCarerMode={() => {
          clearCarerSession();
          setCarerSession(null);
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', window.location.pathname);
          }
        }}
      />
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

  const savedOrder = settings.todayLayout?.order ?? DEFAULT_TODAY_ORDER;
  const todayOrder: TodaySectionId[] = [
    ...savedOrder.filter((id) => DEFAULT_TODAY_ORDER.includes(id)),
    ...DEFAULT_TODAY_ORDER.filter((id) => !savedOrder.includes(id)),
  ];
  const todayHidden: TodaySectionId[] = (settings.todayLayout?.hidden ?? []).filter((id) =>
    DEFAULT_TODAY_ORDER.includes(id)
  );
  const visibleTodaySections = todayOrder.filter((id) => !todayHidden.includes(id));

  const updateTodayLayout = (nextOrder: TodaySectionId[], nextHidden: TodaySectionId[]) => {
    void handleUpdateSettings({
      ...settings,
      todayLayout: { order: nextOrder, hidden: nextHidden },
    });
  };

  const moveTodaySection = (id: TodaySectionId, dir: -1 | 1) => {
    const visible = visibleTodaySections;
    const idx = visible.indexOf(id);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= visible.length) return;
    const nextVisible = [...visible];
    [nextVisible[idx], nextVisible[swapIdx]] = [nextVisible[swapIdx], nextVisible[idx]];
    const nextOrder = [...nextVisible, ...todayHidden];
    updateTodayLayout(nextOrder, todayHidden);
  };

  const toggleTodaySectionHidden = (id: TodaySectionId) => {
    const isHidden = todayHidden.includes(id);
    const nextHidden = isHidden
      ? todayHidden.filter((x) => x !== id)
      : [...todayHidden, id];
    updateTodayLayout(todayOrder, nextHidden);
  };

  const isCustomLayout =
    todayHidden.length > 0 ||
    todayOrder.some((id, idx) => DEFAULT_TODAY_ORDER[idx] !== id);

  const renderTodaySection = (sectionId: TodaySectionId) => {
    switch (sectionId) {
      case 'ticker':
        return null; // Legacy saved layouts never bring back the removed ticker.
      case 'hero':
        return (
          <CycleRing
            key="hero"
            prediction={prediction}
            goal={settings.goal}
            displayName={settings.displayName}
            cycleMin={settings.cycleLengthMin ?? settings.defaultCycleLength}
            cycleMax={settings.cycleLengthMax ?? settings.defaultCycleLength}
            isTodayLoggedPeriod={selectedDaySummary.isLoggedPeriod}
            isSelectedPredictedPeriod={selectedDaySummary.isPredictedPeriod}
            isSelectedEndedHere={Boolean(
              prediction.currentCycleStart &&
                settings.periodEndedDates?.[prediction.currentCycleStart] === selectedWeekDay
            )}
            selectedCycleDayOffset={
              prediction.currentCycleStart && selectedWeekDay >= prediction.currentCycleStart
                ? selectedDaySummary.cycleDay
                : null
            }
            isSelectedFuture={selectedWeekDay > today}
            selectedCycleDay={selectedDaySummary.cycleDay}
            selectedDateLabel={
              selectedWeekDay !== today ? formatShortDate(selectedWeekDay) : undefined
            }
            onTogglePeriodToday={() => void handleHeroPeriodAction(selectedWeekDay)}
            onOpenLogToday={() => openSymptoms(selectedWeekDay)}
            onEditRange={openRangeEditor}
          />
        );
      case 'strip':
        return (
          <section key="strip" className="editorial-week-band" aria-label="Scrollable home calendar">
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
                  dayNum === 1 ? dt.toLocaleDateString(undefined, { month: 'short' }) : null;
                const s = buildDaySummary(dKey, logMap, prediction, today);

                const cls = ['week-day-btn'];
                if (dKey === selectedWeekDay) cls.push('selected');
                if (dKey === today) cls.push('is-today');
                if (s.isLoggedPeriod) cls.push('period');
                else if (s.isSpotting) cls.push('spotting');
                else if (s.isOvulation) cls.push('ovulation');
                else if (s.isPredictedPeriod) cls.push('predicted');
                else if (s.isDelayedPeriod) cls.push('delayed');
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
        );
      case 'whisper':
        return (
          <section key="whisper" className="mascot-whisper-card" aria-label="Gauraiya daily whisper">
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
        );
      case 'checkin':
        return (
          <section key="checkin" className="editorial-checkin-block" aria-label="Symptoms">
            <div className="editorial-checkin-head">
              <div>
                <h2 className="section-heading" style={{ fontSize: '1.04rem', margin: 0 }}>
                  Symptoms
                  {selectedWeekDay !== today ? ` · ${formatShortDate(selectedWeekDay)}` : ''}
                </h2>
              </div>
              <button
                type="button"
                className="editorial-text-link"
                onClick={() => openSymptoms(selectedWeekDay)}
                disabled={selectedWeekDay > today}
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
                    aria-pressed={active}
                    disabled={selectedWeekDay > today}
                  >
                    <SymptomIcon symptom={symptom} size={14} />
                    {symptom}
                  </button>
                );
              })}
            </div>
          </section>
        );
    }
  };

  return (
    <div className="app-frame">
      <header className="top-header">
        <div className="brand-wrap">
          <div className="brand-date-line">{formattedToday}</div>
          <h1 className="brand-title">{getBrandTitle(settings.displayName, settings.brandMode)}</h1>
        </div>
        <div className="header-right-group">
          <button
            type="button"
            className="goal-pill"
            aria-label={`Switch tracking chapter: ${GOAL_LABELS[settings.goal]}`}
            onClick={() => setShowGoalSwitcher(true)}
          >
            <PhaseIcon phase={prediction.currentPhase} size={14} />
            <span className="goal-pill-label">{HEADER_GOAL_LABELS[settings.goal]}</span>
            <ChevronDown size={13} aria-hidden="true" />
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
            {visibleTodaySections.map((id) => renderTodaySection(id))}

            {/* Bottom Reorder & Hidden Components Drawer */}
            <section className="accordion-card" aria-label="Customize Today cards">
              <button
                type="button"
                className="accordion-trigger"
                style={{ minHeight: 48, padding: '10px 16px' }}
                aria-expanded={showLayoutDrawer}
                onClick={() => setShowLayoutDrawer((v) => !v)}
              >
                <span className="accordion-title-wrap">
                  <SlidersHorizontal size={16} aria-hidden="true" />
                  <span>
                    <span className="accordion-title" style={{ fontSize: '0.94rem' }}>
                      Arrange &amp; hidden cards
                    </span>
                    <span className="accordion-sub">
                      {todayHidden.length > 0
                        ? `${todayHidden.length} hidden in drawer · tap to manage`
                        : 'Reorder sections or hide cards'}
                    </span>
                  </span>
                </span>
                {showLayoutDrawer ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
              </button>

              {showLayoutDrawer && (
                <div className="accordion-body">
                  <div className="layout-drawer-list">
                    {visibleTodaySections.map((id, idx) => (
                      <div key={id} className="layout-drawer-row">
                        <span className="layout-drawer-name">{TODAY_SECTION_LABELS[id]}</span>
                        <div className="layout-drawer-actions">
                          <button
                            type="button"
                            className="layout-icon-btn"
                            disabled={idx === 0}
                            aria-label={`Move ${TODAY_SECTION_LABELS[id]} up`}
                            onClick={() => moveTodaySection(id, -1)}
                          >
                            <ArrowUp size={14} />
                          </button>
                          <button
                            type="button"
                            className="layout-icon-btn"
                            disabled={idx === visibleTodaySections.length - 1}
                            aria-label={`Move ${TODAY_SECTION_LABELS[id]} down`}
                            onClick={() => moveTodaySection(id, 1)}
                          >
                            <ArrowDown size={14} />
                          </button>
                          <button
                            type="button"
                            className="layout-icon-btn"
                            aria-label={`Hide ${TODAY_SECTION_LABELS[id]}`}
                            onClick={() => toggleTodaySectionHidden(id)}
                          >
                            <EyeOff size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {todayHidden.length > 0 && (
                    <div style={{ marginTop: 12 }}>
                      <div className="field-label" style={{ marginBottom: 6 }}>
                        Hidden drawer ({todayHidden.length})
                      </div>
                      <div className="layout-drawer-list">
                        {todayHidden.map((id) => (
                          <div key={id} className="layout-drawer-row muted">
                            <span className="layout-drawer-name">{TODAY_SECTION_LABELS[id]}</span>
                            <button
                              type="button"
                              className="chip"
                              style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                              onClick={() => toggleTodaySectionHidden(id)}
                            >
                              <Eye size={13} />
                              Show
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {isCustomLayout && (
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ marginTop: 10, width: '100%' }}
                      onClick={() => {
                        updateTodayLayout(DEFAULT_TODAY_ORDER, []);
                        showToast('Today layout reset.');
                      }}
                    >
                      <RotateCcw size={14} />
                      Reset default order
                    </button>
                  )}
                </div>
              )}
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
                <h2 className="section-heading">Bring over past cycle or Apple Health data</h2>
                <p className="section-sub" style={{ marginBottom: 12 }}>
                  Import cycle JSON/CSV or Apple Health <code>export.xml</code> in Profile, or try sample cycles.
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
            onSelectDate={openSymptoms}
            onTogglePeriodDate={handleTogglePeriodForDate}
          />
        )}

        {tab === 'insights' && (
          <InsightsView
            logs={logs}
            prediction={prediction}
            goal={settings.goal}
            pregnancyDueDate={settings.pregnancyDueDate}
            discreetCalendar={settings.discreetCalendar}
            heightCm={settings.heightCm}
            weightGoalKg={settings.weightGoalKg}
            sleepGoalHours={settings.sleepGoalHours}
            healthProfile={settings.healthProfile}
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
            onPreviewCarerUrl={enterCarerPreviewFromUrl}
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
          onClick={() => openSymptoms(selectedWeekDay)}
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

      {editingDate && (() => {
        const editingSummary = buildDaySummary(editingDate, logMap, prediction, today);
        return (
          <DailyLogSheet
            dateKey={editingDate}
            initialLog={logMap.get(editingDate)}
            allLogs={logs}
            isActivePeriodDay={Boolean(editingSummary.log && isPeriodFlow(editingSummary.log.flow))}
            cycleDay={editingSummary.cycleDay}
            phase={editingSummary.phase}
            customSymptoms={settings.customSymptoms}
            customMoods={settings.customMoods}
            customTriggers={settings.customTriggers}
            customActivities={settings.customActivities}
            onAddCustomSymptom={(label) => {
              const prev = settings.customSymptoms ?? [];
              if (!prev.includes(label)) {
                void handleUpdateSettings({ ...settings, customSymptoms: [...prev, label] });
              }
            }}
            onAddCustomMood={(label) => {
              const prev = settings.customMoods ?? [];
              if (!prev.includes(label)) {
                void handleUpdateSettings({ ...settings, customMoods: [...prev, label] });
              }
            }}
            onAddCustomTrigger={(label) => {
              const prev = settings.customTriggers ?? [];
              if (!prev.includes(label)) {
                void handleUpdateSettings({ ...settings, customTriggers: [...prev, label] });
              }
            }}
            onAddCustomActivity={(label) => {
              const prev = settings.customActivities ?? [];
              if (!prev.includes(label)) {
                void handleUpdateSettings({ ...settings, customActivities: [...prev, label] });
              }
            }}
            onSave={handleSaveLog}
            onClose={() => setEditingDate(null)}
          />
        );
      })()}

      {showGoalSwitcher && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Switch tracking chapter: ${GOAL_LABELS[settings.goal]}`}
        >
          <div className="sheet-panel">
            <div className="sheet-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <MascotCompanion phase={prediction.currentPhase} size={40} mood="calm" />
                <div>
                  <h2 className="section-heading" style={{ margin: 0 }}>
                    Tracking chapter
                  </h2>
                  <p className="section-sub">Tailors predictions &amp; Insights to your current goal</p>
                </div>
              </div>
              <button
                type="button"
                className="cal-nav-btn"
                aria-label="Close"
                onClick={() => setShowGoalSwitcher(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="sheet-body">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(Object.keys(GOAL_LABELS) as UserGoal[]).map((goalKey) => {
                  const selected = settings.goal === goalKey;
                  return (
                    <button
                      key={goalKey}
                      type="button"
                      className={`layout-drawer-row ${selected ? 'selected' : ''}`}
                      style={{ cursor: 'pointer', textAlign: 'left', width: '100%' }}
                      onClick={() => {
                        void handleUpdateSettings({ ...settings, goal: goalKey });
                        setShowGoalSwitcher(false);
                        showToast(`Switched to ${GOAL_LABELS[goalKey]}.`);
                      }}
                    >
                      <span style={{ fontWeight: 600, fontSize: '0.94rem' }}>
                        {GOAL_LABELS[goalKey]}
                      </span>
                      {selected && <Check size={16} color="var(--accent-menstrual)" />}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setShowGoalSwitcher(false);
                  setTab('profile');
                }}
              >
                Open full cycle &amp; profile settings
              </button>
            </div>
          </div>
        </div>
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
      {/* Prompt existing users once to optionally add 1 person to Care Circle */}
      {settings.onboardingCompleted &&
        !showOnboarding &&
        !showRangeEditor &&
        (settings.cycleLengthRangeConfigured || settings.goal === 'track_pregnancy') &&
        (settings.namePromptCompleted ||
          (Boolean(settings.displayName.trim()) &&
            settings.displayName.trim().toLowerCase() !== 'friend')) &&
        !settings.careCirclePromptCompleted &&
        !settings.careCircle && (
          <CareCircleCheckInSheet
            mode="existing_once"
            settings={settings}
            logs={logs}
            prediction={prediction}
            onUpdateSettings={handleUpdateSettings}
            onClose={() => {}}
            onToast={showToast}
            onPreviewCarerUrl={enterCarerPreviewFromUrl}
          />
        )}

      {/* 6-month & uncovered tracking gap Care Circle check-in (positive tone only) */}
      {settings.onboardingCompleted &&
        !showOnboarding &&
        !showRangeEditor &&
        settings.careCirclePromptCompleted &&
        !careCheckInDismissed &&
        careCheckInEval.shouldPrompt &&
        careCheckInEval.reason && (
          <CareCircleCheckInSheet
            mode={careCheckInEval.reason}
            gapDays={careCheckInEval.gapDays}
            settings={settings}
            logs={logs}
            prediction={prediction}
            onUpdateSettings={handleUpdateSettings}
            onClose={() => setCareCheckInDismissed(true)}
            onToast={showToast}
            onPreviewCarerUrl={enterCarerPreviewFromUrl}
          />
        )}
    </div>
  );
};

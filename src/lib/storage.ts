import { APP_CONFIG } from '../config/appConfig';
import { addDays, todayKey } from './dates';
import type {
  AiChatMemoryState,
  AppBackup,
  CyclePrediction,
  DailyLog,
  UserSettings,
} from '../types/cycle';

const DB_NAME = 'flow_cycle_db';
const DB_VERSION = 1;
const STORE_LOGS = 'logs';
const STORE_SETTINGS = 'settings';
const SETTINGS_KEY = 'user_settings';
const AI_CHAT_MEMORY_KEY = 'ai_chat_memory';

export const DEFAULT_SETTINGS: UserSettings = {
  displayName: APP_CONFIG.defaultRecipientName,
  theme: APP_CONFIG.defaultTheme,
  copyTone: APP_CONFIG.defaultCopyTone,
  brandMode: APP_CONFIG.defaultBrandMode,
  discreetCalendar: false,
  goal: 'track_cycle',
  defaultCycleLength: Math.round((APP_CONFIG.defaultCycleMin + APP_CONFIG.defaultCycleMax) / 2),
  cycleLengthMin: APP_CONFIG.defaultCycleMin,
  cycleLengthMax: APP_CONFIG.defaultCycleMax,
  cycleLengthRangeConfigured: false,
  defaultPeriodLength: APP_CONFIG.defaultPeriodLength,
  lutealLength: 14,
  onboardingCompleted: false,
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_LOGS)) {
        db.createObjectStore(STORE_LOGS, { keyPath: 'date' });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    try {
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }
  return false;
}

export function normalizeDailyLog(log: DailyLog): DailyLog {
  const { waterGlasses, ...rest } = log;
  const waterLitres =
    rest.waterLitres ??
    (typeof waterGlasses === 'number' && waterGlasses > 0
      ? Number((waterGlasses * 0.25).toFixed(2))
      : undefined);
  return {
    ...rest,
    ...(waterLitres !== undefined ? { waterLitres } : {}),
  };
}

export async function loadAllLogs(): Promise<DailyLog[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LOGS, 'readonly');
    const store = tx.objectStore(STORE_LOGS);
    const req = store.getAll();
    req.onsuccess = () => {
      const rows = ((req.result as DailyLog[]) ?? []).map(normalizeDailyLog);
      rows.sort((a, b) => a.date.localeCompare(b.date));
      resolve(rows);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveDailyLog(log: DailyLog): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LOGS, 'readwrite');
    tx.objectStore(STORE_LOGS).put(log);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteDailyLog(dateKey: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LOGS, 'readwrite');
    tx.objectStore(STORE_LOGS).delete(dateKey);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadSettings(): Promise<UserSettings> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SETTINGS, 'readonly');
    const req = tx.objectStore(STORE_SETTINGS).get(SETTINGS_KEY);
    req.onsuccess = () => {
      resolve({ ...DEFAULT_SETTINGS, ...(req.result as Partial<UserSettings> | undefined) });
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveSettings(settings: UserSettings): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SETTINGS, 'readwrite');
    tx.objectStore(STORE_SETTINGS).put(settings, SETTINGS_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function createEmptyAiChatMemory(): AiChatMemoryState {
  return {
    compactedSummary: '',
    messages: [],
    compactedTurnCount: 0,
  };
}

export async function loadAiChatMemory(): Promise<AiChatMemoryState> {
  if (typeof indexedDB === 'undefined') {
    return createEmptyAiChatMemory();
  }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SETTINGS, 'readonly');
    const req = tx.objectStore(STORE_SETTINGS).get(AI_CHAT_MEMORY_KEY);
    req.onsuccess = () => {
      const stored = req.result as Partial<AiChatMemoryState> | undefined;
      if (!stored || !Array.isArray(stored.messages)) {
        resolve(createEmptyAiChatMemory());
        return;
      }
      resolve({
        compactedSummary: typeof stored.compactedSummary === 'string' ? stored.compactedSummary : '',
        messages: stored.messages,
        compactedAt: typeof stored.compactedAt === 'string' ? stored.compactedAt : undefined,
        compactedTurnCount: typeof stored.compactedTurnCount === 'number' ? stored.compactedTurnCount : 0,
      });
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveAiChatMemory(memory: AiChatMemoryState): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SETTINGS, 'readwrite');
    tx.objectStore(STORE_SETTINGS).put(memory, AI_CHAT_MEMORY_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAiChatMemory(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SETTINGS, 'readwrite');
    tx.objectStore(STORE_SETTINGS).delete(AI_CHAT_MEMORY_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllData(): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_LOGS, STORE_SETTINGS], 'readwrite');
    tx.objectStore(STORE_LOGS).clear();
    tx.objectStore(STORE_SETTINGS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function replaceAllData(backup: AppBackup): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_LOGS, STORE_SETTINGS], 'readwrite');
    const logStore = tx.objectStore(STORE_LOGS);
    const settingsStore = tx.objectStore(STORE_SETTINGS);
    logStore.clear();
    settingsStore.clear();
    settingsStore.put({ ...DEFAULT_SETTINGS, ...backup.settings }, SETTINGS_KEY);
    for (const log of backup.logs) {
      logStore.put(log);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Safely merges an imported cycle JSON / CSV / backup into existing logs without losing
 * days logged in Kuhu while waiting for an export, and preserves PIN/API key settings.
 */
export function mergeImportedBackup(
  currentLogs: DailyLog[],
  currentSettings: UserSettings,
  incoming: AppBackup
): AppBackup {
  const mergedMap = new Map<string, DailyLog>();

  for (const oldLog of incoming.logs) {
    mergedMap.set(oldLog.date, normalizeDailyLog(oldLog));
  }

  for (const rawExisting of currentLogs) {
    const existing = normalizeDailyLog(rawExisting);
    const imported = mergedMap.get(existing.date);
    if (!imported) {
      mergedMap.set(existing.date, existing);
      continue;
    }
    mergedMap.set(existing.date, {
      ...imported,
      ...existing,
      flow: existing.flow !== 'none' ? existing.flow : imported.flow,
      symptoms: Array.from(new Set([...imported.symptoms, ...existing.symptoms])),
      moods: Array.from(new Set([...imported.moods, ...existing.moods])),
      triggers: Array.from(
        new Set([...(imported.triggers ?? []), ...(existing.triggers ?? [])])
      ),
      activities: Array.from(
        new Set([...(imported.activities ?? []), ...(existing.activities ?? [])])
      ),
      discharge: existing.discharge !== 'none' ? existing.discharge : imported.discharge,
      ovulationTest:
        existing.ovulationTest !== 'none' ? existing.ovulationTest : imported.ovulationTest,
      pregnancyTest:
        existing.pregnancyTest !== 'none' ? existing.pregnancyTest : imported.pregnancyTest,
      sex: existing.sex !== 'none' ? existing.sex : imported.sex,
      bbtCelsius: existing.bbtCelsius ?? imported.bbtCelsius,
      weightKg: existing.weightKg ?? imported.weightKg,
      waterLitres: existing.waterLitres ?? imported.waterLitres,
      sleepHours: existing.sleepHours ?? imported.sleepHours,
      pillTaken: existing.pillTaken ?? imported.pillTaken,
      careActions: Array.from(
        new Set([...(imported.careActions ?? []), ...(existing.careActions ?? [])])
      ),
      careUpdatedBy: existing.careUpdatedBy ?? imported.careUpdatedBy,
      notes: existing.notes.trim() || imported.notes,
    });
  }

  const adoptIncomingCycleRange =
    !currentSettings.cycleLengthRangeConfigured &&
    Boolean(incoming.settings.cycleLengthRangeConfigured);

  const mergeLists = (a?: string[], b?: string[]): string[] | undefined => {
    const combined = Array.from(new Set([...(a ?? []), ...(b ?? [])]));
    return combined.length > 0 ? combined : undefined;
  };

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: {
      ...DEFAULT_SETTINGS,
      ...incoming.settings,
      ...currentSettings,
      birthDate: currentSettings.birthDate ?? incoming.settings.birthDate,
      heightCm: currentSettings.heightCm ?? incoming.settings.heightCm,
      weightGoalKg: currentSettings.weightGoalKg ?? incoming.settings.weightGoalKg,
      sleepGoalHours: currentSettings.sleepGoalHours ?? incoming.settings.sleepGoalHours,
      healthProfile: incoming.settings.healthProfile ?? currentSettings.healthProfile,
      customSymptoms: mergeLists(incoming.settings.customSymptoms, currentSettings.customSymptoms),
      customMoods: mergeLists(incoming.settings.customMoods, currentSettings.customMoods),
      customTriggers: mergeLists(incoming.settings.customTriggers, currentSettings.customTriggers),
      customActivities: mergeLists(
        incoming.settings.customActivities,
        currentSettings.customActivities
      ),
      defaultCycleLength: adoptIncomingCycleRange
        ? incoming.settings.defaultCycleLength
        : currentSettings.defaultCycleLength || incoming.settings.defaultCycleLength,
      cycleLengthMin: adoptIncomingCycleRange
        ? incoming.settings.cycleLengthMin
        : currentSettings.cycleLengthMin ?? incoming.settings.cycleLengthMin,
      cycleLengthMax: adoptIncomingCycleRange
        ? incoming.settings.cycleLengthMax
        : currentSettings.cycleLengthMax ?? incoming.settings.cycleLengthMax,
      defaultPeriodLength: adoptIncomingCycleRange
        ? incoming.settings.defaultPeriodLength
        : currentSettings.defaultPeriodLength || incoming.settings.defaultPeriodLength,
      cycleLengthRangeConfigured: Boolean(
        currentSettings.cycleLengthRangeConfigured || incoming.settings.cycleLengthRangeConfigured
      ),
      onboardingCompleted: true,
    },
    logs: Array.from(mergedMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export function createEmptyLog(date: string): DailyLog {
  return {
    date,
    flow: 'none',
    symptoms: [],
    moods: [],
    discharge: 'none',
    ovulationTest: 'none',
    pregnancyTest: 'none',
    sex: 'none',
    notes: '',
    updatedAt: new Date().toISOString(),
  };
}

export function isLogEmpty(log: DailyLog): boolean {
  return (
    log.flow === 'none' &&
    log.symptoms.length === 0 &&
    log.moods.length === 0 &&
    !(log.triggers && log.triggers.length > 0) &&
    !(log.activities && log.activities.length > 0) &&
    log.discharge === 'none' &&
    log.ovulationTest === 'none' &&
    log.pregnancyTest === 'none' &&
    log.sex === 'none' &&
    log.bbtCelsius === undefined &&
    log.weightKg === undefined &&
    log.waterLitres === undefined &&
    log.waterGlasses === undefined &&
    log.sleepHours === undefined &&
    !log.pillTaken &&
    !(log.careActions && log.careActions.length > 0) &&
    log.notes.trim() === ''
  );
}

export async function hashPin(pin: string, salt?: string): Promise<{ hash: string; salt: string }> {
  const chosenSalt =
    salt ??
    Array.from(crypto.getRandomValues(new Uint8Array(12)))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  const encoded = new TextEncoder().encode(`${chosenSalt}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  const hash = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { hash, salt: chosenSalt };
}

export function buildDemoLogs(): DailyLog[] {
  const today = todayKey();
  const c1Start = addDays(today, -68);
  const c2Start = addDays(today, -39);
  const c3Start = addDays(today, -11);

  const logs: DailyLog[] = [];
  const addPeriod = (start: string, len: number) => {
    const flows: DailyLog['flow'][] = ['medium', 'heavy', 'heavy', 'medium', 'light'];
    for (let i = 0; i < len; i += 1) {
      const d = addDays(start, i);
      logs.push({
        ...createEmptyLog(d),
        flow: flows[i] ?? 'light',
        symptoms: i === 0 || i === 1 ? ['Cramps', 'Fatigue'] : i === 2 ? ['Bloating'] : [],
        moods: i === 0 ? ['Low energy'] : ['Calm'],
        bbtCelsius: Number((36.25 + i * 0.04).toFixed(2)),
      });
    }
  };

  addPeriod(c1Start, 5);
  addPeriod(c2Start, 5);
  addPeriod(c3Start, 5);

  // Add BBT + fertile logs in current cycle up to today
  for (let day = 5; day <= 10; day += 1) {
    const d = addDays(c3Start, day);
    if (d <= today) {
      logs.push({
        ...createEmptyLog(d),
        bbtCelsius: Number((36.32 + (day % 3) * 0.05).toFixed(2)),
        discharge: day >= 9 ? 'egg_white' : 'creamy',
        moods: ['Energetic', 'Happy'],
        symptoms: day === 10 ? ['Tender breasts'] : [],
      });
    }
  }

  return logs;
}

export function buildCalendarIcs(prediction: CyclePrediction, discreet = false): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kuhu Private Cycle Journal//EN',
    'CALSCALE:GREGORIAN',
  ];

  const toIcsDate = (key: string) => key.replaceAll('-', '');
  const periodSummary = discreet ? 'SUMMARY:Red Moon' : 'SUMMARY:Predicted Period (Kuhu)';
  const periodDesc = discreet
    ? 'DESCRIPTION:Personal wellness calendar block.'
    : 'DESCRIPTION:Estimated from your local cycle history in Kuhu.';
  const ovulSummary = discreet ? 'SUMMARY:Peak Bloom' : 'SUMMARY:Estimated Ovulation Day (Kuhu)';

  prediction.predictedFuturePeriods.slice(0, 3).forEach((p, idx) => {
    const endExclusive = addDays(p.end, 1);
    lines.push(
      'BEGIN:VEVENT',
      `UID:flow-period-${p.start}-${idx}@local`,
      `DTSTART;VALUE=DATE:${toIcsDate(p.start)}`,
      `DTEND;VALUE=DATE:${toIcsDate(endExclusive)}`,
      periodSummary,
      periodDesc,
      'END:VEVENT'
    );
  });

  if (prediction.ovulationDate) {
    const endExclusive = addDays(prediction.ovulationDate, 1);
    lines.push(
      'BEGIN:VEVENT',
      `UID:flow-ovulation-${prediction.ovulationDate}@local`,
      `DTSTART;VALUE=DATE:${toIcsDate(prediction.ovulationDate)}`,
      `DTEND;VALUE=DATE:${toIcsDate(endExclusive)}`,
      ovulSummary,
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export function needsWeeklyBackup(
  logCount: number,
  lastBackupAt?: string,
  snoozedUntil?: string,
  nowMs = Date.now()
): boolean {
  if (logCount <= 0) return false;
  if (snoozedUntil) {
    const snoozeMs = Date.parse(snoozedUntil);
    if (!Number.isNaN(snoozeMs) && snoozeMs > nowMs) return false;
  }
  if (!lastBackupAt) return true;
  const lastMs = Date.parse(lastBackupAt);
  if (Number.isNaN(lastMs)) return true;
  return nowMs - lastMs >= SEVEN_DAYS_MS;
}

export async function exportSafeBackupToDevice(
  settings: UserSettings,
  logs: DailyLog[]
): Promise<'shared' | 'downloaded'> {
  const safeSettings = { ...settings };
  delete safeSettings.geminiApiKey;
  const payload: AppBackup = {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: safeSettings,
    logs,
  };
  const jsonText = JSON.stringify(payload, null, 2);
  const filename = `kuhu-backup-${new Date().toISOString().slice(0, 10)}.json`;

  if (typeof navigator !== 'undefined' && typeof File !== 'undefined' && navigator.share) {
    try {
      const file = new File([jsonText], filename, { type: 'application/json' });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'Kuhu Private Backup',
        });
        return 'shared';
      }
    } catch (err) {
      // If user dismissed iOS share sheet cleanly, rethrow only non-abort errors?
      // Fall back to standard download on desktop/non-file share errors
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
    }
  }

  const blob = new Blob([jsonText], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return 'downloaded';
}

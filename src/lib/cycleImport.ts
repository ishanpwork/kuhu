import { addDays } from './dates';
import { extractCycles } from './predictions';
import { createEmptyLog, DEFAULT_SETTINGS } from './storage';
import type {
  AppBackup,
  DailyLog,
  DischargeType,
  FlowIntensity,
  UserSettings,
} from '../types/cycle';

/**
 * Extracts and normalizes data from:
 * 1. Kuhu native JSON backup (AppBackup v1)
 * 2. External cycle-tracker GDPR / account export JSON (cycles + point_events / operational_data schemas)
 * 3. Period-tracker CSV exports (date, flow/period, symptoms, mood, bbt, weight, notes)
 * 4. Apple Health export.xml
 */

const SYMPTOM_MAP: Record<string, string> = {
  abdominal_pain: 'Cramps',
  drawing_pain: 'Cramps',
  cramps: 'Cramps',
  bloating: 'Bloating',
  headache: 'Headache',
  backache: 'Backache',
  tender_breasts: 'Tender breasts',
  fatigue: 'Fatigue',
  exhaustion: 'Fatigue',
  acne: 'Acne',
  appetite: 'Cravings',
  increased_appetite: 'Cravings',
  cravings: 'Cravings',
  nausea: 'Nausea',
  hot_flashes: 'Hot flashes',
  night_sweats: 'Night sweats',
  insomnia: 'Insomnia',
  brain_fog: 'Brain fog',
  joint_pain: 'Joint pain',
};

const MOOD_MAP: Record<string, string> = {
  calm: 'Calm',
  happy: 'Happy',
  energetic: 'Energetic',
  anxious: 'Anxious',
  irritated: 'Irritated',
  sad: 'Sad',
  depressed: 'Sad',
  mood_swings: 'Mood swings',
  low_energy: 'Low energy',
};

function normalizeDateKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function mapImportedFlow(raw: unknown): FlowIntensity {
  if (typeof raw === 'number') {
    if (raw === 1) return 'spotting';
    if (raw === 2) return 'light';
    if (raw === 3) return 'medium';
    if (raw === 4) return 'heavy';
    if (raw === 5) return 'clots';
    return 'none';
  }
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s || s === 'none' || s === '0') return 'none';
  if (s.includes('spot')) return 'spotting';
  if (s.includes('clot')) return 'clots';
  if (s.includes('heavy') || s === 'high') return 'heavy';
  if (s.includes('med')) return 'medium';
  if (s.includes('light') || s === 'low' || s === '1' || s === 'true' || s === 'period') {
    return 'light';
  }
  return 'medium';
}

function mapImportedDischarge(raw: string): DischargeType {
  const s = raw.toLowerCase();
  if (s.includes('egg')) return 'egg_white';
  if (s.includes('water')) return 'watery';
  if (s.includes('cream')) return 'creamy';
  if (s.includes('stick')) return 'sticky';
  if (s.includes('dry') || s.includes('no_discharge')) return 'dry';
  if (s.includes('unusual') || s.includes('gray') || s.includes('clumpy')) return 'unusual';
  return 'none';
}

function getOrCreate(map: Map<string, DailyLog>, date: string): DailyLog {
  const existing = map.get(date);
  if (existing) return existing;
  const fresh = createEmptyLog(date);
  map.set(date, fresh);
  return fresh;
}

function ingestCycleExportObject(
  root: Record<string, unknown>,
  logMap: Map<string, DailyLog>,
  settingsPatch: Partial<UserSettings>
) {
  // Wrapper if present (e.g. operational_data)
  const op =
    root.operational_data && typeof root.operational_data === 'object'
      ? (root.operational_data as Record<string, unknown>)
      : root;

  // Preferences / profile hints
  const prefs = (op.preferences ?? root.preferences) as Record<string, unknown> | undefined;
  if (prefs && typeof prefs === 'object') {
    const cycleLen = Number(prefs.cycle_length ?? prefs.default_cycle_length);
    const periodLen = Number(prefs.period_length ?? prefs.default_period_length);
    if (cycleLen >= 18 && cycleLen <= 60) settingsPatch.defaultCycleLength = Math.round(cycleLen);
    if (periodLen >= 1 && periodLen <= 12) settingsPatch.defaultPeriodLength = Math.round(periodLen);
  }

  // 1. Cycles array (period_start_local_date, period_end_local_date, period_intensity)
  const cyclesRaw = (op.cycles ?? root.cycles) as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(cyclesRaw)) {
    for (const c of cyclesRaw) {
      const start = normalizeDateKey(c.period_start_local_date ?? c.start_date ?? c.startDate);
      if (!start) continue;
      const end =
        normalizeDateKey(c.period_end_local_date ?? c.end_date ?? c.endDate) ??
        addDays(start, (settingsPatch.defaultPeriodLength ?? 5) - 1);

      const intensityMap =
        c.period_intensity && typeof c.period_intensity === 'object'
          ? (c.period_intensity as Record<string, unknown>)
          : null;

      let cursor = start;
      let dayOffset = 0;
      while (cursor <= end && dayOffset < 14) {
        const entry = getOrCreate(logMap, cursor);
        const rawVal = intensityMap
          ? intensityMap[String(dayOffset)] ?? intensityMap[String(dayOffset + 1)] ?? intensityMap[cursor]
          : undefined;
        const mapped = rawVal !== undefined ? mapImportedFlow(rawVal) : 'medium';
        if (mapped !== 'none') entry.flow = mapped;
        cursor = addDays(cursor, 1);
        dayOffset += 1;
      }
    }
  }

  // 2. Point events (category, subcategory, date, properties)
  const eventsRaw = (op.point_events ??
    op.events ??
    root.point_events ??
    root.events) as Array<Record<string, unknown>> | undefined;

  if (Array.isArray(eventsRaw)) {
    for (const ev of eventsRaw) {
      const date = normalizeDateKey(ev.date ?? ev.local_date ?? ev.timestamp);
      if (!date) continue;
      const entry = getOrCreate(logMap, date);
      const cat = String(ev.category ?? '').toLowerCase();
      const sub = String(ev.subcategory ?? '').toLowerCase();
      const props =
        ev.properties && typeof ev.properties === 'object'
          ? (ev.properties as Record<string, unknown>)
          : {};

      if (cat.includes('symptom')) {
        const label = SYMPTOM_MAP[sub];
        if (label && !entry.symptoms.includes(label)) entry.symptoms.push(label);
      } else if (cat.includes('mood')) {
        const label = MOOD_MAP[sub];
        if (label && !entry.moods.includes(label)) entry.moods.push(label);
      } else if (cat.includes('menstru') || cat === 'period') {
        const flow = mapImportedFlow(sub || props.value);
        if (flow !== 'none') entry.flow = flow;
      } else if (cat.includes('fluid') || cat.includes('mucus') || cat.includes('discharge')) {
        if (sub === 'spotting') {
          if (entry.flow === 'none') entry.flow = 'spotting';
        } else {
          const d = mapImportedDischarge(sub);
          if (d !== 'none') entry.discharge = d;
        }
      } else if (cat.includes('bbt') || cat.includes('temperature')) {
        const val = Number(props.value ?? ev.value);
        if (val >= 34 && val <= 42) entry.bbtCelsius = Number(val.toFixed(2));
        else if (val >= 93 && val <= 108) entry.bbtCelsius = Number((((val - 32) * 5) / 9).toFixed(2));
      } else if (cat.includes('weight')) {
        const val = Number(props.value ?? ev.value);
        if (val >= 25 && val <= 250) entry.weightKg = Number(val.toFixed(1));
      } else if (cat.includes('water')) {
        const val = Number(props.value ?? ev.value);
        if (val > 0 && val <= 40) entry.waterGlasses = Math.round(val);
      } else if (cat.includes('sleep')) {
        const val = Number(props.value ?? ev.value);
        if (val > 0 && val <= 24) entry.sleepHours = Number(val.toFixed(1));
      } else if (cat.includes('ovul')) {
        if (sub.includes('pos')) entry.ovulationTest = 'positive';
        else if (sub.includes('neg')) entry.ovulationTest = 'negative';
      } else if (cat.includes('preg')) {
        if (sub.includes('faint')) entry.pregnancyTest = 'faint';
        else if (sub.includes('pos')) entry.pregnancyTest = 'positive';
        else if (sub.includes('neg')) entry.pregnancyTest = 'negative';
      } else if (cat.includes('sex')) {
        if (sub.includes('unprotect')) entry.sex = 'unprotected';
        else if (sub.includes('protect')) entry.sex = 'protected';
        else if (sub.includes('low')) entry.sex = 'low_drive';
        else if (sub.includes('high')) entry.sex = 'high_drive';
      }
    }
  }

  // 3. Notes array (date, text / note)
  const notesRaw = (op.notes ?? root.notes) as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(notesRaw)) {
    for (const n of notesRaw) {
      const date = normalizeDateKey(n.date ?? n.local_date);
      const text = String(n.text ?? n.note ?? '').trim();
      if (date && text) {
        const entry = getOrCreate(logMap, date);
        entry.notes = entry.notes ? `${entry.notes}\n${text}` : text;
      }
    }
  }
}

function parseCsvLines(csvText: string): Array<Record<string, string>> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const splitRow = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitRow(lines[0]).map((h) => h.toLowerCase());
  return lines.slice(1).map((line) => {
    const vals = splitRow(line);
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = vals[i] ?? '';
    });
    return row;
  });
}

export interface CycleImportResult {
  backup: AppBackup;
  sourceKind: 'kuhu_backup' | 'cycle_json' | 'csv' | 'apple_health_xml';
  importedDays: number;
}

function parseXmlAttributes(tagBody: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([A-Za-z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  for (const m of tagBody.matchAll(attrRe)) {
    attrs[m[1]] = m[2];
  }
  return attrs;
}

function ingestAppleHealthXml(rawXml: string, logMap: Map<string, DailyLog>): void {
  const recordRe = /<Record\b([^>]*?)\/?>/g;
  for (const match of rawXml.matchAll(recordRe)) {
    const attrs = parseXmlAttributes(match[1]);
    const recType = attrs.type ?? '';
    if (!recType) continue;
    const dateKey = normalizeDateKey(attrs.startDate ?? attrs.creationDate);
    if (!dateKey) continue;

    if (recType === 'HKCategoryTypeIdentifierMenstrualFlow') {
      const val = (attrs.value ?? '').toLowerCase();
      if (val.includes('none')) continue;
      const entry = getOrCreate(logMap, dateKey);
      if (val.includes('heavy')) entry.flow = 'heavy';
      else if (val.includes('light')) entry.flow = entry.flow === 'none' ? 'light' : entry.flow;
      else entry.flow = 'medium';
    } else if (recType === 'HKCategoryTypeIdentifierIntermenstrualBleeding') {
      const entry = getOrCreate(logMap, dateKey);
      if (entry.flow === 'none') entry.flow = 'spotting';
    } else if (
      recType === 'HKQuantityTypeIdentifierBasalBodyTemperature' ||
      recType === 'HKQuantityTypeIdentifierAppleSleepingWristTemperature'
    ) {
      let temp = Number(attrs.value);
      if (!Number.isFinite(temp)) continue;
      const unit = (attrs.unit ?? '').toLowerCase();
      if (unit.includes('degf') || unit === 'f') {
        temp = ((temp - 32) * 5) / 9;
      }
      if (temp >= 34 && temp <= 41.5) {
        const entry = getOrCreate(logMap, dateKey);
        if (
          recType === 'HKQuantityTypeIdentifierBasalBodyTemperature' ||
          entry.bbtCelsius === undefined
        ) {
          entry.bbtCelsius = Number(temp.toFixed(2));
        }
      }
    } else if (recType === 'HKCategoryTypeIdentifierOvulationTestResult') {
      const val = (attrs.value ?? '').toLowerCase();
      const entry = getOrCreate(logMap, dateKey);
      if (val.includes('positive') || val.includes('surge')) {
        entry.ovulationTest = 'positive';
      } else if (val.includes('negative') && entry.ovulationTest === 'none') {
        entry.ovulationTest = 'negative';
      }
    } else if (recType === 'HKCategoryTypeIdentifierCervicalMucusQuality') {
      const val = (attrs.value ?? '').toLowerCase();
      const mapped = mapImportedDischarge(val);
      if (mapped !== 'none') {
        const entry = getOrCreate(logMap, dateKey);
        entry.discharge = mapped;
      }
    }
  }
}

function deriveImportedCycleSettings(
  logs: DailyLog[],
  baseSettings: UserSettings,
  patch: Partial<UserSettings> = {}
): UserSettings {
  const cycles = extractCycles(logs);
  const cycleLengths = cycles
    .map((c) => c.cycleLength)
    .filter((len): len is number => len !== null && len >= 18 && len <= 60);
  const periodLengths = cycles
    .filter((c) => c.cycleLength !== null || c.periodLength >= 2)
    .map((c) => c.periodLength)
    .filter((len) => len >= 1 && len <= 12);

  const avgCycle =
    patch.defaultCycleLength ??
    (cycleLengths.length > 0
      ? Math.round(cycleLengths.reduce((a, b) => a + b, 0) / cycleLengths.length)
      : baseSettings.defaultCycleLength);
  const minCycle =
    cycleLengths.length > 0
      ? Math.min(...cycleLengths)
      : Math.max(18, avgCycle - 2);
  const maxCycle =
    cycleLengths.length > 0
      ? Math.max(...cycleLengths)
      : Math.min(60, avgCycle + 2);
  const avgPeriod =
    patch.defaultPeriodLength ??
    (periodLengths.length > 0
      ? Math.round(periodLengths.reduce((a, b) => a + b, 0) / periodLengths.length)
      : baseSettings.defaultPeriodLength);

  return {
    ...baseSettings,
    ...patch,
    defaultCycleLength: avgCycle,
    cycleLengthMin: minCycle,
    cycleLengthMax: maxCycle,
    defaultPeriodLength: avgPeriod,
    cycleLengthRangeConfigured:
      baseSettings.cycleLengthRangeConfigured ||
      cycleLengths.length > 0 ||
      Boolean(patch.defaultCycleLength),
    onboardingCompleted: true,
  };
}

export function parseCycleExportText(
  rawText: string,
  currentSettings: UserSettings = DEFAULT_SETTINGS
): CycleImportResult {
  const trimmed = rawText.trim();

  // Apple Health export.xml path
  if (
    trimmed.startsWith('<') &&
    (trimmed.includes('<HealthData') || trimmed.includes('HKCategoryTypeIdentifier') || trimmed.includes('HKQuantityTypeIdentifier'))
  ) {
    const logMap = new Map<string, DailyLog>();
    ingestAppleHealthXml(trimmed, logMap);
    const logs = Array.from(logMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    if (logs.length === 0) {
      throw new Error('No menstrual flow, BBT, or Watch wrist temperature records found in this XML.');
    }
    return {
      sourceKind: 'apple_health_xml',
      importedDays: logs.length,
      backup: {
        version: 1,
        exportedAt: new Date().toISOString(),
        settings: deriveImportedCycleSettings(logs, currentSettings),
        logs,
      },
    };
  }

  // JSON path
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed) as unknown;

    // 1. Native Kuhu AppBackup
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      Array.isArray((parsed as AppBackup).logs) &&
      (parsed as AppBackup).settings
    ) {
      const b = parsed as AppBackup;
      return {
        sourceKind: 'kuhu_backup',
        importedDays: b.logs.length,
        backup: {
          version: 1,
          exportedAt: b.exportedAt ?? new Date().toISOString(),
          settings: { ...currentSettings, ...b.settings, onboardingCompleted: true },
          logs: b.logs,
        },
      };
    }

    // 2. External cycle JSON export (object or array of objects)
    const logMap = new Map<string, DailyLog>();
    const settingsPatch: Partial<UserSettings> = {};
    const items = Array.isArray(parsed) ? parsed : [parsed];
    for (const item of items) {
      if (item && typeof item === 'object') {
        ingestCycleExportObject(item as Record<string, unknown>, logMap, settingsPatch);
      }
    }

    const logs = Array.from(logMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    if (logs.length === 0) {
      throw new Error('No cycle or symptom dates found in this JSON file.');
    }
    return {
      sourceKind: 'cycle_json',
      importedDays: logs.length,
      backup: {
        version: 1,
        exportedAt: new Date().toISOString(),
        settings: deriveImportedCycleSettings(logs, currentSettings, settingsPatch),
        logs,
      },
    };
  }

  // 3. CSV path
  const rows = parseCsvLines(trimmed);
  if (rows.length === 0) {
    throw new Error('File is neither valid JSON nor CSV.');
  }

  const logMap = new Map<string, DailyLog>();
  for (const row of rows) {
    const dateKey = normalizeDateKey(
      row.date ?? row.local_date ?? row.day ?? Object.values(row)[0]
    );
    if (!dateKey) continue;
    const entry = getOrCreate(logMap, dateKey);

    const flowRaw = row.flow ?? row.period ?? row.menstruation ?? row.bleeding;
    if (flowRaw) {
      const mapped = mapImportedFlow(flowRaw);
      if (mapped !== 'none') entry.flow = mapped;
    }

    const symRaw = row.symptoms ?? row.symptom;
    if (symRaw) {
      symRaw
        .split(/[;|]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((s) => {
          const normalized = SYMPTOM_MAP[s.toLowerCase().replace(/\s+/g, '_')] ?? s;
          if (!entry.symptoms.includes(normalized)) entry.symptoms.push(normalized);
        });
    }

    const moodRaw = row.mood ?? row.moods;
    if (moodRaw) {
      moodRaw
        .split(/[;|]/)
        .map((m) => m.trim())
        .filter(Boolean)
        .forEach((m) => {
          const normalized = MOOD_MAP[m.toLowerCase().replace(/\s+/g, '_')] ?? m;
          if (!entry.moods.includes(normalized)) entry.moods.push(normalized);
        });
    }

    const bbtRaw = Number(row.bbt ?? row.temperature ?? row.temp);
    if (bbtRaw >= 34 && bbtRaw <= 42) entry.bbtCelsius = Number(bbtRaw.toFixed(2));

    const weightRaw = Number(row.weight ?? row.weight_kg);
    if (weightRaw >= 25 && weightRaw <= 250) entry.weightKg = Number(weightRaw.toFixed(1));

    const notesRaw = (row.notes ?? row.note ?? '').trim();
    if (notesRaw) entry.notes = notesRaw;
  }

  const logs = Array.from(logMap.values()).sort((a, b) => a.date.localeCompare(b.date));
  if (logs.length === 0) {
    throw new Error('Could not find valid date rows in CSV.');
  }

  return {
    sourceKind: 'csv',
    importedDays: logs.length,
    backup: {
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: deriveImportedCycleSettings(logs, currentSettings),
      logs,
    },
  };
}

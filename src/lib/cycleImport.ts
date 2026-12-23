import { addDays } from './dates';
import { extractCycles } from './predictions';
import { createEmptyLog, DEFAULT_SETTINGS, normalizeDailyLog } from './storage';
import type {
  AppBackup,
  DailyLog,
  DischargeType,
  FlowIntensity,
  HealthConditionMatch,
  HealthProfileAssessment,
  UserSettings,
} from '../types/cycle';
import {
  ACTIVITY_OPTIONS,
  MOOD_OPTIONS,
  SYMPTOM_OPTIONS,
  TRIGGER_OPTIONS,
} from '../types/cycle';

/**
 * Extracts and normalizes data from:
 * 1. Kuhu native JSON backup (AppBackup v1)
 * 2. Flo Health GDPR / privacy export JSON (operationalData + pointEventsManualData + symptomCheckerData)
 *    and operational_data / point_events JSON schemas
 * 3. Flo plain-text cycles/manual events summary (fallback if JSON is absent)
 * 4. Period-tracker CSV exports (date, flow/period, symptoms, mood, bbt, weight, water, notes)
 * 5. Apple Health export.xml
 */

const SYMPTOM_MAP: Record<string, string> = {
  abdominal_pain: 'Abdominal pain',
  drawing_pain: 'Drawing pain',
  cramps: 'Cramps',
  bloating: 'Bloating',
  headache: 'Headache',
  backache: 'Backache',
  tender_breasts: 'Tender breasts',
  fatigue: 'Fatigue',
  exhaustion: 'Fatigue',
  acne: 'Acne',
  appetite: 'Cravings',
  increased_appetite: 'Increased appetite',
  cravings: 'Cravings',
  nausea: 'Nausea',
  feel_good: 'Feel good',
  hot_flashes: 'Hot flashes',
  night_sweats: 'Night sweats',
  insomnia: 'Insomnia',
  brain_fog: 'Brain fog',
  joint_pain: 'Joint pain',
};

const MOOD_MAP: Record<string, string> = {
  calm: 'Calm',
  happy: 'Happy',
  neutral: 'Neutral',
  energetic: 'Energetic',
  anxious: 'Anxious',
  panic: 'Panic',
  irritated: 'Irritated',
  angry: 'Angry',
  sad: 'Sad',
  depressed: 'Sad',
  swings: 'Swings',
  mood_swings: 'Mood swings',
  low_energy: 'Low energy',
  very_self_critical: 'Very self-critical',
};

const TRIGGER_MAP: Record<string, string> = {
  stress: 'Stress',
  travel: 'Travel',
  illness: 'Illness',
  sick: 'Illness',
  poor_sleep: 'Poor sleep',
  alcohol: 'Alcohol',
  medication: 'Medication',
};

const ACTIVITY_MAP: Record<string, string> = {
  walking: 'Walking',
  yoga: 'Yoga',
  running: 'Running',
  strength: 'Strength',
  cycling: 'Cycling',
  swimming: 'Swimming',
  rest: 'Rest',
};

function toSnakeKey(raw: string): string {
  return raw
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[\s-]+/g, '_')
    .toLowerCase();
}

function formatReadableLabel(raw: string): string {
  const spaced = raw
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!spaced) return '';
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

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

/**
 * Flo exports legacy cycles/events from other timezones as "YYYY-MM-DD 18:30:00(.0)" or
 * "YYYY-MM-DD 19:30:00(.0)" when local midnight was converted to the export timezone.
 * Round space-separated midnight-offset timestamps (HH >= 12, MM in {00, 30}, SS == 00)
 * forward to the intended local calendar date without shifting exact daytime logs.
 */
function normalizeFloDateKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const floMidnightOffset = trimmed.match(
    /^(\d{4}-\d{2}-\d{2})\s(\d{2}):(00|30):00(?:\.0+)?$/
  );
  if (floMidnightOffset) {
    const [, datePart, hh] = floMidnightOffset;
    if (Number(hh) >= 12) {
      return addDays(datePart, 1);
    }
    return datePart;
  }
  return normalizeDateKey(trimmed);
}

function mapImportedFlow(raw: unknown, useFloScale = false): FlowIntensity {
  if (typeof raw === 'number') {
    if (useFloScale) {
      if (raw === 1) return 'light';
      if (raw === 2) return 'medium';
      if (raw === 3) return 'heavy';
      if (raw >= 4) return 'clots';
      return 'none';
    }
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

function parseJsonRecord(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string') {
    const t = raw.trim();
    if (t.startsWith('{')) {
      try {
        const parsed = JSON.parse(t) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function pushUnique(target: string[], val: string) {
  if (val && !target.includes(val)) target.push(val);
}

function ingestEventRecord(
  entry: DailyLog,
  rawCategory: unknown,
  rawSubcategory: unknown,
  props: Record<string, unknown>,
  rawValue: unknown,
  customBuckets: {
    symptoms: Set<string>;
    moods: Set<string>;
    triggers: Set<string>;
    activities: Set<string>;
  }
) {
  const cat = String(rawCategory ?? '').toLowerCase();
  const subRaw = String(rawSubcategory ?? '');
  const subKey = toSnakeKey(subRaw);

  if (cat.includes('symptom')) {
    const mapped =
      SYMPTOM_MAP[subKey] ??
      SYMPTOM_MAP[subKey === 'abdominal_pain' ? 'abdominal_pain' : ''] ??
      formatReadableLabel(subRaw);
    if (mapped) {
      pushUnique(entry.symptoms, mapped);
      if (!(SYMPTOM_OPTIONS as readonly string[]).includes(mapped)) {
        customBuckets.symptoms.add(mapped);
      }
    }
  } else if (cat.includes('mood')) {
    const mapped = MOOD_MAP[subKey] ?? formatReadableLabel(subRaw);
    if (mapped) {
      pushUnique(entry.moods, mapped);
      if (!(MOOD_OPTIONS as readonly string[]).includes(mapped)) {
        customBuckets.moods.add(mapped);
      }
    }
  } else if (cat.includes('disturber') || cat.includes('trigger')) {
    const mapped = TRIGGER_MAP[subKey] ?? formatReadableLabel(subRaw);
    if (mapped) {
      entry.triggers = entry.triggers ?? [];
      pushUnique(entry.triggers, mapped);
      if (!(TRIGGER_OPTIONS as readonly string[]).includes(mapped)) {
        customBuckets.triggers.add(mapped);
      }
    }
  } else if (cat.includes('sport') || cat.includes('activity') || cat.includes('exercise')) {
    const mapped = ACTIVITY_MAP[subKey] ?? formatReadableLabel(subRaw);
    if (mapped) {
      entry.activities = entry.activities ?? [];
      pushUnique(entry.activities, mapped);
      if (!(ACTIVITY_OPTIONS as readonly string[]).includes(mapped)) {
        customBuckets.activities.add(mapped);
      }
    }
  } else if (cat.includes('menstru') || cat === 'period') {
    const flow = mapImportedFlow(subKey || props.value);
    if (flow !== 'none') entry.flow = flow;
  } else if (cat.includes('fluid') || cat.includes('mucus') || cat.includes('discharge')) {
    if (subKey === 'spotting') {
      if (entry.flow === 'none') entry.flow = 'spotting';
    } else {
      const d = mapImportedDischarge(subKey);
      if (d !== 'none') entry.discharge = d;
    }
  } else if (cat.includes('bbt') || cat.includes('temperature')) {
    const val = Number(props.value ?? rawValue);
    if (val >= 34 && val <= 42) entry.bbtCelsius = Number(val.toFixed(2));
    else if (val >= 93 && val <= 108) entry.bbtCelsius = Number((((val - 32) * 5) / 9).toFixed(2));
  } else if (cat.includes('weight')) {
    const val = Number(props.value ?? rawValue);
    if (val >= 25 && val <= 250) entry.weightKg = Number(val.toFixed(1));
  } else if (cat.includes('water')) {
    const vol = Number(props.volume ?? props.litres ?? props.liters);
    const rawNumeric = Number(props.value ?? rawValue);
    if (Number.isFinite(vol) && vol > 0 && vol <= 15) {
      entry.waterLitres = Number(vol.toFixed(2));
    } else if (Number.isFinite(rawNumeric) && rawNumeric > 0) {
      if (rawNumeric <= 15) {
        entry.waterLitres = Number(rawNumeric.toFixed(2));
      } else if (rawNumeric <= 40) {
        entry.waterLitres = Number((rawNumeric * 0.25).toFixed(2));
      }
    }
  } else if (cat.includes('sleep')) {
    const val = Number(props.value ?? rawValue);
    if (val > 0 && val <= 24) entry.sleepHours = Number(val.toFixed(1));
  } else if (cat.includes('ovul')) {
    if (subKey.includes('pos')) entry.ovulationTest = 'positive';
    else if (subKey.includes('neg')) entry.ovulationTest = 'negative';
  } else if (cat.includes('preg')) {
    if (subKey.includes('faint')) entry.pregnancyTest = 'faint';
    else if (subKey.includes('pos')) entry.pregnancyTest = 'positive';
    else if (subKey.includes('neg')) entry.pregnancyTest = 'negative';
  } else if (cat.includes('sex')) {
    if (subKey.includes('unprotect')) entry.sex = 'unprotected';
    else if (subKey.includes('protect')) entry.sex = 'protected';
    else if (subKey.includes('low')) entry.sex = 'low_drive';
    else if (subKey.includes('high')) entry.sex = 'high_drive';
  }
}

function ingestCycleExportObject(
  root: Record<string, unknown>,
  logMap: Map<string, DailyLog>,
  settingsPatch: Partial<UserSettings>,
  customBuckets: {
    symptoms: Set<string>;
    moods: Set<string>;
    triggers: Set<string>;
    activities: Set<string>;
  }
) {
  const opCandidate = root.operationalData ?? root.operational_data;
  const op =
    opCandidate && typeof opCandidate === 'object'
      ? (opCandidate as Record<string, unknown>)
      : root;
  const isFloCamelSchema = Boolean(root.operationalData || root.pointEventsManualData);

  // Preferences (object or Flo array with stringified JSON)
  const prefsRaw = op.preferences ?? root.preferences;
  const prefRow = Array.isArray(prefsRaw)
    ? (prefsRaw[0] as Record<string, unknown> | undefined)
    : (prefsRaw as Record<string, unknown> | undefined);
  if (prefRow && typeof prefRow === 'object') {
    const nestedPrefs = parseJsonRecord(prefRow.preferences) ?? prefRow;
    const cycleLen = Number(nestedPrefs.cycle_length ?? nestedPrefs.default_cycle_length);
    const periodLen = Number(nestedPrefs.period_length ?? nestedPrefs.default_period_length);
    if (cycleLen >= 18 && cycleLen <= 60) settingsPatch.defaultCycleLength = Math.round(cycleLen);
    if (periodLen >= 1 && periodLen <= 12) settingsPatch.defaultPeriodLength = Math.round(periodLen);
  }

  // Profile baselines (Flo operationalData.profiles[])
  const profilesRaw = op.profiles ?? root.profiles;
  const profileRow = Array.isArray(profilesRaw)
    ? (profilesRaw[0] as Record<string, unknown> | undefined)
    : (profilesRaw as Record<string, unknown> | undefined);
  if (profileRow && typeof profileRow === 'object') {
    const birth = normalizeDateKey(profileRow.birth_date);
    if (birth) settingsPatch.birthDate = birth;

    const height = Number(profileRow.height);
    if (Number.isFinite(height) && height >= 90 && height <= 230) {
      settingsPatch.heightCm = Number(height.toFixed(1));
    }

    const weightGoal = Number(profileRow.weight_goal);
    if (Number.isFinite(weightGoal) && weightGoal >= 25 && weightGoal <= 250) {
      settingsPatch.weightGoalKg = Number(weightGoal.toFixed(1));
    }

    const sleepNorm = Number(profileRow.sleep_hours_norm);
    if (Number.isFinite(sleepNorm) && sleepNorm >= 3 && sleepNorm <= 14) {
      settingsPatch.sleepGoalHours = Number(sleepNorm.toFixed(1));
    }

    const periodEst = Number(profileRow.period_length_avg_estimation);
    if (!settingsPatch.defaultPeriodLength && periodEst >= 1 && periodEst <= 12) {
      settingsPatch.defaultPeriodLength = Math.round(periodEst);
    }

    const cycleEst = Number(profileRow.cycle_length_avg_estimation);
    if (!settingsPatch.defaultCycleLength && cycleEst >= 18 && cycleEst <= 60) {
      settingsPatch.defaultCycleLength = Math.round(cycleEst);
    }

    if (profileRow.pregnant === true) {
      settingsPatch.goal = 'track_pregnancy';
    }
  }

  // Symptom Checker background (Flo symptomCheckerData)
  const checkerRaw = root.symptomCheckerData ?? root.symptom_checker_data;
  if (checkerRaw && typeof checkerRaw === 'object') {
    const checker = checkerRaw as Record<string, unknown>;
    const signsRaw = checker.user_signs_data;
    const conditionsRaw = checker.user_conditions_data;
    const activeSigns: string[] = [];
    let latestUpdate: string | undefined;

    if (Array.isArray(signsRaw)) {
      for (const s of signsRaw) {
        if (!s || typeof s !== 'object') continue;
        const row = s as Record<string, unknown>;
        if (row.present === true && typeof row.sign === 'string' && row.sign.trim()) {
          activeSigns.push(row.sign.trim());
        }
        if (typeof row.last_update_at === 'string' && (!latestUpdate || row.last_update_at > latestUpdate)) {
          latestUpdate = row.last_update_at;
        }
      }
    }

    const conditions: HealthConditionMatch[] = [];
    if (Array.isArray(conditionsRaw)) {
      for (const c of conditionsRaw) {
        if (!c || typeof c !== 'object') continue;
        const row = c as Record<string, unknown>;
        if (typeof row.condition === 'string' && row.condition.trim()) {
          conditions.push({
            condition: row.condition.trim(),
            match: String(row.match ?? 'unknown'),
            isConfirmed: Boolean(row.is_confirmed),
          });
        }
      }
    }

    if (activeSigns.length > 0 || conditions.length > 0) {
      const assessment: HealthProfileAssessment = {
        ...(latestUpdate ? { updatedAt: latestUpdate } : {}),
        activeSigns,
        conditions,
      };
      settingsPatch.healthProfile = assessment;
    }
  }

  // 1. Cycles array
  const cyclesRaw = (op.cycles ?? root.cycles) as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(cyclesRaw)) {
    for (const c of cyclesRaw) {
      const usesFloFields = c.period_start_date !== undefined || isFloCamelSchema;
      const start = normalizeFloDateKey(
        c.period_start_local_date ?? c.period_start_date ?? c.start_date ?? c.startDate
      );
      if (!start) continue;
      const end =
        normalizeFloDateKey(
          c.period_end_local_date ?? c.period_end_date ?? c.end_date ?? c.endDate
        ) ?? addDays(start, (settingsPatch.defaultPeriodLength ?? 5) - 1);

      const intensityMap = parseJsonRecord(c.period_intensity);
      const useFloScale = usesFloFields && typeof c.period_intensity === 'string';

      let cursor = start;
      let dayOffset = 0;
      while (cursor <= end && dayOffset < 14) {
        const entry = getOrCreate(logMap, cursor);
        const rawVal = intensityMap
          ? intensityMap[String(dayOffset)] ?? intensityMap[String(dayOffset + 1)] ?? intensityMap[cursor]
          : undefined;
        const mapped = rawVal !== undefined ? mapImportedFlow(rawVal, useFloScale) : 'medium';
        if (mapped !== 'none') entry.flow = mapped;
        cursor = addDays(cursor, 1);
        dayOffset += 1;
      }

      if (c.pregnant === true) {
        const dueDate = normalizeFloDateKey(c.pregnant_due_date);
        if (dueDate) {
          settingsPatch.goal = 'track_pregnancy';
          settingsPatch.pregnancyDueDate = dueDate;
        }
      }
    }
  }

  // 2. Point events (Flo pointEventsManualData.point_events_manual_v2 OR operational_data.point_events)
  const manualSection =
    root.pointEventsManualData && typeof root.pointEventsManualData === 'object'
      ? (root.pointEventsManualData as Record<string, unknown>)
      : null;
  const eventsRaw = (manualSection?.point_events_manual_v2 ??
    op.point_events_manual_v2 ??
    op.point_events ??
    op.events ??
    root.point_events ??
    root.events) as Array<Record<string, unknown>> | undefined;

  if (Array.isArray(eventsRaw)) {
    for (const ev of eventsRaw) {
      const date = normalizeFloDateKey(ev.local_date ?? ev.date ?? ev.timestamp);
      if (!date) continue;
      const entry = getOrCreate(logMap, date);
      const props = parseJsonRecord(ev.properties) ?? {};
      ingestEventRecord(
        entry,
        ev.category,
        ev.subcategory,
        props,
        ev.value,
        customBuckets
      );
    }
  }

  // 3. Notes array (date, text / note)
  const notesRaw = (op.notes ?? root.notes) as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(notesRaw)) {
    for (const n of notesRaw) {
      const date = normalizeFloDateKey(n.local_date ?? n.date);
      const text = String(n.text ?? n.note ?? '').trim();
      if (date && text) {
        const entry = getOrCreate(logMap, date);
        entry.notes = entry.notes ? `${entry.notes}\n${text}` : text;
      }
    }
  }
}

function isFloAccountSummaryText(trimmed: string): boolean {
  return trimmed.startsWith('FLO ACCOUNT DATA SUMMARY');
}

function isFloCyclesTextSummary(trimmed: string): boolean {
  return /^cycle\s+\d+\s*\n/i.test(trimmed) && trimmed.includes('Period start date:');
}

function ingestFloCyclesTextSummary(
  rawText: string,
  logMap: Map<string, DailyLog>,
  customBuckets: {
    symptoms: Set<string>;
    moods: Set<string>;
    triggers: Set<string>;
    activities: Set<string>;
  }
) {
  const lines = rawText.split(/\r?\n/);
  let inManual = false;
  let currentStart: string | null = null;
  let currentEnd: string | null = null;
  let currentIntensities: Record<number, FlowIntensity> = {};

  const flushCycle = () => {
    if (!currentStart) return;
    const end = currentEnd ?? addDays(currentStart, 4);
    let cursor = currentStart;
    let offset = 0;
    while (cursor <= end && offset < 14) {
      const entry = getOrCreate(logMap, cursor);
      entry.flow = currentIntensities[offset] ?? 'medium';
      cursor = addDays(cursor, 1);
      offset += 1;
    }
    currentStart = null;
    currentEnd = null;
    currentIntensities = {};
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^manual events\b/i.test(line)) {
      flushCycle();
      inManual = true;
      continue;
    }

    if (!inManual) {
      if (/^cycle\s+\d+$/i.test(line) || /^-+$/.test(line)) {
        if (/^-+$/.test(line)) flushCycle();
        continue;
      }
      if (line.startsWith('Period start date:')) {
        currentStart = normalizeFloDateKey(line.replace('Period start date:', '').trim());
      } else if (line.startsWith('Period end date:')) {
        currentEnd = normalizeFloDateKey(line.replace('Period end date:', '').trim());
      } else {
        const dayMatch = line.match(/^Day\s+(\d+):\s*intensity:\s*(.+)$/i);
        if (dayMatch) {
          const idx = Number(dayMatch[1]);
          const mapped = mapImportedFlow(dayMatch[2], true);
          if (mapped !== 'none') currentIntensities[idx] = mapped;
        }
      }
    } else {
      // Example: "48 - 2020-11-07 18:30:00 - 2020-11-07 18:30:00 - HeartRate - HeartRateSeries - percentile_5=60.9"
      const m = line.match(
        /^\d+\s*-\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})\s*-\s*\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\s*-\s*([^-]+?)\s*-\s*([^-]*?)\s*-\s*(.*)$/
      );
      if (!m) continue;
      const [, dateStr, category, subcategory, kvStr] = m;
      const date = normalizeFloDateKey(dateStr);
      if (!date) continue;
      const props: Record<string, unknown> = {};
      const kvMatch = kvStr.trim().match(/^([A-Za-z0-9_]+)\s*=\s*(.+)$/);
      if (kvMatch) {
        const num = Number(kvMatch[2]);
        props[kvMatch[1]] = Number.isFinite(num) ? num : kvMatch[2];
      }
      const entry = getOrCreate(logMap, date);
      ingestEventRecord(entry, category, subcategory, props, props.value, customBuckets);
    }
  }
  flushCycle();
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
  sourceKind: 'kuhu_backup' | 'cycle_json' | 'csv' | 'apple_health_xml' | 'flo_text';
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
  patch: Partial<UserSettings> = {},
  customBuckets?: {
    symptoms: Set<string>;
    moods: Set<string>;
    triggers: Set<string>;
    activities: Set<string>;
  }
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

  const mergeCustom = (existing?: string[], incoming?: Set<string>): string[] | undefined => {
    const merged = Array.from(new Set([...(existing ?? []), ...(incoming ? Array.from(incoming) : [])]));
    return merged.length > 0 ? merged : undefined;
  };

  return {
    ...baseSettings,
    ...patch,
    customSymptoms: mergeCustom(baseSettings.customSymptoms, customBuckets?.symptoms),
    customMoods: mergeCustom(baseSettings.customMoods, customBuckets?.moods),
    customTriggers: mergeCustom(baseSettings.customTriggers, customBuckets?.triggers),
    customActivities: mergeCustom(baseSettings.customActivities, customBuckets?.activities),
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
    (trimmed.includes('<HealthData') ||
      trimmed.includes('HKCategoryTypeIdentifier') ||
      trimmed.includes('HKQuantityTypeIdentifier'))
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

  const customBuckets = {
    symptoms: new Set<string>(),
    moods: new Set<string>(),
    triggers: new Set<string>(),
    activities: new Set<string>(),
  };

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
      const normalizedLogs = b.logs.map(normalizeDailyLog);
      return {
        sourceKind: 'kuhu_backup',
        importedDays: normalizedLogs.length,
        backup: {
          version: 1,
          exportedAt: b.exportedAt ?? new Date().toISOString(),
          settings: { ...currentSettings, ...b.settings, onboardingCompleted: true },
          logs: normalizedLogs,
        },
      };
    }

    // 2. External / Flo cycle JSON export (object or array of objects)
    const logMap = new Map<string, DailyLog>();
    const settingsPatch: Partial<UserSettings> = {};
    const items = Array.isArray(parsed) ? parsed : [parsed];
    for (const item of items) {
      if (item && typeof item === 'object') {
        ingestCycleExportObject(
          item as Record<string, unknown>,
          logMap,
          settingsPatch,
          customBuckets
        );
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
        settings: deriveImportedCycleSettings(logs, currentSettings, settingsPatch, customBuckets),
        logs,
      },
    };
  }

  // 3. Flo plain-text cycles summary fallback
  if (isFloCyclesTextSummary(trimmed)) {
    const logMap = new Map<string, DailyLog>();
    ingestFloCyclesTextSummary(trimmed, logMap, customBuckets);
    const logs = Array.from(logMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    if (logs.length === 0) {
      throw new Error('No cycle dates found in that Flo summary file.');
    }
    return {
      sourceKind: 'flo_text',
      importedDays: logs.length,
      backup: {
        version: 1,
        exportedAt: new Date().toISOString(),
        settings: deriveImportedCycleSettings(logs, currentSettings, {}, customBuckets),
        logs,
      },
    };
  }

  if (isFloAccountSummaryText(trimmed)) {
    throw new Error(
      'That is the Flo account summary file. Please also include the main Flo .json file (you can select all 4 files at once).'
    );
  }

  // 4. CSV path
  const rows = parseCsvLines(trimmed);
  if (rows.length === 0) {
    throw new Error('File is empty or not a supported JSON, CSV, XML, or Flo export file.');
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
          const normalized = SYMPTOM_MAP[toSnakeKey(s)] ?? s;
          pushUnique(entry.symptoms, normalized);
        });
    }

    const moodRaw = row.mood ?? row.moods;
    if (moodRaw) {
      moodRaw
        .split(/[;|]/)
        .map((m) => m.trim())
        .filter(Boolean)
        .forEach((m) => {
          const normalized = MOOD_MAP[toSnakeKey(m)] ?? m;
          pushUnique(entry.moods, normalized);
        });
    }

    const trigRaw = row.triggers ?? row.disturbers;
    if (trigRaw) {
      entry.triggers = entry.triggers ?? [];
      trigRaw
        .split(/[;|]/)
        .map((t) => t.trim())
        .filter(Boolean)
        .forEach((t) => {
          const normalized = TRIGGER_MAP[toSnakeKey(t)] ?? t;
          pushUnique(entry.triggers!, normalized);
        });
    }

    const actRaw = row.activities ?? row.activity ?? row.sport;
    if (actRaw) {
      entry.activities = entry.activities ?? [];
      actRaw
        .split(/[;|]/)
        .map((a) => a.trim())
        .filter(Boolean)
        .forEach((a) => {
          const normalized = ACTIVITY_MAP[toSnakeKey(a)] ?? a;
          pushUnique(entry.activities!, normalized);
        });
    }

    const bbtRaw = Number(row.bbt ?? row.temperature ?? row.temp);
    if (bbtRaw >= 34 && bbtRaw <= 42) entry.bbtCelsius = Number(bbtRaw.toFixed(2));

    const weightRaw = Number(row.weight ?? row.weight_kg);
    if (weightRaw >= 25 && weightRaw <= 250) entry.weightKg = Number(weightRaw.toFixed(1));

    const waterLitresRaw = Number(row.water_litres ?? row.water_l ?? row.water);
    if (Number.isFinite(waterLitresRaw) && waterLitresRaw > 0 && waterLitresRaw <= 15) {
      entry.waterLitres = Number(waterLitresRaw.toFixed(2));
    }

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

/**
 * Multi-file entry point so users can select all Flo export files at once
 * (JSON + cycles summary .txt + account summary .txt + 0-byte notes.txt).
 * Prefers the canonical JSON file when present so cycles aren't double-counted.
 */
export function parseCycleExportFiles(
  files: Array<{ name: string; text: string }>,
  currentSettings: UserSettings = DEFAULT_SETTINGS
): CycleImportResult {
  const nonEmpty = files
    .map((f) => ({ name: f.name, trimmed: f.text.trim() }))
    .filter((f) => f.trimmed.length > 0);

  if (nonEmpty.length === 0) {
    throw new Error('All selected files are empty (for example, a 0-byte notes.txt). Please include your main Flo .json file.');
  }

  if (nonEmpty.length === 1) {
    return parseCycleExportText(nonEmpty[0].trimmed, currentSettings);
  }

  // Prefer JSON or XML files over companion .txt summary files
  const primary =
    nonEmpty.find((f) => f.trimmed.startsWith('{') || f.trimmed.startsWith('[')) ??
    nonEmpty.find((f) => f.trimmed.startsWith('<')) ??
    nonEmpty.find((f) => isFloCyclesTextSummary(f.trimmed)) ??
    nonEmpty.find((f) => !isFloAccountSummaryText(f.trimmed));

  if (!primary) {
    throw new Error(
      'Only summary or empty files were found. Please include your main Flo .json file.'
    );
  }

  return parseCycleExportText(primary.trimmed, currentSettings);
}

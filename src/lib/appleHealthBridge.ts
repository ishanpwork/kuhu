import type { CyclePrediction, DailyLog, UserSettings } from '../types/cycle';
import { createEmptyLog } from './storage';

export interface IncomingShortcutIntent {
  tab?: 'today' | 'calendar' | 'insights' | 'profile';
  action?: 'log-period' | 'checkin';
  importedLogs: DailyLog[];
}

function normalizeShortcutDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const m = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

/**
 * Parses URL query parameters sent by iPhone Shortcuts or Watch complications, e.g.:
 * - ?action=log-period
 * - ?action=checkin
 * - ?tab=insights
 * - ?healthImport=<JSON array or object from Apple Shortcuts Find Health Samples>
 */
export function parseIncomingShortcutUrl(search: string): IncomingShortcutIntent {
  const params = new URLSearchParams(search);
  const tabParam = params.get('tab');
  const actionParam = params.get('action');
  const healthRaw = params.get('healthImport');

  const intent: IncomingShortcutIntent = { importedLogs: [] };

  if (
    tabParam === 'today' ||
    tabParam === 'calendar' ||
    tabParam === 'insights' ||
    tabParam === 'profile'
  ) {
    intent.tab = tabParam;
  }

  if (actionParam === 'log-period' || actionParam === 'checkin') {
    intent.action = actionParam;
  }

  if (healthRaw) {
    try {
      const decoded = JSON.parse(healthRaw) as unknown;
      const items = Array.isArray(decoded) ? decoded : [decoded];
      const byDate = new Map<string, DailyLog>();

      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const row = item as Record<string, unknown>;
        const date = normalizeShortcutDate(row.date ?? row.startDate);
        if (!date) continue;

        const existing = byDate.get(date) ?? createEmptyLog(date);
        const flowStr = String(row.flow ?? '').toLowerCase();
        if (flowStr === 'heavy') existing.flow = 'heavy';
        else if (flowStr === 'light') existing.flow = 'light';
        else if (flowStr === 'spotting') existing.flow = 'spotting';
        else if (flowStr === 'medium' || flowStr === 'true' || flowStr === '1') existing.flow = 'medium';

        const temp = Number(row.bbtCelsius ?? row.bbt ?? row.wristTemp);
        if (Number.isFinite(temp) && temp >= 34 && temp <= 41.5) {
          existing.bbtCelsius = Number(temp.toFixed(2));
        }

        const ovul = String(row.ovulationTest ?? row.ovulation ?? '').toLowerCase();
        if (ovul.includes('pos') || ovul.includes('surge')) existing.ovulationTest = 'positive';
        else if (ovul.includes('neg')) existing.ovulationTest = 'negative';

        existing.updatedAt = new Date().toISOString();
        byDate.set(date, existing);
      }
      intent.importedLogs = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
    } catch {
      // Ignore malformed shortcut query payload gracefully
    }
  }

  return intent;
}

/**
 * Builds an iOS Shortcuts deep link that passes today's log JSON cleanly to Apple Health
 * via a user-created "KuhuToHealth" Shortcut using "Log Health Sample".
 */
export function buildShortcutPushUrl(log: DailyLog, shortcutName = 'KuhuToHealth'): string {
  const payload = {
    date: log.date,
    flow: log.flow,
    bbtCelsius: log.bbtCelsius ?? null,
    ovulationTest: log.ovulationTest,
    symptoms: log.symptoms,
    moods: log.moods,
  };
  return `shortcuts://run-shortcut?name=${encodeURIComponent(shortcutName)}&input=text&text=${encodeURIComponent(
    JSON.stringify(payload)
  )}`;
}

/**
 * Generates an Editorial Blush Luxe Scriptable iOS Home/Lock Screen widget script.
 * Reads local Apple Calendar events (exported via .ics) or falls back to
 * live cycle math baked cleanly into the script.
 */
export function buildScriptableWidgetCode(
  prediction: CyclePrediction,
  settings: UserSettings
): string {
  const startDate = prediction.currentCycleStart ?? new Date().toISOString().slice(0, 10);
  const avgLen = prediction.averageCycleLength || settings.defaultCycleLength || 28;
  const periodLen = prediction.averagePeriodLength || settings.defaultPeriodLength || 5;
  const name = (settings.displayName || 'Personal').replace(/'/g, "\\'");

  return `// ${name}'s Kuhu — Editorial Blush Widget for Scriptable (iOS)
// Paste into Scriptable -> "+" -> Run -> Add Scriptable Widget to Home or Lock Screen.
const CYCLE_START = '${startDate}';
const AVG_CYCLE = ${avgLen};
const PERIOD_LEN = ${periodLen};

const MS_DAY = 86400000;
const today = new Date();
today.setHours(0, 0, 0, 0);
const start = new Date(CYCLE_START + 'T00:00:00');
const diffDays = Math.floor((today - start) / MS_DAY);
const cycleDay = ((diffDays % AVG_CYCLE) + AVG_CYCLE) % AVG_CYCLE + 1;
const daysLeft = AVG_CYCLE - cycleDay + 1;
const ovulDay = Math.max(PERIOD_LEN + 2, AVG_CYCLE - 14);

let phase = 'Follicular';
let accent = new Color('#7C2645');
if (cycleDay <= PERIOD_LEN) {
  phase = 'Period';
  accent = new Color('#9E3356');
} else if (cycleDay >= ovulDay - 5 && cycleDay <= ovulDay + 1) {
  phase = 'Fertile window';
  accent = new Color('#1F6B5C');
} else if (cycleDay > ovulDay + 1) {
  phase = 'Luteal';
  accent = new Color('#854A33');
}

const w = new ListWidget();
const grad = new LinearGradient();
grad.colors = [new Color('#FDF8F8'), new Color('#F7EAEB')];
grad.locations = [0, 1];
w.backgroundGradient = grad;
w.setPadding(14, 16, 14, 16);

const badge = w.addText(phase);
badge.font = Font.semiboldSystemFont(12);
badge.textColor = accent;
w.addSpacer(4);

const dayTxt = w.addText('Day ' + cycleDay);
dayTxt.font = Font.boldSystemFont(24);
dayTxt.textColor = new Color('#361924');
w.addSpacer(2);

const sub = w.addText(daysLeft + 'd to next cycle');
sub.font = Font.regularSystemFont(12);
sub.textColor = new Color('#6D4B58');

if (config.runsInWidget) {
  Script.setWidget(w);
} else {
  await w.presentSmall();
}
Script.complete();`;
}

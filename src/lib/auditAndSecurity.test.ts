import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { formatDateRangeNoYear, getScrollableCalendarStrip } from './dates';
import { buildInsightTickerItems } from './copy';
import { App } from '../App';
import { CycleRing } from '../components/CycleRing';
import { KuhuAiModal } from '../components/KuhuAiModal';
import { OnboardingFlow } from '../components/OnboardingFlow';
import { RunningInsightTip } from '../components/RunningInsightTip';
import {
  buildScriptableWidgetCode,
  buildShortcutPushUrl,
  parseIncomingShortcutUrl,
} from './appleHealthBridge';
import {
  appendAndCompactAiMemory,
  assessAiInputGuardrail,
  buildDeidentifiedCycleContext,
  getGeminiProxyUrl,
  isGeminiAvailable,
  isWorkersAiModel,
  parseNaturalCheckinOffline,
  resolveGeminiModel,
  stripMarkdownForDisplay,
} from './geminiAi';
import { parseCycleExportText } from './cycleImport';
import { buildDaySummary, computePrediction } from './predictions';
import {
  buildCalendarIcs,
  buildDemoLogs,
  createEmptyAiChatMemory,
  createEmptyLog,
  DEFAULT_SETTINGS,
  hashPin,
  isLogEmpty,
  loadAiChatMemory,
  mergeImportedBackup,
  needsWeeklyBackup,
} from './storage';
import type { AppBackup } from '../types/cycle';

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((offset) => {
    const channel = parseInt(clean.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

async function parseThemesFromTokensCss(): Promise<Record<string, Record<string, string>>> {
  const fsMod = (await import(/* @vite-ignore */ 'node:' + 'fs')) as {
    readFileSync: (path: URL, encoding: 'utf8') => string;
  };
  const css = fsMod.readFileSync(new URL('../styles/tokens.css', import.meta.url), 'utf8');
  const themes: Record<string, Record<string, string>> = {};
  const blockRe = /(?::root,\s*)?\[data-theme='([a-z_]+)'\]\s*\{([\s\S]*?)\}/g;
  for (const match of css.matchAll(blockRe)) {
    const themeName = match[1];
    const vars: Record<string, string> = {};
    for (const varMatch of match[2].matchAll(/(--[a-z-]+)\s*:\s*(#[0-9a-fA-F]+)\s*;/g)) {
      vars[varMatch[1]] = varMatch[2];
    }
    themes[themeName] = vars;
  }
  return themes;
}

describe('Accessibility & Contrast Audit (tokens.css)', () => {
  it('defines all four themes with valid 6-digit hex color tokens', async () => {
    const themes = await parseThemesFromTokensCss();
    expect(Object.keys(themes).sort()).toEqual([
      'celestial',
      'minimal_chic',
      'peach_butter',
      'rose_cream',
    ]);

    for (const [themeName, vars] of Object.entries(themes)) {
      for (const [varName, hex] of Object.entries(vars)) {
        expect(hex, `${themeName} ${varName}`).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
    }
  });

  it('passes WCAG 2.1 AA (>= 4.5:1) across all text, accent, pill, hero, dock, and onboarding pairs', async () => {
    const themes = await parseThemesFromTokensCss();
    const base = themes.rose_cream;
    for (const [themeName, raw] of Object.entries(themes)) {
      const v = { ...base, ...raw };
      const pairs: Array<[string, string, string]> = [
        ['ink-primary on bg-paper', v['--ink-primary'], v['--bg-paper']],
        ['ink-primary on bg-canvas-end', v['--ink-primary'], v['--bg-canvas-end']],
        ['ink-primary on bg-surface', v['--ink-primary'], v['--bg-surface']],
        ['ink-primary on bg-muted', v['--ink-primary'], v['--bg-muted']],
        ['ink-secondary on bg-paper', v['--ink-secondary'], v['--bg-paper']],
        ['ink-secondary on bg-surface', v['--ink-secondary'], v['--bg-surface']],
        ['ink-secondary on bg-muted', v['--ink-secondary'], v['--bg-muted']],
        ['ink-muted on bg-surface', v['--ink-muted'], v['--bg-surface']],
        ['ink-muted on bg-paper', v['--ink-muted'], v['--bg-paper']],
        ['ink-muted on bg-muted', v['--ink-muted'], v['--bg-muted']],
        ['ink-on-hero on bg-hero', v['--ink-on-hero'], v['--bg-hero']],
        ['ink-on-hero-soft on bg-hero', v['--ink-on-hero-soft'], v['--bg-hero']],
        ['ink-on-hero-soft on bg-hero-soft', v['--ink-on-hero-soft'], v['--bg-hero-soft']],
        ['ink-on-celestial on bg-celestial', v['--ink-on-celestial'], v['--bg-celestial']],
        ['ink-on-celestial-soft on bg-celestial-soft', v['--ink-on-celestial-soft'], v['--bg-celestial-soft']],
        ['ink-on-celestial-soft on dock-bg', v['--ink-on-celestial-soft'], v['--dock-bg']],
        ['dock-active-ink on dock-active-bg', v['--dock-active-ink'], v['--dock-active-bg']],
        ['dock-fab-ink on dock-fab-bg', v['--dock-fab-ink'], v['--dock-fab-bg']],
        ['accent-menstrual on bg-surface', v['--accent-menstrual'], v['--bg-surface']],
        ['accent-menstrual on accent-menstrual-soft', v['--accent-menstrual'], v['--accent-menstrual-soft']],
        ['#FFFFFF on accent-menstrual', '#FFFFFF', v['--accent-menstrual']],
        ['accent-fertile on bg-surface', v['--accent-fertile'], v['--bg-surface']],
        ['accent-fertile on accent-fertile-soft', v['--accent-fertile'], v['--accent-fertile-soft']],
        ['accent-luteal on bg-surface', v['--accent-luteal'], v['--bg-surface']],
        ['accent-luteal on accent-luteal-soft', v['--accent-luteal'], v['--accent-luteal-soft']],
        ['accent-gold on bg-celestial-soft', v['--accent-gold'], v['--bg-celestial-soft']],
      ];

      for (const [label, fg, bg] of pairs) {
        const ratio = contrastRatio(fg, bg);
        expect(ratio, `${themeName}: ${label} (${fg} on ${bg})`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('Security & Input Hygiene', () => {
  it('hashes PINs with unique random salts via SHA-256 and verifies matches/mismatches', async () => {
    const first = await hashPin('1234');
    const second = await hashPin('1234');

    expect(first.salt).toHaveLength(24);
    expect(second.salt).toHaveLength(24);
    expect(first.salt).not.toBe(second.salt);
    expect(first.hash).toHaveLength(64);
    expect(first.hash).not.toBe(second.hash);

    const verifyRight = await hashPin('1234', first.salt);
    const verifyWrong = await hashPin('9999', first.salt);
    expect(verifyRight.hash).toBe(first.hash);
    expect(verifyWrong.hash).not.toBe(first.hash);
  });

  it('rejects malformed imports and ignores out-of-range biometric inputs cleanly', () => {
    expect(() => parseCycleExportText('{broken json', DEFAULT_SETTINGS)).toThrow();
    expect(() => parseCycleExportText('{"hello":"world"}', DEFAULT_SETTINGS)).toThrow();
    expect(() => parseCycleExportText('date,flow\n', DEFAULT_SETTINGS)).toThrow();

    const csv = [
      'date,flow,symptoms,mood,bbt,notes',
      '2026-10-01,medium,Cramps,Calm,99.9,<script>alert(1)</script>',
      'not-a-date,heavy,Cramps,Calm,36.5,bad',
    ].join('\n');

    const res = parseCycleExportText(csv, DEFAULT_SETTINGS);
    expect(res.importedDays).toBe(1);
    expect(res.backup.logs[0].bbtCelsius).toBeUndefined();
    expect(res.backup.logs[0].notes).toBe('<script>alert(1)</script>');
  });

  it('round-trips native AppBackup JSON preserving customization settings and logs', () => {
    const nativeBackup: AppBackup = {
      version: 1,
      exportedAt: '2026-11-15T10:00:00.000Z',
      settings: {
        ...DEFAULT_SETTINGS,
        theme: 'rose_cream',
        copyTone: 'sassy_funny',
        brandMode: 'discreet',
        customNote: 'Be gentle today',
        onboardingCompleted: true,
      },
      logs: [
        {
          ...createEmptyLog('2026-11-10'),
          flow: 'medium',
          symptoms: ['Cramps'],
          bbtCelsius: 36.4,
          pillTaken: true,
        },
      ],
    };

    const parsed = parseCycleExportText(JSON.stringify(nativeBackup), DEFAULT_SETTINGS);
    expect(parsed.sourceKind).toBe('kuhu_backup');
    expect(parsed.importedDays).toBe(1);
    expect(parsed.backup.settings.theme).toBe('rose_cream');
    expect(parsed.backup.settings.copyTone).toBe('sassy_funny');
    expect(parsed.backup.settings.brandMode).toBe('discreet');
    expect(parsed.backup.settings.customNote).toBe('Be gentle today');
    expect(parsed.backup.logs[0].pillTaken).toBe(true);
  });
});

describe('Functional Cycle Sync, Prediction & Export Integrity', () => {
  it('builds consistent cycle predictions from demo logs', () => {
    const demoLogs = buildDemoLogs();
    const prediction = computePrediction(demoLogs, DEFAULT_SETTINGS);

    expect(prediction.currentCycleDay).toBeGreaterThanOrEqual(11);
    expect(prediction.averageCycleLength).toBe(28);
    expect(prediction.averagePeriodLength).toBe(5);
    expect(prediction.isIrregular).toBe(false);
    expect(prediction.nextPeriodStart).not.toBeNull();
    expect(prediction.ovulationDate).not.toBeNull();
    expect(prediction.predictedFuturePeriods).toHaveLength(4);
  });

  it('generates standards-compliant .ics calendar export events', () => {
    const demoLogs = buildDemoLogs();
    const prediction = computePrediction(demoLogs, DEFAULT_SETTINGS);
    const ics = buildCalendarIcs(prediction);

    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('\r\nEND:VCALENDAR')).toBe(true);
    expect(ics).toContain('SUMMARY:Predicted Period (Kuhu)');
    expect(ics).toContain('SUMMARY:Estimated Ovulation Day (Kuhu)');
    expect(ics).toMatch(/DTSTART;VALUE=DATE:\d{8}/);
  });

  it('tracks log emptiness and day summary phase flags accurately', () => {
    const empty = createEmptyLog('2026-10-15');
    expect(isLogEmpty(empty)).toBe(true);
    expect(isLogEmpty({ ...empty, pillTaken: true })).toBe(false);
    expect(isLogEmpty({ ...empty, notes: 'Tea' })).toBe(false);

    const logs = [
      { ...createEmptyLog('2026-10-01'), flow: 'medium' as const },
      { ...createEmptyLog('2026-10-02'), flow: 'heavy' as const },
      { ...createEmptyLog('2026-10-03'), flow: 'light' as const },
      { ...createEmptyLog('2026-10-14'), ovulationTest: 'positive' as const },
    ];
    const prediction = computePrediction(logs, DEFAULT_SETTINGS, '2026-10-16');
    const logMap = new Map(logs.map((l) => [l.date, l]));

    const periodDay = buildDaySummary('2026-10-02', logMap, prediction);
    expect(periodDay.isLoggedPeriod).toBe(true);
    expect(periodDay.phase).toBe('menstrual');

    const ovulationDay = buildDaySummary(prediction.ovulationDate!, logMap, prediction);
    expect(ovulationDay.isOvulation).toBe(true);
    expect(ovulationDay.phase).toBe('ovulation');
  });
});

describe('Apple Health XML, Shortcuts & Watch/Widget Bridge', () => {
  it('imports Apple Health export.xml menstrual flow, Watch wrist temp (°F->°C), LH, and mucus', () => {
    const xml = `<HealthData>
      <Record type="HKCategoryTypeIdentifierMenstrualFlow" startDate="2026-10-01 08:00:00 +0530" value="HKCategoryValueMenstrualFlowHeavy"/>
      <Record type="HKCategoryTypeIdentifierIntermenstrualBleeding" startDate="2026-10-06 09:00:00 +0530" value="HKCategoryValueNotApplicable"/>
      <Record type="HKQuantityTypeIdentifierAppleSleepingWristTemperature" unit="degF" startDate="2026-10-12 06:30:00 +0530" value="98.06"/>
      <Record type="HKCategoryTypeIdentifierOvulationTestResult" startDate="2026-10-14 14:00:00 +0530" value="HKCategoryValueOvulationTestResultLuteinizingHormoneSurge"/>
      <Record type="HKCategoryTypeIdentifierCervicalMucusQuality" startDate="2026-10-14 15:00:00 +0530" value="HKCategoryValueCervicalMucusQualityEggWhite"/>
    </HealthData>`;

    const result = parseCycleExportText(xml, DEFAULT_SETTINGS);
    expect(result.sourceKind).toBe('apple_health_xml');
    expect(result.importedDays).toBe(4);
    expect(result.backup.logs.find((l) => l.date === '2026-10-01')?.flow).toBe('heavy');
    expect(result.backup.logs.find((l) => l.date === '2026-10-06')?.flow).toBe('spotting');
    expect(result.backup.logs.find((l) => l.date === '2026-10-12')?.bbtCelsius).toBe(36.7);
    const oct14 = result.backup.logs.find((l) => l.date === '2026-10-14')!;
    expect(oct14.ovulationTest).toBe('positive');
    expect(oct14.discharge).toBe('egg_white');
  });

  it('parses incoming Apple Shortcuts deep links, generates push URLs, discreet .ics, and Scriptable widgets', () => {
    const encoded = encodeURIComponent(
      JSON.stringify([{ date: '2026-12-09', flow: 'light', wristTemp: 36.68, ovulation: 'positive' }])
    );
    const intent = parseIncomingShortcutUrl(`?tab=insights&action=checkin&healthImport=${encoded}`);
    expect(intent.tab).toBe('insights');
    expect(intent.action).toBe('checkin');
    expect(intent.importedLogs).toHaveLength(1);
    expect(intent.importedLogs[0].bbtCelsius).toBe(36.68);
    expect(intent.importedLogs[0].ovulationTest).toBe('positive');

    const badIntent = parseIncomingShortcutUrl('?healthImport=not-json');
    expect(badIntent.importedLogs).toEqual([]);

    const pushUrl = buildShortcutPushUrl(intent.importedLogs[0]);
    expect(pushUrl.startsWith('shortcuts://run-shortcut?name=KuhuToHealth')).toBe(true);

    const demoLogs = buildDemoLogs();
    const prediction = computePrediction(demoLogs, DEFAULT_SETTINGS);
    const discreetIcs = buildCalendarIcs(prediction, true);
    expect(discreetIcs).toContain('SUMMARY:Red Moon');
    expect(discreetIcs).toContain('SUMMARY:Peak Bloom');

    const widgetCode = buildScriptableWidgetCode(prediction, DEFAULT_SETTINGS);
    expect(widgetCode).toContain('Editorial Blush Widget for Scriptable');
    expect(widgetCode).toContain('#7C2645');
  });

  it('enforces a strict >= 12px (0.75rem) minimum font size across app.css for iPhone 16 Pro readability', async () => {
    const fsMod = (await import(/* @vite-ignore */ 'node:' + 'fs')) as {
      readFileSync: (path: URL, encoding: 'utf8') => string;
    };
    const appCss = fsMod.readFileSync(new URL('../styles/app.css', import.meta.url), 'utf8');
    const remMatches = Array.from(appCss.matchAll(/font-size:\s*([0-9.]+)rem/g)).map((m) =>
      Number(m[1])
    );
    expect(remMatches.length).toBeGreaterThan(10);
    for (const rem of remMatches) {
      expect(rem * 16, `font-size ${rem}rem must be >= 12px`).toBeGreaterThanOrEqual(12);
    }
  });

  it('parses natural-language check-ins offline and strips PII from Gemini cycle context', () => {
    const parsed = parseNaturalCheckinOffline(
      'Mild cramps, bloated, craving chocolate, stress, walking, temp 36.68C, slept 7.5 hours, drank 1.5 L water, lh positive',
      createEmptyLog('2026-12-09')
    );
    expect(parsed.symptoms).toEqual(expect.arrayContaining(['Cramps', 'Bloating', 'Cravings']));
    expect(parsed.triggers).toEqual(expect.arrayContaining(['Stress']));
    expect(parsed.activities).toEqual(expect.arrayContaining(['Walking']));
    expect(parsed.bbtCelsius).toBe(36.68);
    expect(parsed.sleepHours).toBe(7.5);
    expect(parsed.waterLitres).toBe(1.5);
    expect(parsed.ovulationTest).toBe('positive');

    const glassParsed = parseNaturalCheckinOffline(
      '6 glasses of water',
      createEmptyLog('2026-12-10')
    );
    expect(glassParsed.waterLitres).toBe(1.5);

    const demoLogs = buildDemoLogs();
    const prediction = computePrediction(demoLogs, DEFAULT_SETTINGS);
    const ctx = buildDeidentifiedCycleContext(prediction, demoLogs, {
      ...DEFAULT_SETTINGS,
      displayName: 'SecretTestName',
    });
    expect(ctx).not.toContain('SecretTestName');
    expect(ctx).toContain('Current phase:');

    const cleaned = stripMarkdownForDisplay(
      '### Today\n**Warm tea** helps with *cramps*.\n- Sip ginger tea\n* Rest gently\n`1.5 L` water'
    );
    expect(cleaned).not.toContain('*');
    expect(cleaned).not.toContain('#');
    expect(cleaned).not.toContain('`');
    expect(cleaned).toContain('• Sip ginger tea');
    expect(cleaned).toContain('• Rest gently');
    expect(cleaned).toContain('Warm tea helps with cramps.');
  });

  it('merges late cycle JSON imports cleanly without overwriting existing Kuhu days or PIN/key settings', () => {
    const existingSettings = {
      ...DEFAULT_SETTINGS,
      pinHash: 'hash123',
      pinSalt: 'salt123',
      geminiApiKey: 'AIza-local',
      onboardingCompleted: true,
    };
    const existingLogs = [
      { ...createEmptyLog('2026-12-09'), flow: 'light' as const, symptoms: ['Cramps'] },
    ];
    const incomingBackup: AppBackup = {
      version: 1,
      exportedAt: '2026-12-09T10:00:00Z',
      settings: { ...DEFAULT_SETTINGS, defaultCycleLength: 29, onboardingCompleted: true },
      logs: [
        { ...createEmptyLog('2026-10-01'), flow: 'heavy' as const },
        { ...createEmptyLog('2026-12-09'), symptoms: ['Fatigue'], bbtCelsius: 36.6 },
      ],
    };

    const merged = mergeImportedBackup(existingLogs, existingSettings, incomingBackup);
    expect(merged.logs).toHaveLength(2);
    expect(merged.logs[0].date).toBe('2026-10-01');
    const dec9 = merged.logs.find((l) => l.date === '2026-12-09')!;
    expect(dec9.flow).toBe('light');
    expect(dec9.symptoms).toEqual(['Fatigue', 'Cramps']);
    expect(dec9.bbtCelsius).toBe(36.6);
    expect(merged.settings.pinHash).toBe('hash123');
    expect(merged.settings.geminiApiKey).toBe('AIza-local');
  });

  it('triggers weekly manual iCloud backup reminder only after 7 days and respects snooze', () => {
    const now = Date.parse('2026-12-09T12:00:00Z');
    const twoDaysAgo = Date.parse('2026-12-07T12:00:00Z');
    const eightDaysAgo = Date.parse('2026-12-01T12:00:00Z');
    const tomorrow = Date.parse('2026-12-10T12:00:00Z');

    expect(needsWeeklyBackup(0, undefined, undefined, now)).toBe(false);
    expect(needsWeeklyBackup(5, undefined, undefined, now)).toBe(true);
    expect(needsWeeklyBackup(5, new Date(twoDaysAgo).toISOString(), undefined, now)).toBe(false);
    expect(needsWeeklyBackup(5, new Date(eightDaysAgo).toISOString(), undefined, now)).toBe(true);
    expect(
      needsWeeklyBackup(
        5,
        new Date(eightDaysAgo).toISOString(),
        new Date(tomorrow).toISOString(),
        now
      )
    ).toBe(false);
  });

  it('computes predicted date window from cycle min-max range and omits years in formatted ranges', () => {
    const customSettings = {
      ...DEFAULT_SETTINGS,
      cycleLengthMin: 26,
      cycleLengthMax: 32,
      defaultCycleLength: 29,
      cycleLengthRangeConfigured: true,
    };
    const logs = [{ ...createEmptyLog('2026-12-01'), flow: 'medium' as const }];
    const pred = computePrediction(logs, customSettings, '2026-12-09');

    expect(pred.averageCycleLength).toBe(29);
    expect(pred.nextPeriodStart).toBe('2026-12-30');
    expect(pred.nextPeriodWindowMin).toBe('2026-12-27');
    expect(pred.nextPeriodWindowMax).toBe('2027-01-02');

    const sameMonth = formatDateRangeNoYear('2026-12-24', '2026-12-28');
    expect(sameMonth).not.toContain('2026');
    expect(sameMonth).toContain('24–28');

    const crossMonth = formatDateRangeNoYear('2026-12-27', '2027-01-02');
    expect(crossMonth).not.toContain('2026');
    expect(crossMonth).not.toContain('2027');
  });

  it('builds a 91-day scrollable home calendar strip centered on today and generates running insight items', () => {
    const days = getScrollableCalendarStrip('2026-12-09', 45, 45);
    expect(days).toHaveLength(91);
    expect(days[0]).toBe('2026-10-25');
    expect(days[45]).toBe('2026-12-09');
    expect(days[90]).toBe('2027-01-23');

    const logs = [
      { ...createEmptyLog('2026-12-01'), flow: 'medium' as const, symptoms: ['Cramps'], sleepHours: 5.5 },
      { ...createEmptyLog('2026-12-02'), flow: 'light' as const, symptoms: ['Cramps'], sleepHours: 6.0 },
    ];
    const pred = computePrediction(logs, DEFAULT_SETTINGS, '2026-12-09');
    const items = buildInsightTickerItems(
      pred,
      logs,
      logs[1],
      'warm_cheeky',
      'Magnesium & warm ginger tea ease today smoothly.'
    );
    expect(items[0].tag).toBe('Kuhu AI');
    expect(items.some((i) => i.id === 'sleep-tip')).toBe(true);
    expect(isGeminiAvailable(undefined)).toBe(false);
    expect(getGeminiProxyUrl()).toBe('');
    expect(isGeminiAvailable('AIza-test')).toBe(true);
  });

  it('keeps all App.tsx React hooks strictly before any early return and SSR-renders without throwing', async () => {
    const fsMod = (await import(/* @vite-ignore */ 'node:' + 'fs')) as {
      readFileSync: (path: URL, encoding: 'utf8') => string;
    };
    const appSource = fsMod.readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
    const firstReturnIdx = appSource.indexOf('if (loading)');
    expect(firstReturnIdx).toBeGreaterThan(0);
    const afterFirstReturn = appSource.slice(firstReturnIdx);
    expect(afterFirstReturn).not.toMatch(/\buse(State|Effect|Memo|Ref|Callback)\s*\(/);

    const appHtml = renderToStaticMarkup(React.createElement(App));
    expect(appHtml).toContain('Opening');

    const logs = [{ ...createEmptyLog('2026-12-01'), flow: 'medium' as const }];
    const pred = computePrediction(logs, DEFAULT_SETTINGS, '2026-12-09');
    const tickerHtml = renderToStaticMarkup(
      React.createElement(RunningInsightTip, {
        items: buildInsightTickerItems(pred, logs, undefined, 'warm_cheeky', 'Hydrate well.'),
        onOpenAi: () => {},
      })
    );
    expect(tickerHtml).toContain('Hydrate well.');

    const ringHtml = renderToStaticMarkup(
      React.createElement(CycleRing, {
        prediction: pred,
        goal: 'track_cycle',
        displayName: 'Friend',
        cycleMin: 26,
        cycleMax: 30,
        isTodayLoggedPeriod: false,
        onTogglePeriodToday: () => {},
        onOpenLogToday: () => {},
        onEditRange: () => {},
      })
    );
    expect(ringHtml).toContain('26–30d');

    const aiModalHtml = renderToStaticMarkup(
      React.createElement(KuhuAiModal, {
        dateKey: '2026-12-09',
        logs,
        prediction: pred,
        settings: DEFAULT_SETTINGS,
        onSaveLog: async () => {},
        onOpenProfile: () => {},
        onClose: () => {},
      })
    );
    expect(aiModalHtml).not.toContain('type="password"');
    expect(aiModalHtml).not.toContain('gemini-key-inline');
    // Unified single chat input works offline without two separate mode tabs
    expect(aiModalHtml).toContain('Quick-logging works offline');
    expect(aiModalHtml).not.toContain('Ask cycle coach');
    expect(aiModalHtml).not.toContain('Smart chat-to-log');
  });

  it('ships launch-ready Open Graph metadata, current Worker Gemini model, and 1-tap onboarding demo', async () => {
    const fsMod = (await import(/* @vite-ignore */ 'node:' + 'fs')) as {
      readFileSync: (path: URL, encoding: 'utf8') => string;
    };
    const indexHtml = fsMod.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    expect(indexHtml).toContain('property="og:image"');
    expect(indexHtml).toContain('name="twitter:card"');

    const workerSrc = fsMod.readFileSync(new URL('../../worker/src/index.ts', import.meta.url), 'utf8');
    expect(workerSrc).not.toContain('gemini-2.5-flash');
    expect(workerSrc).toContain('gemini-3.5-flash-lite');
    expect(workerSrc).toContain('@cf/meta/llama-4-scout-17b-16e-instruct');
    expect(workerSrc).toContain('@cf/meta/llama-guard-3-8b');

    const onboardingHtml = renderToStaticMarkup(
      React.createElement(OnboardingFlow, {
        initialSettings: DEFAULT_SETTINGS,
        onComplete: async () => {},
        onImportBackup: async () => {},
        onTryDemo: async () => {},
      })
    );
    expect(onboardingHtml).toContain('Preview with sample data');
  });

  it('supports Gemini model selection and self-compacting on-device AI chat memory', async () => {
    expect(resolveGeminiModel(undefined)).toBe('gemini-3.5-flash-lite');
    expect(resolveGeminiModel('gemini-helium')).toBe('gemini-helium');
    expect(resolveGeminiModel('gemini-3.8-flash')).toBe('gemini-3.8-flash');
    expect(resolveGeminiModel('gemini-pro-latest')).toBe('gemini-helium');
    expect(resolveGeminiModel('gemini-flash-lite-latest')).toBe('gemini-3.5-flash-lite');
    expect(resolveGeminiModel('invalid-model')).toBe('gemini-3.5-flash-lite');

    const ssrMemory = await loadAiChatMemory();
    expect(ssrMemory.messages).toEqual([]);
    expect(ssrMemory.compactedTurnCount).toBe(0);

    let mem = createEmptyAiChatMemory();
    const initialBatch = Array.from({ length: 10 }, (_, idx) => ({
      id: `m-${idx}`,
      role: (idx % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      text: `Turn ${idx} symptom and cycle insight message`,
      createdAt: '2026-04-01T10:00:00Z',
    }));

    mem = await appendAndCompactAiMemory(mem, initialBatch, { forceGemini: false });
    expect(mem.messages.length).toBe(6);
    expect(mem.compactedTurnCount).toBe(4);
    expect(mem.compactedSummary).toContain('Turn 0 symptom');
    expect(mem.messages[0]?.id).toBe('m-4');
    expect(mem.messages[5]?.id).toBe('m-9');

    mem = await appendAndCompactAiMemory(
      mem,
      [
        { id: 'm-10', role: 'user', text: 'Follow-up question 10', createdAt: '2026-04-01T10:05:00Z' },
        { id: 'm-11', role: 'assistant', text: 'Plain text reply 11', createdAt: '2026-04-01T10:05:05Z' },
        { id: 'm-12', role: 'user', text: 'Follow-up question 12', createdAt: '2026-04-01T10:06:00Z' },
      ],
      { forceGemini: false }
    );
    expect(mem.messages.length).toBe(6);
    expect(mem.compactedTurnCount).toBe(7);

    const logs = buildDemoLogs();
    const pred = computePrediction(logs, DEFAULT_SETTINGS);
    const aiWithKeyHtml = renderToStaticMarkup(
      React.createElement(KuhuAiModal, {
        dateKey: '2026-04-01',
        logs,
        prediction: pred,
        settings: { ...DEFAULT_SETTINGS, geminiApiKey: 'AIza-test-demo', geminiModel: 'gemini-helium' },
        onSaveLog: async () => {},
        onUpdateSettings: () => {},
        onClose: () => {},
      })
    );
    expect(aiWithKeyHtml).toContain('Flash-Lite 3.5');
    expect(aiWithKeyHtml).toContain('Flash 3.8');
    expect(aiWithKeyHtml).toContain('Helium');
    expect(aiWithKeyHtml).toContain('Simple conversation');

    // Open-source Workers AI models + Llama Guard 3 & deterministic clinical guardrails
    expect(resolveGeminiModel('llama-4-scout')).toBe('llama-4-scout');
    expect(resolveGeminiModel('llama-3.3-70b')).toBe('llama-3.3-70b');
    expect(isWorkersAiModel('llama-4-scout')).toBe(true);
    expect(isWorkersAiModel('gemini-3.5-flash-lite')).toBe(false);

    expect(assessAiInputGuardrail('Why am I bloated on day 15?').status).toBe('ok');
    expect(assessAiInputGuardrail('Soaking a pad every hour and feeling faint').status).toBe(
      'medical_red_flag'
    );
    expect(assessAiInputGuardrail('I feel like I might hurt myself').status).toBe('crisis');

    const aiWithWorkerHtml = renderToStaticMarkup(
      React.createElement(KuhuAiModal, {
        embedded: true,
        dateKey: '2026-04-01',
        logs,
        prediction: pred,
        settings: {
          ...DEFAULT_SETTINGS,
          aiProxyUrl: 'https://worker.example.workers.dev',
          geminiModel: 'llama-4-scout',
        },
        onSaveLog: async () => {},
        onUpdateSettings: () => {},
        onClose: () => {},
      })
    );
    expect(aiWithWorkerHtml).toContain('Llama 4 Scout');
    expect(aiWithWorkerHtml).toContain('Llama 3.3 70B');
    expect(aiWithWorkerHtml).toContain('Kuhu Chat');
    expect(aiWithWorkerHtml).toContain('chat-screen');
  });
});

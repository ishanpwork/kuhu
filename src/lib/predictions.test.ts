import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildDaySummary,
  computePrediction,
  detectBbtOvulation,
  extractCycles,
} from './predictions';
import { createEmptyLog, DEFAULT_SETTINGS } from './storage';
import { InsightsView } from '../components/InsightsView';
import { CalendarView } from '../components/CalendarView';
import { CycleRing } from '../components/CycleRing';
import type { DailyLog } from '../types/cycle';

function periodDays(start: string, len: number): DailyLog[] {
  const res: DailyLog[] = [];
  const [y, m, d] = start.split('-').map(Number);
  for (let i = 0; i < len; i += 1) {
    const dt = new Date(y, m - 1, d + i, 12, 0, 0);
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
      dt.getDate()
    ).padStart(2, '0')}`;
    res.push({ ...createEmptyLog(key), flow: 'medium' });
  }
  return res;
}

describe('Cycle & Ovulation Prediction Engine', () => {
  it('extracts separate cycles and calculates lengths accurately', () => {
    const logs = [
      ...periodDays('2026-09-01', 5),
      ...periodDays('2026-09-30', 4), // 29-day cycle
      ...periodDays('2026-10-28', 5), // 28-day cycle
    ];
    const cycles = extractCycles(logs);
    expect(cycles).toHaveLength(3);
    expect(cycles[0].cycleLength).toBe(29);
    expect(cycles[0].periodLength).toBe(5);
    expect(cycles[1].cycleLength).toBe(28);
    expect(cycles[1].periodLength).toBe(4);
    expect(cycles[2].cycleLength).toBeNull();
  });

  it('predicts next period and ovulation from weighted average', () => {
    const logs = [
      ...periodDays('2026-09-01', 5),
      ...periodDays('2026-09-30', 5), // 29 days
      ...periodDays('2026-10-28', 5), // 28 days
    ];
    const pred = computePrediction(logs, DEFAULT_SETTINGS, '2026-11-05');
    expect(pred.currentCycleDay).toBe(9);
    expect(pred.averageCycleLength).toBe(28); // (29*1 + 28*2)/3 = 28.33 -> 28
    expect(pred.nextPeriodStart).toBe('2026-11-25');
    expect(pred.ovulationDate).toBe('2026-11-11'); // 28 - 14 = day 15 -> Nov 11
    expect(pred.ovulationConfirmedBy).toBe('estimate');
  });

  it('overrides ovulation date when positive LH test is logged', () => {
    const logs = [
      ...periodDays('2026-10-28', 5),
      { ...createEmptyLog('2026-11-09'), ovulationTest: 'positive' as const },
    ];
    const pred = computePrediction(logs, DEFAULT_SETTINGS, '2026-11-10');
    expect(pred.ovulationConfirmedBy).toBe('lh_test');
    expect(pred.ovulationDate).toBe('2026-11-10');
    expect(pred.nextPeriodStart).toBe('2026-11-24');
  });

  it('detects BBT 3-over-6 thermal shift', () => {
    const logs: DailyLog[] = [];
    for (let day = 1; day <= 12; day += 1) {
      const key = `2026-11-${String(day).padStart(2, '0')}`;
      logs.push({
        ...createEmptyLog(key),
        flow: day <= 4 ? 'medium' : 'none',
        bbtCelsius: day >= 10 ? 36.65 : 36.25,
      });
    }
    const shiftDay = detectBbtOvulation(logs, '2026-11-01');
    expect(shiftDay).toBe('2026-11-09');

    const pred = computePrediction(logs, DEFAULT_SETTINGS, '2026-11-12');
    expect(pred.ovulationConfirmedBy).toBe('bbt_shift');
    expect(pred.ovulationDate).toBe('2026-11-09');
  });

  it('computes pregnancy week and day in pregnancy mode', () => {
    const pred = computePrediction(
      [],
      { ...DEFAULT_SETTINGS, goal: 'track_pregnancy', pregnancyDueDate: '2027-06-01' },
      '2026-12-09'
    );
    expect(pred.currentPhase).toBe('pregnancy');
    expect(pred.pregnancyWeek).toBeGreaterThan(10);
    expect(pred.pregnancyWeek).toBeLessThan(25);
  });

  it('auto-marks remaining period days ahead when Day 1 is logged without collapsing averagePeriodLength', () => {
    const logs = [{ ...createEmptyLog('2026-12-01'), flow: 'medium' as const }];
    const pred = computePrediction(logs, DEFAULT_SETTINGS, '2026-12-02');
    const logMap = new Map(logs.map((l) => [l.date, l]));

    expect(pred.averagePeriodLength).toBe(5);
    expect(pred.currentPhase).toBe('menstrual');
    expect(pred.currentPeriodDuration).toBe(2);
    expect(pred.currentPeriodExpectedDuration).toBe(5);
    expect(pred.predictedCurrentPeriod).toEqual({ start: '2026-12-01', end: '2026-12-05' });

    const day1 = buildDaySummary('2026-12-01', logMap, pred, '2026-12-02');
    expect(day1.isLoggedPeriod).toBe(true);
    expect(day1.isPredictedPeriod).toBe(false);

    // On Day 2 (referenceDate = 2026-12-02), flow is auto-running so Day 2 is active/solid
    // without requiring the user to re-log flow, while Days 3-5 ahead are red circles.
    const day2 = buildDaySummary('2026-12-02', logMap, pred, '2026-12-02');
    expect(day2.isLoggedPeriod).toBe(true);
    expect(day2.isPredictedPeriod).toBe(false);
    expect(day2.phase).toBe('menstrual');

    for (const d of ['2026-12-03', '2026-12-04', '2026-12-05']) {
      const s = buildDaySummary(d, logMap, pred, '2026-12-02');
      expect(s.isLoggedPeriod).toBe(false);
      expect(s.isPredictedPeriod).toBe(true);
      expect(s.phase).toBe('menstrual');
    }

    const day6 = buildDaySummary('2026-12-06', logMap, pred, '2026-12-02');
    expect(day6.isPredictedPeriod).toBe(false);
    expect(day6.phase).toBe('follicular');
  });

  it('stops predicted period days ahead when period is ended early', () => {
    const logs = [
      { ...createEmptyLog('2026-12-01'), flow: 'medium' as const },
      { ...createEmptyLog('2026-12-02'), flow: 'heavy' as const },
      { ...createEmptyLog('2026-12-03'), flow: 'light' as const },
    ];
    const settings = {
      ...DEFAULT_SETTINGS,
      periodEndedDates: { '2026-12-01': '2026-12-03' },
    };
    const pred = computePrediction(logs, settings, '2026-12-04');
    const logMap = new Map(logs.map((l) => [l.date, l]));

    expect(pred.currentPeriodDuration).toBe(3);
    expect(pred.currentPeriodExpectedDuration).toBe(3);
    expect(buildDaySummary('2026-12-04', logMap, pred, '2026-12-04').isPredictedPeriod).toBe(false);
  });

  it('detects delayed periods, computes historical cycle phases, and anchors prediction from new logged date', () => {
    const logs = [
      ...periodDays('2026-09-01', 2),
      ...periodDays('2026-09-04', 2), // 1-day pause within same period -> should merge
      ...periodDays('2026-09-29', 4), // 28-day cycle
    ];
    const cycles = extractCycles(logs);
    expect(cycles).toHaveLength(2);
    expect(cycles[0].cycleLength).toBe(28);

    const pred = computePrediction(logs, DEFAULT_SETTINGS, '2026-10-30');
    const logMap = new Map(logs.map((l) => [l.date, l]));

    // 28d cycle from Sep 29 -> expected Oct 27 -> Oct 30 is 3d late
    expect(pred.isPeriodDelayed).toBe(true);
    expect(pred.daysLate).toBe(3);
    expect(pred.daysUntilNextPeriod).toBe(-3);
    expect(pred.previousCycle?.cycleLength).toBe(28);
    expect(buildDaySummary('2026-10-29', logMap, pred, '2026-10-30').isDelayedPeriod).toBe(true);
    // Delayed period should NOT falsely push a 5-day red predicted window onto tomorrow
    expect(buildDaySummary('2026-10-31', logMap, pred, '2026-10-30').isPredictedPeriod).toBe(false);

    // Historical cycle day & fertile window from first cycle
    const histDay = buildDaySummary('2026-09-15', logMap, pred, '2026-10-30');
    expect(histDay.cycleDay).toBe(15);
    expect(histDay.isOvulation).toBe(true);
  });

  it('supports long cycles in perimenopause mode and hides fertile markers when configured', () => {
    const logs = [
      ...periodDays('2026-07-01', 4),
      ...periodDays('2026-09-19', 4), // 80-day cycle
    ];
    const pred = computePrediction(
      logs,
      { ...DEFAULT_SETTINGS, goal: 'perimenopause', hideFertilePredictions: true },
      '2026-10-05'
    );
    expect(pred.averageCycleLength).toBe(80);
    expect(pred.ovulationDate).toBeNull();
    expect(pred.fertileStart).toBeNull();
  });

  it('renders InsightsView with current period duration, cycle duration, and CalendarView circles', () => {
    const logs = [
      ...periodDays('2026-10-01', 5),
      ...periodDays('2026-10-29', 4),
      { ...createEmptyLog('2026-11-26'), flow: 'medium' as const, sleepHours: 7.5, pillTaken: true },
    ];
    const pred = computePrediction(logs, DEFAULT_SETTINGS, '2026-11-27');
    const insightsHtml = renderToStaticMarkup(
      React.createElement(InsightsView, {
        logs,
        prediction: pred,
        goal: 'track_cycle',
      })
    );
    expect(insightsHtml).toContain('Current cycle');
    expect(insightsHtml).toContain('Current period');
    expect(insightsHtml).toContain('Previous cycle');
    expect(insightsHtml).toContain('Informed by 2 completed cycles');
    expect(insightsHtml).not.toContain('Duration trends');

    const calHtml = renderToStaticMarkup(
      React.createElement(CalendarView, {
        logMap: new Map(logs.map((l) => [l.date, l])),
        prediction: pred,
        selectedDate: "2026-03-15",
        onSelectToday: () => {},
        onOpenSymptoms: () => {},
        onOpenVitals: () => {},
        onSelectDate: () => {},
        onTogglePeriodDate: () => {},
      })
    );
    expect(calHtml).toContain('cal-day-num');
    expect(calHtml).toContain('cal-title-btn');
    expect(calHtml).toContain('cal-swipe-stage');
  });

  it('tightens prediction window to logged cycle data instead of persisting wide onboarding range', () => {
    const logs = [
      ...periodDays('2026-09-01', 4),
      ...periodDays('2026-09-29', 4), // 28d
      ...periodDays('2026-10-27', 4), // 28d
    ];
    const wideSettings = {
      ...DEFAULT_SETTINGS,
      cycleLengthMin: 22,
      cycleLengthMax: 34,
      defaultCycleLength: 28,
      cycleLengthRangeConfigured: true,
    };
    const pred = computePrediction(logs, wideSettings, '2026-11-05');
    expect(pred.nextPeriodStart).toBe('2026-11-24');
    // stdDev is 0 -> tightens to ±1d rather than persisting ±6d onboarding range
    expect(pred.nextPeriodWindowMin).toBe('2026-11-23');
    expect(pred.nextPeriodWindowMax).toBe('2026-11-25');

    // Predicted period dates work across any future month swiped to (e.g. 6 cycles ahead)
    const logMap = new Map(logs.map((l) => [l.date, l]));
    const sixCyclesAheadStart = '2027-05-11'; // 2026-11-24 + 6*28 = 168d -> 2027-05-11
    expect(buildDaySummary(sixCyclesAheadStart, logMap, pred, '2026-11-05').isPredictedPeriod).toBe(true);
    expect(buildDaySummary('2027-05-14', logMap, pred, '2026-11-05').isPredictedPeriod).toBe(true);
    expect(buildDaySummary('2027-05-15', logMap, pred, '2026-11-05').isPredictedPeriod).toBe(false);
  });
});

describe('Shreeya’s cycle dashboard feedback', () => {
  const flow = (date: string) => ({ ...createEmptyLog(date), flow: 'medium' as const });

  it('counts from Day 1 across month and year boundaries, then resets only on a logged period start', () => {
    const logs = [flow('2026-12-30'), flow('2026-12-31'), flow('2027-01-01')];
    expect(computePrediction(logs, DEFAULT_SETTINGS, '2026-12-30').currentCycleDay).toBe(1);
    expect(computePrediction(logs, DEFAULT_SETTINGS, '2026-12-31').currentCycleDay).toBe(2);
    expect(computePrediction(logs, DEFAULT_SETTINGS, '2027-01-01').currentCycleDay).toBe(3);
    expect(computePrediction(logs, DEFAULT_SETTINGS, '2027-02-02').currentCycleDay).toBe(35);
    const newLogs = [...logs, flow('2027-02-02'), flow('2027-02-03')];
    expect(computePrediction(newLogs, DEFAULT_SETTINGS, '2027-02-02').currentCycleDay).toBe(1);
    expect(computePrediction(newLogs, DEFAULT_SETTINGS, '2027-02-03').currentCycleDay).toBe(2);
  });

  it('does not let future/imported logs or spot-only dates reset today', () => {
    const logs = [
      flow('2026-12-01'),
      { ...createEmptyLog('2026-12-20'), flow: 'spotting' as const },
      flow('2027-01-01'),
    ];
    const prediction = computePrediction(logs, DEFAULT_SETTINGS, '2026-12-24');
    expect(prediction.currentCycleStart).toBe('2026-12-01');
    expect(prediction.currentCycleDay).toBe(24);
    expect(computePrediction([flow('2027-01-01')], DEFAULT_SETTINGS, '2026-12-24').currentCycleDay).toBeNull();
  });

  it('respects explicit end before a newly logged period, even with a short gap', () => {
    const logs = [flow('2026-12-01'), flow('2026-12-02'), flow('2026-12-04')];
    const settings = { ...DEFAULT_SETTINGS, periodEndedDates: {'2026-12-01': '2026-12-02'} };
    const pred = computePrediction(logs, settings, '2026-12-04');
    expect(pred.currentCycleStart).toBe('2026-12-04');
    expect(pred.currentCycleDay).toBe(1);
    const removed = computePrediction(logs.filter(l=>l.date !== '2026-12-04'), settings, '2026-12-04');
    expect(removed.currentCycleStart).toBe('2026-12-01');
    expect(removed.currentCycleDay).toBe(4);
  });

  it('uses biological phase names, while preserving separate estimated fertile-window flags', () => {
    const logs = periodDays('2026-12-01', 5);
    const logMap = new Map(logs.map(l=>[l.date,l]));
    const early = computePrediction(logs, DEFAULT_SETTINGS, '2026-12-12');
    expect(early.currentPhase).toBe('follicular');
    expect(buildDaySummary('2026-12-12', logMap, early, '2026-12-12').isFertile).toBe(true);
    expect(computePrediction(logs, DEFAULT_SETTINGS, '2026-12-15').currentPhase).toBe('ovulation');
    expect(computePrediction(logs, DEFAULT_SETTINGS, '2026-12-16').currentPhase).toBe('luteal');
    const late = computePrediction(logs, DEFAULT_SETTINGS, '2027-01-01');
    expect(late.currentPhase).toBeNull();
    expect(computePrediction(logs, {...DEFAULT_SETTINGS, hideFertilePredictions:true}, '2026-12-14').currentPhase).toBeNull();
    expect(early.currentCycleDay).toBe(12);
  });

  it('renders cycle day, distinct actions and an estimate-based phase without decorative trend or a fertile badge', () => {
    const logs = periodDays('2026-12-01', 5);
    const prediction = computePrediction(logs, DEFAULT_SETTINGS, '2026-12-12');
    const html = renderToStaticMarkup(React.createElement(CycleRing, {
      prediction, goal: 'track_cycle', isTodayLoggedPeriod: false,
      onTogglePeriodToday: () => {}, onOpenLogToday: () => {},
    }));
    expect(html).toContain('Day 12');
    expect(html).toContain('Follicular phase');
    expect(html).toContain('Log period');
    expect(html).toContain('Symptoms');
    expect(html).not.toContain('silk-wave');
    expect(html).not.toContain('Check-in');
    expect(html).not.toContain('>Fertile<');
  });
});

it('does not end a new period prematurely based on one unusually short recorded period', () => {
  const logs = [
    { ...createEmptyLog('2026-12-24'), flow: 'medium' as const },
    { ...createEmptyLog('2027-01-22'), flow: 'medium' as const },
  ];
  const settings = { ...DEFAULT_SETTINGS, periodEndedDates: { '2026-12-24': '2026-12-24' } };
  const prediction = computePrediction(logs, settings, '2027-01-23');
  expect(prediction.currentCycleStart).toBe('2027-01-22');
  expect(prediction.currentCycleDay).toBe(2);
  expect(prediction.currentPhase).toBe('menstrual');
  expect(prediction.currentPeriodExpectedDuration).toBe(DEFAULT_SETTINGS.defaultPeriodLength);
});

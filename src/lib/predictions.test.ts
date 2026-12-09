import { describe, expect, it } from 'vitest';
import { computePrediction, detectBbtOvulation, extractCycles } from './predictions';
import { createEmptyLog, DEFAULT_SETTINGS } from './storage';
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
});

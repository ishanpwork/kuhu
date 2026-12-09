import { addDays, diffDays, todayKey } from './dates';
import type {
  CyclePhase,
  CyclePrediction,
  CycleSpan,
  DailyLog,
  DaySummary,
  FlowIntensity,
  UserSettings,
} from '../types/cycle';

const BLEEDING_FLOWS = new Set<FlowIntensity>(['light', 'medium', 'heavy', 'clots']);

export function isPeriodFlow(flow: FlowIntensity): boolean {
  return BLEEDING_FLOWS.has(flow);
}

/**
 * Group contiguous (or max 1-day gap) period logs into CycleSpans sorted chronologically.
 */
export function extractCycles(logs: DailyLog[]): CycleSpan[] {
  const periodDates = logs
    .filter((l) => isPeriodFlow(l.flow))
    .map((l) => l.date)
    .sort();

  if (periodDates.length === 0) return [];

  const spans: Array<{ start: string; end: string; count: number }> = [];
  let currentStart = periodDates[0];
  let currentEnd = periodDates[0];
  let dayCount = 1;

  for (let i = 1; i < periodDates.length; i += 1) {
    const d = periodDates[i];
    const gap = diffDays(currentEnd, d);
    // Allow up to a 1-day gap inside the same menstrual period; >= 3 days starts a new cycle.
    if (gap <= 2) {
      currentEnd = d;
      dayCount += 1;
    } else {
      spans.push({ start: currentStart, end: currentEnd, count: dayCount });
      currentStart = d;
      currentEnd = d;
      dayCount = 1;
    }
  }
  spans.push({ start: currentStart, end: currentEnd, count: dayCount });

  return spans.map((span, idx) => {
    const next = spans[idx + 1];
    const cycleLength = next ? diffDays(span.start, next.start) : null;
    const periodLength = Math.max(1, diffDays(span.start, span.end) + 1);
    return {
      id: span.start,
      startDate: span.start,
      periodEndDate: span.end,
      cycleLength,
      periodLength,
    };
  });
}

/**
 * Detect a BBT 3-over-6 thermal shift in the current cycle:
 * 3 consecutive days >= (max of prior 6 days + 0.2 C), returning the last low-temp day (ovulation).
 */
export function detectBbtOvulation(logs: DailyLog[], cycleStart: string): string | null {
  const cycleLogs = logs
    .filter((l) => l.date >= cycleStart && typeof l.bbtCelsius === 'number')
    .sort((a, b) => a.date.localeCompare(b.date));

  if (cycleLogs.length < 9) return null;

  for (let i = 6; i <= cycleLogs.length - 3; i += 1) {
    const baseline = cycleLogs.slice(i - 6, i).map((l) => l.bbtCelsius as number);
    const coverline = Math.max(...baseline);
    const nextThree = cycleLogs.slice(i, i + 3);
    const daySpan = diffDays(cycleLogs[i - 1].date, nextThree[2].date);
    if (daySpan <= 4 && nextThree.every((l) => (l.bbtCelsius as number) >= coverline + 0.2)) {
      return cycleLogs[i - 1].date;
    }
  }
  return null;
}

function weightedAverage(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  let totalWeight = 0;
  let weightedSum = 0;
  values.forEach((v, idx) => {
    const w = idx + 1; // linear recency weighting
    weightedSum += v * w;
    totalWeight += w;
  });
  return Math.round(weightedSum / totalWeight);
}

function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  return Math.round(Math.sqrt(variance) * 10) / 10;
}

export function computePrediction(
  logs: DailyLog[],
  settings: UserSettings,
  referenceDate: string = todayKey()
): CyclePrediction {
  const cycles = extractCycles(logs);

  const validCycleLengths = cycles
    .map((c) => c.cycleLength)
    .filter((len): len is number => len !== null && len >= 18 && len <= 60)
    .slice(-12);

  const validPeriodLengths = cycles
    .map((c) => c.periodLength)
    .filter((len) => len >= 1 && len <= 12)
    .slice(-12);

  const configuredMin = settings.cycleLengthMin ?? settings.defaultCycleLength;
  const configuredMax = settings.cycleLengthMax ?? settings.defaultCycleLength;
  const fallbackCycleMid = Math.round((configuredMin + configuredMax) / 2);

  const averageCycleLength = weightedAverage(validCycleLengths, fallbackCycleMid);
  const averagePeriodLength = weightedAverage(validPeriodLengths, settings.defaultPeriodLength);
  const cycleLengthStdDev = stdDev(validCycleLengths);
  const isIrregular = cycleLengthStdDev >= 4 || (validCycleLengths.length >= 2 && Math.max(...validCycleLengths) - Math.min(...validCycleLengths) >= 8);

  if (settings.goal === 'track_pregnancy' && settings.pregnancyDueDate) {
    const startEst = addDays(settings.pregnancyDueDate, -280);
    const daysPregnant = Math.max(0, diffDays(startEst, referenceDate));
    return {
      currentCycleStart: startEst,
      currentCycleDay: daysPregnant + 1,
      currentPhase: 'pregnancy',
      averageCycleLength,
      cycleLengthStdDev,
      averagePeriodLength,
      isIrregular,
      nextPeriodStart: null,
      nextPeriodEnd: null,
      nextPeriodWindowMin: null,
      nextPeriodWindowMax: null,
      daysUntilNextPeriod: null,
      ovulationDate: null,
      ovulationConfirmedBy: 'estimate',
      fertileStart: null,
      fertileEnd: null,
      daysUntilOvulation: null,
      predictedFuturePeriods: [],
      pregnancyWeek: Math.min(42, Math.floor(daysPregnant / 7)),
      pregnancyDay: daysPregnant % 7,
    };
  }

  const latestCycle = cycles[cycles.length - 1] ?? null;
  if (!latestCycle) {
    return {
      currentCycleStart: null,
      currentCycleDay: null,
      currentPhase: null,
      averageCycleLength,
      cycleLengthStdDev,
      averagePeriodLength,
      isIrregular: false,
      nextPeriodStart: null,
      nextPeriodEnd: null,
      nextPeriodWindowMin: null,
      nextPeriodWindowMax: null,
      daysUntilNextPeriod: null,
      ovulationDate: null,
      ovulationConfirmedBy: 'estimate',
      fertileStart: null,
      fertileEnd: null,
      daysUntilOvulation: null,
      predictedFuturePeriods: [],
    };
  }

  const currentCycleStart = latestCycle.startDate;
  const currentCycleDay = Math.max(1, diffDays(currentCycleStart, referenceDate) + 1);

  // Baseline predicted next period
  let nextPeriodStart = addDays(currentCycleStart, averageCycleLength);

  // Check for BBT shift or positive LH test in current cycle
  const bbtOvulation = detectBbtOvulation(logs, currentCycleStart);
  const lhLog = logs
    .filter((l) => l.date >= currentCycleStart && l.ovulationTest === 'positive')
    .sort((a, b) => a.date.localeCompare(b.date))[0];

  let ovulationDate: string;
  let ovulationConfirmedBy: CyclePrediction['ovulationConfirmedBy'] = 'estimate';

  if (bbtOvulation) {
    ovulationDate = bbtOvulation;
    ovulationConfirmedBy = 'bbt_shift';
    nextPeriodStart = addDays(ovulationDate, settings.lutealLength);
  } else if (lhLog) {
    ovulationDate = addDays(lhLog.date, 1);
    ovulationConfirmedBy = 'lh_test';
    nextPeriodStart = addDays(ovulationDate, settings.lutealLength);
  } else {
    ovulationDate = addDays(nextPeriodStart, -settings.lutealLength);
  }

  const fertileStart = addDays(ovulationDate, -5);
  const fertileEnd = addDays(ovulationDate, 1);

  // If user is late relative to prediction, keep future predictions starting from today+1
  const anchorStart = nextPeriodStart >= referenceDate ? nextPeriodStart : referenceDate;
  const nextPeriodEnd = addDays(anchorStart, averagePeriodLength - 1);
  const rangeSpread = Math.max(0, configuredMax - configuredMin);
  let nextPeriodWindowMin: string;
  let nextPeriodWindowMax: string;
  if (validCycleLengths.length === 0 && rangeSpread > 0 && ovulationConfirmedBy === 'estimate') {
    const rawMin = addDays(currentCycleStart, configuredMin);
    const rawMax = addDays(currentCycleStart, configuredMax);
    nextPeriodWindowMin = rawMin >= referenceDate ? rawMin : referenceDate;
    nextPeriodWindowMax = rawMax >= nextPeriodWindowMin ? rawMax : nextPeriodWindowMin;
  } else {
    const band = Math.max(
      1,
      Math.min(6, Math.max(Math.ceil(cycleLengthStdDev), Math.ceil(rangeSpread / 2)))
    );
    nextPeriodWindowMin = addDays(anchorStart, -band);
    nextPeriodWindowMax = addDays(anchorStart, band);
  }

  const predictedFuturePeriods: Array<{ start: string; end: string }> = [];
  for (let i = 0; i < 4; i += 1) {
    const start = addDays(anchorStart, i * averageCycleLength);
    const end = addDays(start, averagePeriodLength - 1);
    predictedFuturePeriods.push({ start, end });
  }

  let currentPhase: CyclePhase = 'follicular';
  const latestLoggedPeriodDay = isPeriodFlow(
    logs.find((l) => l.date === referenceDate)?.flow ?? 'none'
  );
  if (latestLoggedPeriodDay || referenceDate <= latestCycle.periodEndDate) {
    currentPhase = 'menstrual';
  } else if (referenceDate === ovulationDate) {
    currentPhase = 'ovulation';
  } else if (referenceDate >= fertileStart && referenceDate <= fertileEnd) {
    currentPhase = 'fertile';
  } else if (referenceDate > fertileEnd) {
    currentPhase = 'luteal';
  }

  return {
    currentCycleStart,
    currentCycleDay,
    currentPhase,
    averageCycleLength,
    cycleLengthStdDev,
    averagePeriodLength,
    isIrregular,
    nextPeriodStart: anchorStart,
    nextPeriodEnd,
    nextPeriodWindowMin,
    nextPeriodWindowMax,
    daysUntilNextPeriod: diffDays(referenceDate, anchorStart),
    ovulationDate,
    ovulationConfirmedBy,
    fertileStart,
    fertileEnd,
    daysUntilOvulation: diffDays(referenceDate, ovulationDate),
    predictedFuturePeriods,
  };
}

export function buildDaySummary(
  dateKey: string,
  logMap: Map<string, DailyLog>,
  prediction: CyclePrediction
): DaySummary {
  const log = logMap.get(dateKey);
  const isLoggedPeriod = log ? isPeriodFlow(log.flow) : false;
  const isSpotting = log ? log.flow === 'spotting' : false;

  const isPredictedPeriod =
    !isLoggedPeriod &&
    prediction.predictedFuturePeriods.some((p) => dateKey >= p.start && dateKey <= p.end);

  const isOvulation = prediction.ovulationDate === dateKey;
  const isFertile =
    Boolean(prediction.fertileStart && prediction.fertileEnd) &&
    dateKey >= (prediction.fertileStart as string) &&
    dateKey <= (prediction.fertileEnd as string);

  let phase: CyclePhase | null = null;
  if (prediction.currentPhase === 'pregnancy') {
    phase = 'pregnancy';
  } else if (isLoggedPeriod || isPredictedPeriod) {
    phase = 'menstrual';
  } else if (isOvulation) {
    phase = 'ovulation';
  } else if (isFertile) {
    phase = 'fertile';
  } else if (prediction.currentCycleStart && dateKey >= prediction.currentCycleStart) {
    if (prediction.ovulationDate && dateKey > prediction.ovulationDate) {
      phase = 'luteal';
    } else {
      phase = 'follicular';
    }
  }

  const cycleDay =
    prediction.currentCycleStart && dateKey >= prediction.currentCycleStart
      ? diffDays(prediction.currentCycleStart, dateKey) + 1
      : null;

  return {
    date: dateKey,
    hasLog: Boolean(log),
    log,
    isLoggedPeriod,
    isSpotting,
    isPredictedPeriod,
    isFertile,
    isOvulation,
    phase,
    cycleDay,
  };
}

export function computeTopSymptomsByPhase(
  logs: DailyLog[],
  prediction: CyclePrediction
): Array<{ symptom: string; count: number; topPhase: string }> {
  const counts = new Map<string, { total: number; phases: Record<string, number> }>();
  const cycles = extractCycles(logs);

  for (const log of logs) {
    if (log.symptoms.length === 0) continue;
    let phaseLabel = 'Follicular';
    if (isPeriodFlow(log.flow)) {
      phaseLabel = 'Menstrual';
    } else {
      // Find cycle containing this log
      const cycle = [...cycles].reverse().find((c) => c.startDate <= log.date);
      if (cycle) {
        const day = diffDays(cycle.startDate, log.date) + 1;
        const estLen = cycle.cycleLength ?? prediction.averageCycleLength;
        const ovulDay = Math.max(8, estLen - 14);
        if (day >= ovulDay - 5 && day <= ovulDay + 1) phaseLabel = 'Fertile';
        else if (day > ovulDay + 1) phaseLabel = 'Luteal';
      }
    }

    for (const s of log.symptoms) {
      const entry = counts.get(s) ?? { total: 0, phases: {} };
      entry.total += 1;
      entry.phases[phaseLabel] = (entry.phases[phaseLabel] ?? 0) + 1;
      counts.set(s, entry);
    }
  }

  return Array.from(counts.entries())
    .map(([symptom, data]) => {
      const topPhase =
        Object.entries(data.phases).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Follicular';
      return { symptom, count: data.total, topPhase };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);
}

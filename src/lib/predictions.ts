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
 * Group contiguous (or brief mid-period pause) period logs into CycleSpans sorted chronologically.
 */
export function extractCycles(logs: DailyLog[], periodEndedDates: Record<string, string> = {}): CycleSpan[] {
  const periodDates = [...new Set(logs
    .filter((l) => isPeriodFlow(l.flow))
    .map((l) => l.date))].sort();

  if (periodDates.length === 0) return [];

  const spans: Array<{ start: string; end: string; count: number }> = [];
  let currentStart = periodDates[0];
  let currentEnd = periodDates[0];
  let dayCount = 1;

  for (let i = 1; i < periodDates.length; i += 1) {
    const d = periodDates[i];
    const gap = diffDays(currentEnd, d);
    // Allow at most a 1-day gap inside the same menstrual bleed; >= 2 dry days starts a new logged span
    // so logging a new period a few days later anchors predictions from the new logged date.
    const explicitEnd = periodEndedDates[currentStart];
    if (gap <= 2 && (!explicitEnd || d <= explicitEnd)) {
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
  // Forecasts are never cycle anchors. Only logs on or before the local reference date
  // can establish the current cycle; imported future entries cannot reset today's counter.
  const observedLogs = logs.filter((l) => l.date <= referenceDate);
  const cycles = extractCycles(observedLogs, settings.periodEndedDates);
  const maxCycleLen = settings.goal === 'perimenopause' ? 120 : 60;

  const validCycleLengths = cycles
    .map((c) => c.cycleLength)
    .filter((len): len is number => len !== null && len >= 18 && len <= maxCycleLen)
    .slice(-12);

  // Exclude an unfinished ongoing period (e.g., user just logged Day 1 today) so it does
  // not collapse averagePeriodLength to 1d before the period finishes.
  const completedPeriodLengths = cycles
    .filter((c) => {
      if (c.cycleLength !== null) return true;
      if (settings.periodEndedDates?.[c.startDate]) return true;
      if (c.periodLength >= settings.defaultPeriodLength) return true;
      return diffDays(c.startDate, referenceDate) >= Math.max(settings.defaultPeriodLength + 2, 8);
    })
    .map((c) => {
      const explicitEnd = settings.periodEndedDates?.[c.startDate];
      if (explicitEnd && explicitEnd >= c.startDate) {
        return Math.max(c.periodLength, diffDays(c.startDate, explicitEnd) + 1);
      }
      return c.periodLength;
    })
    .filter((len) => len >= 1 && len <= 12)
    .slice(-12);

  const configuredMin = settings.cycleLengthMin ?? settings.defaultCycleLength;
  const configuredMax = settings.cycleLengthMax ?? settings.defaultCycleLength;
  const fallbackCycleMid = Math.round((configuredMin + configuredMax) / 2);

  const averageCycleLength = weightedAverage(validCycleLengths, fallbackCycleMid);
  const averagePeriodLength = weightedAverage(completedPeriodLengths, settings.defaultPeriodLength);
  const cycleLengthStdDev = stdDev(validCycleLengths);
  const isIrregular =
    cycleLengthStdDev >= 4 ||
    (validCycleLengths.length >= 2 &&
      Math.max(...validCycleLengths) - Math.min(...validCycleLengths) >= 8);

  const completedWithLength = cycles.filter((c) => c.cycleLength !== null);
  const previousCycle =
    completedWithLength.length > 0 ? completedWithLength[completedWithLength.length - 1] : null;
  const completedCycleCount = validCycleLengths.length;
  const dataSource: CyclePrediction['dataSource'] =
    completedCycleCount >= 1
      ? 'user_history'
      : cycles.length >= 1
        ? 'user_partial'
        : 'baseline';

  const latestCycle = cycles[cycles.length - 1] ?? null;

  if (settings.goal === 'track_pregnancy') {
    const dueDate =
      settings.pregnancyDueDate ||
      (latestCycle ? addDays(latestCycle.startDate, 280) : undefined);
    const startEst = dueDate ? addDays(dueDate, -280) : null;
    const daysPregnant = startEst ? Math.max(0, diffDays(startEst, referenceDate)) : null;
    return {
      currentCycleStart: startEst,
      currentCycleDay: daysPregnant !== null ? daysPregnant + 1 : null,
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
      isPeriodDelayed: false,
      daysLate: 0,
      currentPeriodDuration: null,
      currentPeriodExpectedDuration: averagePeriodLength,
      predictedCurrentPeriod: null,
      previousCycle,
      completedCycleCount,
      dataSource,
      cycleSpans: cycles,
      ovulationDate: null,
      ovulationConfirmedBy: 'estimate',
      fertileStart: null,
      fertileEnd: null,
      daysUntilOvulation: null,
      predictedFuturePeriods: [],
      pregnancyWeek: daysPregnant !== null ? Math.min(42, Math.floor(daysPregnant / 7)) : undefined,
      pregnancyDay: daysPregnant !== null ? daysPregnant % 7 : undefined,
    };
  }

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
      isPeriodDelayed: false,
      daysLate: 0,
      currentPeriodDuration: null,
      currentPeriodExpectedDuration: averagePeriodLength,
      predictedCurrentPeriod: null,
      previousCycle: null,
      completedCycleCount: 0,
      dataSource: 'baseline',
      cycleSpans: [],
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

  // Auto-mark remaining days ahead of the active period based on typical period length,
  // unless the user explicitly ended this period early.
  const explicitEndedDate = settings.periodEndedDates?.[currentCycleStart];
  // A single short or incomplete historical bleed is too little evidence to
  // shorten a newly started period. Keep the configured baseline until two
  // periods are recorded; an explicit end for this period still takes priority.
  const currentPeriodEstimate = completedPeriodLengths.length < 2
    ? Math.max(averagePeriodLength, settings.defaultPeriodLength)
    : averagePeriodLength;
  let expectedCurrentPeriodEnd = addDays(
    currentCycleStart,
    Math.max(latestCycle.periodLength, currentPeriodEstimate) - 1
  );
  if (explicitEndedDate && explicitEndedDate >= currentCycleStart) {
    expectedCurrentPeriodEnd =
      explicitEndedDate >= latestCycle.periodEndDate ? explicitEndedDate : latestCycle.periodEndDate;
  }
  const currentPeriodExpectedDuration = Math.max(
    1,
    diffDays(currentCycleStart, expectedCurrentPeriodEnd) + 1
  );
  const predictedCurrentPeriod =
    expectedCurrentPeriodEnd >= currentCycleStart
      ? { start: currentCycleStart, end: expectedCurrentPeriodEnd }
      : null;

  const isInsideExpectedPeriod =
    referenceDate >= currentCycleStart && referenceDate <= expectedCurrentPeriodEnd;
  const currentPeriodDuration = isInsideExpectedPeriod
    ? Math.max(latestCycle.periodLength, diffDays(currentCycleStart, referenceDate) + 1)
    : explicitEndedDate && explicitEndedDate >= currentCycleStart
      ? Math.max(latestCycle.periodLength, diffDays(currentCycleStart, explicitEndedDate) + 1)
      : latestCycle.periodLength;

  // Baseline predicted next period
  let rawNextPeriodStart = addDays(currentCycleStart, averageCycleLength);

  // Check for BBT shift or positive LH test in current cycle
  const bbtOvulation = detectBbtOvulation(observedLogs, currentCycleStart);
  const lhLog = observedLogs
    .filter((l) => l.date >= currentCycleStart && l.ovulationTest === 'positive')
    .sort((a, b) => a.date.localeCompare(b.date))[0];

  let ovulationDate: string | null;
  let ovulationConfirmedBy: CyclePrediction['ovulationConfirmedBy'] = 'estimate';

  if (bbtOvulation) {
    ovulationDate = bbtOvulation;
    ovulationConfirmedBy = 'bbt_shift';
    rawNextPeriodStart = addDays(ovulationDate, settings.lutealLength);
  } else if (lhLog) {
    ovulationDate = addDays(lhLog.date, 1);
    ovulationConfirmedBy = 'lh_test';
    rawNextPeriodStart = addDays(ovulationDate, settings.lutealLength);
  } else {
    ovulationDate = addDays(rawNextPeriodStart, -settings.lutealLength);
  }

  let fertileStart: string | null = addDays(ovulationDate, -5);
  let fertileEnd: string | null = addDays(ovulationDate, 1);
  if (settings.hideFertilePredictions) {
    ovulationDate = null;
    fertileStart = null;
    fertileEnd = null;
  }

  const daysUntilRawNext = diffDays(referenceDate, rawNextPeriodStart);
  const isPeriodDelayed = daysUntilRawNext < 0;
  const daysLate = isPeriodDelayed ? Math.abs(daysUntilRawNext) : 0;

  // When delayed, don't keep moving a 5-day predicted period onto tomorrow every day;
  // show the delay on overdue days and project subsequent cycles from rawNextPeriodStart.
  const nextPeriodEnd = addDays(rawNextPeriodStart, averagePeriodLength - 1);
  const rangeSpread = Math.max(0, configuredMax - configuredMin);
  let nextPeriodWindowMin: string;
  let nextPeriodWindowMax: string;
  if (validCycleLengths.length === 0 && rangeSpread > 0 && ovulationConfirmedBy === 'estimate') {
    const rawMin = addDays(currentCycleStart, configuredMin);
    const rawMax = addDays(currentCycleStart, configuredMax);
    nextPeriodWindowMin = rawMin >= referenceDate ? rawMin : referenceDate;
    nextPeriodWindowMax = rawMax >= nextPeriodWindowMin ? rawMax : nextPeriodWindowMin;
  } else {
    const band =
      validCycleLengths.length >= 1
        ? Math.max(1, Math.min(6, Math.ceil(cycleLengthStdDev)))
        : Math.max(1, Math.min(6, Math.ceil(rangeSpread / 2)));
    nextPeriodWindowMin = addDays(rawNextPeriodStart, -band);
    nextPeriodWindowMax = addDays(rawNextPeriodStart, band);
  }

  const predictedFuturePeriods: Array<{ start: string; end: string }> = [];
  const startOffset = isPeriodDelayed ? 1 : 0;
  for (let i = startOffset; i < startOffset + 4; i += 1) {
    const start = addDays(rawNextPeriodStart, i * averageCycleLength);
    const end = addDays(start, averagePeriodLength - 1);
    if (end >= referenceDate) {
      predictedFuturePeriods.push({ start, end });
    }
  }

  // Fertility is a window spanning more than one biological phase, not a phase.
  // Keep the calendar's fertile-window flags separate. All non-bleeding phases are estimates.
  let currentPhase: CyclePhase | null = null;
  const latestLoggedPeriodDay = isPeriodFlow(
    observedLogs.find((l) => l.date === referenceDate)?.flow ?? 'none'
  );
  if (latestLoggedPeriodDay || isInsideExpectedPeriod) {
    currentPhase = 'menstrual';
  } else if (!settings.hideFertilePredictions && ovulationDate && referenceDate < rawNextPeriodStart) {
    currentPhase = referenceDate === ovulationDate
      ? 'ovulation'
      : referenceDate < ovulationDate ? 'follicular' : 'luteal';
  }

  return {
    currentCycleStart,
    currentCycleDay,
    currentPhase,
    averageCycleLength,
    cycleLengthStdDev,
    averagePeriodLength,
    isIrregular,
    nextPeriodStart: rawNextPeriodStart,
    nextPeriodEnd,
    nextPeriodWindowMin,
    nextPeriodWindowMax,
    daysUntilNextPeriod: daysUntilRawNext,
    isPeriodDelayed,
    daysLate,
    currentPeriodDuration,
    currentPeriodExpectedDuration,
    predictedCurrentPeriod,
    previousCycle,
    completedCycleCount,
    dataSource,
    cycleSpans: cycles,
    ovulationDate,
    ovulationConfirmedBy,
    fertileStart,
    fertileEnd,
    daysUntilOvulation: ovulationDate ? diffDays(referenceDate, ovulationDate) : null,
    predictedFuturePeriods,
  };
}

export function buildDaySummary(
  dateKey: string,
  logMap: Map<string, DailyLog>,
  prediction: CyclePrediction,
  referenceDate: string = todayKey()
): DaySummary {
  const log = logMap.get(dateKey);
  const explicitLoggedPeriod = log ? isPeriodFlow(log.flow) : false;
  const isSpotting = log ? log.flow === 'spotting' : false;

  const inPredictedCurrent =
    Boolean(prediction.predictedCurrentPeriod) &&
    dateKey >= (prediction.predictedCurrentPeriod as { start: string; end: string }).start &&
    dateKey <= (prediction.predictedCurrentPeriod as { start: string; end: string }).end;

  // Once Day 1 is logged, flow continues automatically for elapsed days up to referenceDate
  // until the period ends (or reaches typical length); days strictly ahead (> referenceDate)
  // appear as predicted red circles.
  const isAutoRunningPeriod = !explicitLoggedPeriod && inPredictedCurrent && dateKey <= referenceDate;
  const isLoggedPeriod = explicitLoggedPeriod || isAutoRunningPeriod;

  const inPredictedFutureList = prediction.predictedFuturePeriods.some(
    (p) => dateKey >= p.start && dateKey <= p.end
  );

  // Also project predicted periods dynamically when browsing months/years ahead in CalendarView
  let inExtrapolatedFuturePeriod = false;
  let futureCycleOvulDate: string | null = null;
  if (prediction.nextPeriodStart && dateKey >= prediction.nextPeriodStart && prediction.averageCycleLength > 0) {
    const daysSinceNext = diffDays(prediction.nextPeriodStart, dateKey);
    const futureIdx = Math.floor(daysSinceNext / prediction.averageCycleLength);
    const futureCycleStart = addDays(
      prediction.nextPeriodStart,
      futureIdx * prediction.averageCycleLength
    );
    const futureCycleEnd = addDays(futureCycleStart, prediction.averagePeriodLength - 1);
    if (futureIdx >= 1 || !prediction.isPeriodDelayed) {
      inExtrapolatedFuturePeriod =
        dateKey >= futureCycleStart && dateKey <= futureCycleEnd && dateKey >= referenceDate;
    }
    if (prediction.ovulationDate !== null || prediction.fertileStart !== null) {
      futureCycleOvulDate = addDays(
        futureCycleStart,
        Math.max(8, prediction.averageCycleLength - 14)
      );
    }
  }

  const isPredictedPeriod =
    !isLoggedPeriod && (inPredictedCurrent || inPredictedFutureList || inExtrapolatedFuturePeriod);

  const isDelayedPeriod =
    !isLoggedPeriod &&
    !isPredictedPeriod &&
    prediction.isPeriodDelayed &&
    Boolean(prediction.nextPeriodStart) &&
    dateKey >= (prediction.nextPeriodStart as string) &&
    dateKey <= referenceDate;

  // Check current cycle first, then extrapolated future cycles, then historical cycles
  let isOvulation = prediction.ovulationDate === dateKey;
  let isFertile =
    Boolean(prediction.fertileStart && prediction.fertileEnd) &&
    dateKey >= (prediction.fertileStart as string) &&
    dateKey <= (prediction.fertileEnd as string);

  if (!isOvulation && !isFertile && futureCycleOvulDate) {
    const fStart = addDays(futureCycleOvulDate, -5);
    const fEnd = addDays(futureCycleOvulDate, 1);
    isOvulation = dateKey === futureCycleOvulDate;
    isFertile = dateKey >= fStart && dateKey <= fEnd;
  }

  let cycleDay: number | null = null;
  let matchingHistoricalCycle: CycleSpan | undefined;

  if (prediction.currentCycleStart && dateKey >= prediction.currentCycleStart) {
    cycleDay = diffDays(prediction.currentCycleStart, dateKey) + 1;
  } else if (prediction.cycleSpans.length > 0) {
    matchingHistoricalCycle = [...prediction.cycleSpans]
      .reverse()
      .find((c) => c.startDate <= dateKey);
    if (matchingHistoricalCycle) {
      cycleDay = diffDays(matchingHistoricalCycle.startDate, dateKey) + 1;
      if (prediction.ovulationDate !== null || prediction.fertileStart !== null) {
        const spanLen = matchingHistoricalCycle.cycleLength ?? prediction.averageCycleLength;
        const ovulDate = addDays(matchingHistoricalCycle.startDate, Math.max(8, spanLen - 14));
        const fStart = addDays(ovulDate, -5);
        const fEnd = addDays(ovulDate, 1);
        isOvulation = dateKey === ovulDate;
        isFertile = dateKey >= fStart && dateKey <= fEnd;
      }
    }
  }

  let phase: CyclePhase | null = null;
  if (prediction.currentPhase === 'pregnancy') {
    phase = 'pregnancy';
  } else if (dateKey === referenceDate) {
    phase = prediction.currentPhase;
  } else if (isLoggedPeriod || isPredictedPeriod) {
    phase = 'menstrual';
  } else if (isOvulation) {
    phase = 'ovulation';
  } else if (prediction.currentCycleStart && dateKey >= prediction.currentCycleStart) {
    const phaseOvulation = futureCycleOvulDate || prediction.ovulationDate;
    // Don't imply a phase once the next period was expected without a new logged start.
    if (phaseOvulation && (dateKey > referenceDate || !prediction.nextPeriodStart || dateKey < prediction.nextPeriodStart)) {
      phase = dateKey > phaseOvulation ? 'luteal' : 'follicular';
    }
  } else if (matchingHistoricalCycle && prediction.ovulationDate !== null) {
    const spanLen = matchingHistoricalCycle.cycleLength ?? prediction.averageCycleLength;
    const ovulDay = Math.max(8, spanLen - 14);
    phase = cycleDay !== null && cycleDay > ovulDay + 1 ? 'luteal' : 'follicular';
  }

  return {
    date: dateKey,
    hasLog: Boolean(log),
    log,
    isLoggedPeriod,
    isSpotting,
    isPredictedPeriod,
    isDelayedPeriod,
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
  const cycles = prediction.cycleSpans;

  for (const log of logs) {
    if (log.symptoms.length === 0) continue;
    let phaseLabel = 'Unknown';
    if (isPeriodFlow(log.flow)) {
      phaseLabel = 'Menstrual';
    } else {
      // Find cycle containing this log
      const cycle = [...cycles].reverse().find((c) => c.startDate <= log.date);
      if (cycle) {
        const day = diffDays(cycle.startDate, log.date) + 1;
        const estLen = cycle.cycleLength ?? prediction.averageCycleLength;
        const ovulDay = Math.max(8, estLen - 14);
        if (day === ovulDay + 1) phaseLabel = 'Ovulation (estimated)';
        else if (day > ovulDay + 1) phaseLabel = 'Luteal (estimated)';
        else phaseLabel = 'Follicular (estimated)';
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

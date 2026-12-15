import React from 'react';
import { CalendarDays, Droplets, Hourglass, Pencil, SlidersHorizontal } from 'lucide-react';
import type { CyclePrediction, UserGoal } from '../types/cycle';
import { GOAL_LABELS } from '../types/cycle';
import { formatDateRangeNoYear, formatShortDate } from '../lib/dates';
import { PhaseIcon } from './SymbolIcons';

interface CycleRingProps {
  prediction: CyclePrediction;
  goal: UserGoal;
  displayName?: string;
  cycleMin?: number;
  cycleMax?: number;
  isTodayLoggedPeriod: boolean;
  isSelectedPredictedPeriod?: boolean;
  isSelectedEndedHere?: boolean;
  selectedCycleDayOffset?: number | null;
  selectedDateLabel?: string;
  onTogglePeriodToday: () => void;
  onOpenLogToday: () => void;
  onEditRange?: () => void;
}

const PHASE_NAMES: Record<string, string> = {
  menstrual: 'Period',
  follicular: 'Follicular',
  fertile: 'Fertile',
  ovulation: 'Ovulation',
  luteal: 'Luteal',
  pregnancy: 'Pregnancy',
};

const WORD_NUMBERS: Record<number, string> = {
  1: 'one',
  2: 'two',
  3: 'three',
  4: 'four',
  5: 'five',
  6: 'six',
  7: 'seven',
  8: 'eight',
  9: 'nine',
  10: 'ten',
  11: 'eleven',
  12: 'twelve',
};

function formatEditorialDay(day: number): string {
  return WORD_NUMBERS[day] ? WORD_NUMBERS[day] : String(day);
}

function cubicPoint(
  u: number,
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  p3: [number, number]
): { x: number; y: number } {
  const m = 1 - u;
  const x =
    m * m * m * p0[0] +
    3 * m * m * u * p1[0] +
    3 * m * u * u * p2[0] +
    u * u * u * p3[0];
  const y =
    m * m * m * p0[1] +
    3 * m * m * u * p1[1] +
    3 * m * u * u * p2[1] +
    u * u * u * p3[1];
  return { x, y };
}

function getWavePearlPosition(progressRatio: number): { x: number; y: number } {
  const split = 295 / 420;
  if (progressRatio <= split) {
    const u = Math.max(0.05, Math.min(1, progressRatio / split));
    return cubicPoint(u, [0, 84], [95, 34], [185, 112], [295, 66]);
  }
  const u = Math.max(0, Math.min(0.95, (progressRatio - split) / (1 - split)));
  return cubicPoint(u, [295, 66], [352, 44], [390, 66], [420, 60]);
}

export const CycleRing: React.FC<CycleRingProps> = ({
  prediction,
  goal,
  displayName = '',
  cycleMin,
  cycleMax,
  isTodayLoggedPeriod,
  isSelectedPredictedPeriod = false,
  isSelectedEndedHere = false,
  selectedCycleDayOffset = null,
  selectedDateLabel,
  onTogglePeriodToday,
  onOpenLogToday,
  onEditRange,
}) => {
  const rawName = displayName.trim();
  const hasPersonalName = Boolean(rawName && rawName !== 'Friend');
  const totalDays = Math.max(21, prediction.averageCycleLength || 28);
  const rangeLabel =
    cycleMin && cycleMax && cycleMax > cycleMin
      ? `${cycleMin}–${cycleMax}d`
      : `${totalDays}d`;

  const currentDay = prediction.currentCycleDay ?? 1;
  const progressRatio =
    goal === 'track_pregnancy'
      ? Math.min(0.94, Math.max(0.08, (prediction.pregnancyWeek ?? 1) / 40))
      : Math.min(0.94, Math.max(0.08, ((currentDay - 1) % totalDays) / totalDays));

  const pearl = getWavePearlPosition(progressRatio);

  let headline = hasPersonalName ? `Ready,\n${rawName}.` : 'Ready to track.';
  let cornerMain = '—';
  let cornerKicker = 'Next period';
  let windowChipLabel = 'Log Day 1';

  if (goal === 'track_pregnancy' && prediction.pregnancyWeek !== undefined) {
    headline = hasPersonalName
      ? `Week ${prediction.pregnancyWeek},\n${rawName}.`
      : `Week ${prediction.pregnancyWeek}.`;
    cornerMain = `Week ${prediction.pregnancyWeek}`;
    cornerKicker = 'Pregnancy';
    windowChipLabel = `Day ${prediction.pregnancyDay ?? 0}`;
  } else if (prediction.currentCycleDay !== null) {
    headline = hasPersonalName
      ? `Day ${formatEditorialDay(prediction.currentCycleDay)},\n${rawName}.`
      : `Day ${formatEditorialDay(prediction.currentCycleDay)}.`;

    if (prediction.nextPeriodStart) {
      const exactDate = formatShortDate(prediction.nextPeriodStart);
      if (prediction.isPeriodDelayed && prediction.daysLate > 0) {
        cornerKicker = 'Expected';
        cornerMain = `${prediction.daysLate}d late`;
        windowChipLabel = `Due ${exactDate}`;
      } else {
        cornerMain = exactDate;
        cornerKicker = 'Next period';

        if (
          prediction.nextPeriodWindowMin &&
          prediction.nextPeriodWindowMax &&
          prediction.nextPeriodWindowMin !== prediction.nextPeriodWindowMax
        ) {
          windowChipLabel = formatDateRangeNoYear(
            prediction.nextPeriodWindowMin,
            prediction.nextPeriodWindowMax
          );
        } else {
          windowChipLabel = exactDate;
        }
      }
    }
  } else if (goal === 'track_pregnancy') {
    headline = hasPersonalName ? `Pregnancy,\n${rawName}.` : 'Track pregnancy.';
    cornerMain = 'Set due date';
    cornerKicker = 'Pregnancy';
    windowChipLabel = 'Tap Check-in';
  }

  const phaseKey = prediction.currentPhase ?? 'follicular';

  let badgeText = GOAL_LABELS[goal];
  if (prediction.currentCycleDay !== null) {
    if (
      prediction.ovulationDate &&
      (phaseKey === 'ovulation' ||
        (prediction.daysUntilOvulation !== null &&
          prediction.daysUntilOvulation >= 0 &&
          prediction.daysUntilOvulation <= 4))
    ) {
      badgeText = `Peak · ${formatShortDate(prediction.ovulationDate)}`;
    } else {
      badgeText = PHASE_NAMES[phaseKey];
    }
  }

  return (
    <section className="editorial-hero" aria-label="Cycle overview">
      <div className="editorial-hero-head">
        <h2 className="editorial-display-title">
          {headline.split('\n').map((line, i) => (
            <React.Fragment key={i}>
              {line}
              {i === 0 && <br />}
            </React.Fragment>
          ))}
        </h2>

        {/* Symbol-driven telemetry bar with exact date window (no year) */}
        <div className="hero-symbol-strip">
          <span className={`ring-phase-badge ${phaseKey}`}>
            <PhaseIcon phase={prediction.currentPhase} size={14} />
            {badgeText}
          </span>
          <span className="hero-symbol-chip">
            <CalendarDays size={14} aria-hidden="true" />
            {windowChipLabel}
          </span>
          {goal !== 'track_pregnancy' && (
            onEditRange ? (
              <button
                type="button"
                className="hero-symbol-chip editable"
                onClick={onEditRange}
                aria-label={`Edit cycle range (${rangeLabel})`}
              >
                <Hourglass size={14} aria-hidden="true" />
                <span>{rangeLabel}</span>
                <Pencil size={11} aria-hidden="true" />
              </button>
            ) : (
              <span className="hero-symbol-chip">
                <Hourglass size={14} aria-hidden="true" />
                {rangeLabel}
              </span>
            )
          )}
        </div>

        {goal === 'get_pregnant' && prediction.ovulationDate && (
          <p className="editorial-ovulation-note">
            {prediction.ovulationConfirmedBy === 'bbt_shift'
              ? `BBT peak · ${formatShortDate(prediction.ovulationDate)}`
              : prediction.ovulationConfirmedBy === 'lh_test'
                ? `LH+ · ${formatShortDate(prediction.ovulationDate)}`
                : `${formatShortDate(prediction.fertileStart!)} – ${formatShortDate(prediction.fertileEnd!)}`}
          </p>
        )}
      </div>

      {/* Liquid Silk Horizon Wave */}
      <div className="silk-wave-stage">
        <svg
          className="silk-wave-svg"
          viewBox="0 0 420 156"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="editorialSilkFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent-menstrual)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--accent-menstrual)" stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id="editorialSilkSecondary" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="var(--accent-fertile)" stopOpacity="0.14" />
              <stop offset="100%" stopColor="var(--accent-menstrual)" stopOpacity="0.08" />
            </linearGradient>
          </defs>

          <path
            d="M0 98 C 95 128, 185 38, 290 76 C 350 96, 390 74, 420 62 L 420 156 L 0 156 Z"
            fill="url(#editorialSilkSecondary)"
          />
          <path
            d="M0 84 C 95 34, 185 112, 295 66 C 352 44, 390 66, 420 60 L 420 156 L 0 156 Z"
            fill="url(#editorialSilkFill)"
          />
          <path
            d="M0 84 C 95 34, 185 112, 295 66 C 352 44, 390 66, 420 60"
            fill="none"
            stroke="var(--accent-menstrual)"
            strokeWidth="2.8"
            strokeLinecap="round"
          />

          {/* Glowing Pearl Marker locked to curve */}
          <circle cx={pearl.x} cy={pearl.y} r="15" fill="var(--accent-menstrual)" opacity="0.16" />
          <circle
            cx={pearl.x}
            cy={pearl.y}
            r="6.8"
            fill="var(--accent-menstrual)"
            stroke="#FFFFFF"
            strokeWidth="2.5"
          />
        </svg>

        <div className="countdown-corner">
          <div className="countdown-kicker">{cornerKicker}</div>
          <div className="countdown-big">{cornerMain}</div>
        </div>
      </div>

      <div className="hero-actions editorial-hero-actions">
        <button type="button" className="btn-primary" onClick={onTogglePeriodToday}>
          <Droplets size={17} aria-hidden="true" />
          {isTodayLoggedPeriod
            ? selectedCycleDayOffset !== null && selectedCycleDayOffset >= 2 && !isSelectedEndedHere
              ? 'End period'
              : 'Unlog period'
            : isSelectedPredictedPeriod
              ? 'End period'
              : selectedDateLabel
                ? `Period · ${selectedDateLabel}`
                : 'Period'}
        </button>
        <button type="button" className="btn-secondary" onClick={onOpenLogToday}>
          <SlidersHorizontal size={17} aria-hidden="true" />
          {selectedDateLabel ? `Log · ${selectedDateLabel}` : 'Check-in'}
        </button>
      </div>
    </section>
  );
};

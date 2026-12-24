import React from 'react';
import { CalendarDays, Droplets, Hourglass, Pencil, SlidersHorizontal } from 'lucide-react';
import type { CyclePrediction, UserGoal } from '../types/cycle';
import { formatDateRangeNoYear, formatShortDate } from '../lib/dates';
import { PhaseIcon } from './SymbolIcons';
import { GauraiyaPhaseMark } from './GauraiyaPhaseMark';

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
  selectedCycleDay?: number | null;
  isSelectedFuture?: boolean;
  onTogglePeriodToday: () => void;
  onOpenLogToday: () => void;
  onEditRange?: () => void;
}

const PHASE_NAMES: Record<string, string> = {
  menstrual: 'Menstrual phase',
  follicular: 'Follicular phase',
  fertile: 'Follicular phase', // legacy phase values
  ovulation: 'Ovulation phase',
  luteal: 'Luteal phase',
  pregnancy: 'Pregnancy',
};

export const CycleRing: React.FC<CycleRingProps> = ({
  prediction, goal, cycleMin, cycleMax, isTodayLoggedPeriod,
  isSelectedEndedHere = false, selectedCycleDayOffset = null,
  selectedDateLabel, selectedCycleDay, isSelectedFuture = false,
  onTogglePeriodToday, onOpenLogToday, onEditRange,
}) => {
  const pregnancy = goal === 'track_pregnancy';
  const day = prediction.currentCycleDay;
  const phase = prediction.currentPhase;
  const rangeLabel = cycleMin && cycleMax && cycleMax > cycleMin
    ? `${cycleMin}–${cycleMax}d`
    : `${prediction.averageCycleLength || 28}d`;

  const nextPeriod = prediction.nextPeriodWindowMin && prediction.nextPeriodWindowMax
    ? formatDateRangeNoYear(prediction.nextPeriodWindowMin, prediction.nextPeriodWindowMax)
    : prediction.nextPeriodStart ? formatShortDate(prediction.nextPeriodStart) : 'Not estimated';

  const activePeriod = isTodayLoggedPeriod && selectedCycleDayOffset !== null &&
    selectedCycleDayOffset >= 2 && !isSelectedEndedHere;
  const periodAction = activePeriod ? 'End period' : isTodayLoggedPeriod ? 'Unlog period' : 'Log period';
  const phaseText = phase ? PHASE_NAMES[phase] : 'Phase not estimated';

  return (
    <section className="editorial-hero cycle-overview" aria-label="Cycle overview">
      <div className="gauraiya-cycle-panel">
        <div className="cycle-overview-top">
          <div className="cycle-day-block">
            <span className="cycle-overview-label">{pregnancy ? 'Pregnancy' : 'Your cycle today'}</span>
            <h2 className="editorial-display-title" aria-live="polite">
              {pregnancy
                ? prediction.pregnancyWeek !== undefined ? `Week ${prediction.pregnancyWeek}` : 'Set due date'
                : day !== null ? `Day ${day}` : 'Ready to track'}
            </h2>
            {pregnancy
              ? <p className="cycle-overview-detail">{prediction.pregnancyWeek !== undefined ? `Day ${prediction.pregnancyDay ?? 0} of this week` : 'Add an estimated due date in Profile.'}</p>
              : <>
                <span className={`cycle-phase-label ${phase ?? 'unknown'}`}>
                  <PhaseIcon phase={phase} size={17} />{phaseText}
                </span>
                <p className="cycle-overview-detail">
                  {prediction.currentCycleStart ? `Started ${formatShortDate(prediction.currentCycleStart)}. ` : ''}
                  {phase === 'menstrual' ? 'Based on your logged period.'
                    : phase ? 'Estimated from cycle history and logged signs.'
                      : day !== null ? 'Phase not reliably estimated.'
                        : 'Log when your period starts.'}
                </p>
              </>}
          </div>
          <GauraiyaPhaseMark phase={pregnancy ? null : phase} />
        </div>
        {!pregnancy && (
          <div className="cycle-period-row">
            <div className="cycle-next-period">
              <span className="cycle-overview-label"><CalendarDays size={15} aria-hidden="true" /> Next period</span>
              <strong>{prediction.isPeriodDelayed ? `${prediction.daysLate}d late` : nextPeriod}</strong>
              <span className="cycle-overview-detail">{prediction.isPeriodDelayed
                ? (prediction.nextPeriodStart ? `Expected ${formatShortDate(prediction.nextPeriodStart)}` : 'Not estimated')
                : prediction.nextPeriodStart ? 'Estimated' : 'Log a period to begin'}</span>
            </div>
            {onEditRange && <button type="button" className="hero-symbol-chip editable"
              onClick={onEditRange} aria-label={`Edit cycle range (${rangeLabel})`}>
              <Hourglass size={15} aria-hidden="true" /><span>{rangeLabel}</span><Pencil size={12} aria-hidden="true" />
            </button>}
          </div>
        )}
      </div>
      {selectedDateLabel && (
        <p className="cycle-selected-date">
          {isSelectedFuture ? `Viewing ${selectedDateLabel} · estimates only`
            : `Logging ${selectedDateLabel}${selectedCycleDay ? ` · Cycle day ${selectedCycleDay}` : ''}`}
        </p>
      )}
      <div className="hero-actions editorial-hero-actions">
        {!pregnancy && <button type="button" className="btn-primary" onClick={onTogglePeriodToday} disabled={isSelectedFuture}>
          <Droplets size={17} aria-hidden="true" />{periodAction}
        </button>}
        <button type="button" className={pregnancy ? 'btn-primary' : 'btn-secondary'} onClick={onOpenLogToday} disabled={isSelectedFuture}>
          <SlidersHorizontal size={17} aria-hidden="true" />Symptoms
        </button>
      </div>
      {!pregnancy && <p className="cycle-context-note">Day 1 resets only when a period actually starts. Phase and date estimates aren't a contraceptive method.</p>}
    </section>
  );
};

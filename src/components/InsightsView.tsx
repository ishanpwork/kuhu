import React, { useState } from 'react';
import {
  Activity,
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  Clock,
  HeartPulse,
  Info,
  Pencil,
  Printer,
  Sparkles,
  Thermometer,
  TrendingUp,
} from 'lucide-react';
import { formatShortDate } from '../lib/dates';
import { computeTopSymptomsByPhase, extractCycles } from '../lib/predictions';
import { buildCalendarIcs } from '../lib/storage';
import { SymptomIcon } from './SymbolIcons';
import type {
  CyclePrediction,
  DailyLog,
  HealthProfileAssessment,
  UserGoal,
} from '../types/cycle';

interface InsightsViewProps {
  logs: DailyLog[];
  prediction: CyclePrediction;
  goal?: UserGoal;
  pregnancyDueDate?: string;
  discreetCalendar?: boolean;
  heightCm?: number;
  weightGoalKg?: number;
  sleepGoalHours?: number;
  healthProfile?: HealthProfileAssessment;
  rangeLabel?: string;
  onEditRange?: () => void;
}

export const InsightsView: React.FC<InsightsViewProps> = ({
  logs,
  prediction,
  goal = 'track_cycle',
  pregnancyDueDate,
  discreetCalendar = false,
  heightCm,
  weightGoalKg,
  sleepGoalHours,
  healthProfile,
  rangeLabel,
  onEditRange,
}) => {
  const allCycles = extractCycles(logs);
  const [showAllChapters, setShowAllChapters] = useState(false);
  const [showPatterns, setShowPatterns] = useState(true);
  const [showRangeInfo, setShowRangeInfo] = useState(false);

  const bbtPoints = logs.filter((l) => typeof l.bbtCelsius === 'number').slice(-28);
  const topSymptoms = computeTopSymptomsByPhase(logs, prediction);
  const reversedCycles = [...allCycles].reverse();
  const visibleCycles = showAllChapters ? reversedCycles : reversedCycles.slice(0, 3);

  // Wellbeing & pill metrics derived directly from user logs
  const sleepLogs = logs.filter((l) => typeof l.sleepHours === 'number');
  const waterLogs = logs.filter((l) => typeof l.waterLitres === 'number');
  const weightLogs = logs.filter((l) => typeof l.weightKg === 'number');
  const recent30Logs = logs.slice(-30);
  const pillDaysCount = recent30Logs.filter((l) => l.pillTaken).length;
  const hotFlashCount = logs.filter(
    (l) => l.symptoms.includes('Hot flashes') || l.symptoms.includes('Night sweats')
  ).length;

  const avgSleep =
    sleepLogs.length > 0
      ? (sleepLogs.reduce((s, l) => s + (l.sleepHours ?? 0), 0) / sleepLogs.length).toFixed(1)
      : null;
  const avgWaterLitres =
    waterLogs.length > 0
      ? (waterLogs.reduce((s, l) => s + (l.waterLitres ?? 0), 0) / waterLogs.length).toFixed(2)
      : null;
  const latestWeight =
    weightLogs.length > 0 ? weightLogs[weightLogs.length - 1].weightKg : null;
  const bmi =
    latestWeight !== null && latestWeight !== undefined && heightCm && heightCm > 0
      ? (latestWeight / (heightCm / 100) ** 2).toFixed(1)
      : null;

  const countTags = (pick: (l: DailyLog) => string[] | undefined) => {
    const counts = new Map<string, number>();
    for (const l of logs) {
      for (const item of pick(l) ?? []) {
        counts.set(item, (counts.get(item) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  };

  const topTriggers = countTags((l) => l.triggers);
  const topActivities = countTags((l) => l.activities);

  const showWellbeingCard =
    Boolean(
      avgSleep ||
        avgWaterLitres ||
        latestWeight !== null ||
        weightGoalKg ||
        sleepGoalHours ||
        pillDaysCount > 0
    ) || goal === 'perimenopause';

  const handleDownloadIcs = () => {
    const ics = buildCalendarIcs(prediction, discreetCalendar);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kuhu-cycle-predictions.ics';
    a.click();
    URL.revokeObjectURL(url);
  };

  // ACOG normal reference evaluation
  const cycleIsNormal =
    prediction.averageCycleLength >= 21 &&
    prediction.averageCycleLength <= 35 &&
    !prediction.isIrregular;
  const periodIsNormal =
    prediction.averagePeriodLength >= 2 && prediction.averagePeriodLength <= 7;

  const dataBasisText =
    prediction.dataSource === 'user_history'
      ? `Informed by ${prediction.completedCycleCount} completed cycle${
          prediction.completedCycleCount === 1 ? '' : 's'
        }`
      : prediction.dataSource === 'user_partial'
        ? '1 cycle started · typical lengths use your baseline until completed'
        : 'From your initial setup · log Day 1 to personalize';

  // Previous cycle delta vs average
  const prevCycleDelta =
    prediction.previousCycle && prediction.previousCycle.cycleLength !== null
      ? prediction.previousCycle.cycleLength - prediction.averageCycleLength
      : null;

  // Trend chart data (last 8 cycles chronologically)
  const trendCycles = allCycles.slice(-8);
  const chartMaxCycle = Math.max(
    40,
    ...trendCycles.map((c) => c.cycleLength ?? prediction.currentCycleDay ?? prediction.averageCycleLength)
  );
  const chartMinCycle = 15;
  const chartSpan = Math.max(20, chartMaxCycle - chartMinCycle);
  const chartY = (val: number) => {
    const clamped = Math.max(chartMinCycle, Math.min(chartMaxCycle, val));
    return 104 - ((clamped - chartMinCycle) / chartSpan) * 84;
  };

  // BBT chart scaling
  const bbtMin = bbtPoints.length
    ? Math.min(...bbtPoints.map((p) => p.bbtCelsius as number)) - 0.1
    : 36.0;
  const bbtMax = bbtPoints.length
    ? Math.max(...bbtPoints.map((p) => p.bbtCelsius as number)) + 0.1
    : 37.2;
  const bbtSpan = Math.max(0.4, bbtMax - bbtMin);

  const bbtPolyline = bbtPoints
    .map((p, idx) => {
      const x = bbtPoints.length === 1 ? 160 : 18 + (idx / (bbtPoints.length - 1)) * 284;
      const y = 94 - (((p.bbtCelsius as number) - bbtMin) / bbtSpan) * 76;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const trimester =
    prediction.pregnancyWeek !== undefined
      ? prediction.pregnancyWeek < 13
        ? '1st trimester'
        : prediction.pregnancyWeek < 28
          ? '2nd trimester'
          : '3rd trimester'
      : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
      {goal === 'track_pregnancy' ? (
        <section className="surface-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={18} aria-hidden="true" />
              <h2 className="section-heading" style={{ margin: 0 }}>
                Pregnancy overview
              </h2>
            </div>
            {trimester && <span className="insights-pill normal">{trimester}</span>}
          </div>

          <div className="stats-grid">
            <div className="stat-box">
              <div className="stat-val">
                {prediction.pregnancyWeek !== undefined ? `${prediction.pregnancyWeek}w` : '—'}
              </div>
              <div className="stat-lbl">Week</div>
            </div>
            <div className="stat-box">
              <div className="stat-val">
                {prediction.pregnancyDay !== undefined ? `+${prediction.pregnancyDay}d` : '—'}
              </div>
              <div className="stat-lbl">Day</div>
            </div>
            <div className="stat-box">
              <div className="stat-val">
                {pregnancyDueDate ? formatShortDate(pregnancyDueDate) : 'Not set'}
              </div>
              <div className="stat-lbl">Due date</div>
            </div>
          </div>

          <p className="section-sub" style={{ marginTop: 10 }}>
            {pregnancyDueDate
              ? `Tracking from estimated conception/LMP · ${logs.length} check-in${logs.length === 1 ? '' : 's'} saved locally.`
              : 'Add your estimated due date in Profile → Goal & rhythm to calculate weekly milestones.'}
          </p>

          <div className="hero-actions no-print" style={{ marginTop: 12 }}>
            <button type="button" className="btn-secondary" onClick={() => window.print()}>
              <Printer size={16} />
              PDF Summary
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Card 1: Current & Previous Cycle Duration (informed by user data) */}
          <section className="surface-card" aria-label="Current and previous cycle">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Clock size={18} aria-hidden="true" />
                <h2 className="section-heading" style={{ margin: 0 }}>
                  Current &amp; previous
                </h2>
              </div>
              {prediction.currentPhase && (
                <span
                  className={`insights-pill ${
                    prediction.isPeriodDelayed
                      ? 'alert'
                      : prediction.currentPhase === 'menstrual'
                        ? 'menstrual'
                        : 'normal'
                  }`}
                >
                  {prediction.isPeriodDelayed
                    ? `${prediction.daysLate}d late`
                    : prediction.currentPhase === 'menstrual'
                      ? 'Active period'
                      : `Cycle Day ${prediction.currentCycleDay}`}
                </span>
              )}
            </div>

            <div className="stats-grid">
              <div className="stat-box">
                <div className="stat-val">
                  {prediction.currentCycleDay !== null ? `${prediction.currentCycleDay}d` : '—'}
                </div>
                <div className="stat-lbl">Current cycle</div>
                <div className="stat-sub">
                  {prediction.currentCycleStart
                    ? `Started ${formatShortDate(prediction.currentCycleStart)}`
                    : 'Log Day 1'}
                </div>
              </div>

              <div className="stat-box">
                <div className="stat-val">
                  {prediction.currentPeriodDuration !== null
                    ? `${prediction.currentPeriodDuration}d`
                    : '—'}
                </div>
                <div className="stat-lbl">Current period</div>
                <div className="stat-sub">
                  {prediction.currentPeriodDuration !== null
                    ? prediction.currentPhase === 'menstrual' &&
                      prediction.currentPeriodDuration < prediction.currentPeriodExpectedDuration
                      ? `of ~${prediction.currentPeriodExpectedDuration}d`
                      : 'This cycle'
                    : 'Not logged'}
                </div>
              </div>

              <div className="stat-box">
                <div className="stat-val">
                  {prediction.previousCycle?.cycleLength
                    ? `${prediction.previousCycle.cycleLength}d`
                    : '—'}
                </div>
                <div className="stat-lbl">Previous cycle</div>
                <div className="stat-sub">
                  {prediction.previousCycle
                    ? `${prediction.previousCycle.periodLength}d period${
                        prevCycleDelta !== null && prediction.completedCycleCount >= 2
                          ? ` (${prevCycleDelta >= 0 ? '+' : ''}${prevCycleDelta}d)`
                          : ''
                      }`
                    : 'Needs 2nd cycle'}
                </div>
              </div>
            </div>
          </section>

          {/* Card 2: Personal Averages & ACOG Benchmarking */}
          <section className="surface-card" aria-label="Cycle averages and ranges">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Activity size={18} aria-hidden="true" />
                <h2 className="section-heading" style={{ margin: 0 }}>
                  Your averages
                </h2>
                <button
                  type="button"
                  className="icon-info-btn"
                  aria-label="How averages and normal ranges are calculated"
                  aria-expanded={showRangeInfo}
                  onClick={() => setShowRangeInfo((v) => !v)}
                >
                  <Info size={14} />
                </button>
              </div>
              {onEditRange && (
                <button
                  type="button"
                  className="chip"
                  style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                  onClick={onEditRange}
                >
                  <Pencil size={12} aria-hidden="true" />
                  {rangeLabel ? `Range ${rangeLabel}` : 'Edit range'}
                </button>
              )}
            </div>

            <p className="section-sub" style={{ marginBottom: 12 }}>
              {dataBasisText}
            </p>

            {showRangeInfo && (
              <div className="bridge-guide-box" style={{ marginBottom: 12 }}>
                <p>
                  <strong>Medical reference (ACOG):</strong> Typical adult cycles run{' '}
                  <strong>21–35 days</strong> (Day 1 to the day before next period) and periods last{' '}
                  <strong>2–7 days</strong>.
                </p>
                <p style={{ marginBottom: 0 }}>
                  Kuhu weights your recent completed cycles more heavily and excludes unfinished Day 1
                  bleeds so your averages stay steady as a new period begins.
                </p>
              </div>
            )}

            <div className="stats-grid">
              <div className="stat-box">
                <div className="stat-val">{prediction.averageCycleLength}d</div>
                <div className="stat-lbl">Cycle length</div>
                <div className={`stat-badge ${cycleIsNormal ? 'normal' : 'alert'}`}>
                  {cycleIsNormal ? 'Normal' : 'Outside 21–35d'}
                </div>
              </div>
              <div className="stat-box">
                <div className="stat-val">{prediction.averagePeriodLength}d</div>
                <div className="stat-lbl">Period length</div>
                <div className={`stat-badge ${periodIsNormal ? 'normal' : 'alert'}`}>
                  {periodIsNormal ? 'Normal' : 'Outside 2–7d'}
                </div>
              </div>
              <div className="stat-box">
                <div className="stat-val">±{prediction.cycleLengthStdDev}d</div>
                <div className="stat-lbl">Variation</div>
                <div className={`stat-badge ${prediction.isIrregular ? 'alert' : 'normal'}`}>
                  {prediction.isIrregular ? 'Variable' : 'Steady'}
                </div>
              </div>
            </div>

            <div className="hero-actions no-print" style={{ marginTop: 14 }}>
              <button type="button" className="btn-secondary" onClick={handleDownloadIcs}>
                <CalendarPlus size={16} />
                Apple Calendar
              </button>
              <button type="button" className="btn-secondary" onClick={() => window.print()}>
                <Printer size={16} />
                PDF
              </button>
            </div>
          </section>

          {/* Card 3: Cycle & Period Length Trend Chart */}
          {trendCycles.length > 0 && (
            <section className="surface-card" aria-label="Cycle and period duration trends">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <TrendingUp size={18} aria-hidden="true" />
                  <h3 className="section-heading" style={{ margin: 0 }}>
                    Duration trends
                  </h3>
                </div>
                <span className="section-sub">21–35d normal band</span>
              </div>

              <svg
                viewBox="0 0 320 132"
                width="100%"
                height="132"
                role="img"
                aria-label="Cycle and period length trend chart"
              >
                {/* Normal 21-35d band */}
                <rect
                  x="18"
                  y={chartY(35)}
                  width="284"
                  height={Math.max(4, chartY(21) - chartY(35))}
                  rx="4"
                  fill="var(--accent-fertile-soft)"
                  opacity="0.7"
                />
                {/* Average cycle dashed line */}
                <line
                  x1="18"
                  y1={chartY(prediction.averageCycleLength)}
                  x2="302"
                  y2={chartY(prediction.averageCycleLength)}
                  stroke="var(--accent-menstrual)"
                  strokeDasharray="4 3"
                  strokeWidth="1.2"
                  opacity="0.65"
                />

                {trendCycles.map((c, idx) => {
                  const slotW = 284 / Math.max(1, trendCycles.length);
                  const cx = 18 + idx * slotW + slotW / 2;
                  const cycleVal =
                    c.cycleLength ??
                    Math.max(prediction.currentCycleDay ?? prediction.averageCycleLength, 16);
                  const yCycle = chartY(cycleVal);
                  const barBottom = 108;
                  const periodBarH = Math.max(6, Math.min(26, c.periodLength * 3.5));
                  const isOngoing = c.cycleLength === null;

                  return (
                    <g key={c.id}>
                      {/* Period duration bar at bottom */}
                      <rect
                        x={cx - 7}
                        y={barBottom - periodBarH}
                        width="14"
                        height={periodBarH}
                        rx="4"
                        fill="var(--accent-menstrual)"
                        opacity={isOngoing ? 0.6 : 0.9}
                      />
                      {/* Cycle duration dot */}
                      <circle
                        cx={cx}
                        cy={yCycle}
                        r="4.5"
                        fill={isOngoing ? '#FFFFFF' : 'var(--ink-primary)'}
                        stroke="var(--ink-primary)"
                        strokeWidth="2"
                      />
                      {/* Cycle value label */}
                      <text
                        x={cx}
                        y={Math.max(12, yCycle - 8)}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="600"
                        fill="var(--ink-primary)"
                      >
                        {isOngoing ? `D${prediction.currentCycleDay ?? 1}` : `${cycleVal}d`}
                      </text>
                      {/* Short date label */}
                      <text
                        x={cx}
                        y="124"
                        textAnchor="middle"
                        fontSize="9.5"
                        fill="var(--ink-secondary)"
                      >
                        {isOngoing ? 'Now' : formatShortDate(c.startDate)}
                      </text>
                    </g>
                  );
                })}
              </svg>

              <div className="cal-legend" style={{ marginTop: 6, paddingTop: 8 }}>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'var(--ink-primary)', borderRadius: '50%' }} />
                  Cycle days
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'var(--accent-menstrual)' }} />
                  Period days
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'var(--accent-fertile-soft)' }} />
                  21–35d normal
                </span>
              </div>
            </section>
          )}

          {/* Card 4: Full Cycle History (Chapters) */}
          <section className="surface-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Clock size={18} aria-hidden="true" />
                <h3 className="section-heading" style={{ margin: 0 }}>
                  Chapters
                </h3>
              </div>
              {allCycles.length > 3 && (
                <button
                  type="button"
                  className="editorial-text-link"
                  onClick={() => setShowAllChapters((v) => !v)}
                >
                  {showAllChapters ? 'Recent' : `All (${allCycles.length})`}
                </button>
              )}
            </div>

            {allCycles.length === 0 ? (
              <p className="section-sub">Log periods to see your cycle bars.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {visibleCycles.map((c) => {
                  const isOngoing = c.cycleLength === null;
                  const len =
                    c.cycleLength ??
                    Math.max(
                      prediction.currentCycleDay ?? prediction.averageCycleLength,
                      prediction.averageCycleLength
                    );
                  const displayedPeriodLen =
                    isOngoing && prediction.currentPeriodDuration !== null
                      ? prediction.currentPeriodDuration
                      : c.periodLength;
                  const periodPct = Math.min(100, (displayedPeriodLen / Math.max(len, 1)) * 100);
                  const totalPct = Math.min(100, (len / Math.max(45, len)) * 100);

                  return (
                    <div key={c.id}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: '0.82rem',
                          marginBottom: 4,
                        }}
                      >
                        <span>
                          <strong>{formatShortDate(c.startDate)}</strong>
                          {c.periodEndDate !== c.startDate
                            ? ` – ${formatShortDate(c.periodEndDate)}`
                            : ''}
                        </span>
                        <span style={{ color: 'var(--ink-secondary)' }}>
                          {displayedPeriodLen}d period ·{' '}
                          {c.cycleLength
                            ? `${c.cycleLength}d cycle`
                            : `Day ${prediction.currentCycleDay ?? 1} (Ongoing)`}
                        </span>
                      </div>
                      <div
                        style={{
                          height: 10,
                          background: 'var(--bg-muted)',
                          borderRadius: 999,
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${totalPct}%`,
                            height: '100%',
                            background: '#D9CEE8',
                            borderRadius: 999,
                          }}
                        >
                          <div
                            style={{
                              width: `${periodPct}%`,
                              height: '100%',
                              background: 'var(--accent-menstrual)',
                              borderRadius: 999,
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* Wellbeing, Pill Adherence & Perimenopause Metrics */}
      {showWellbeingCard && (
        <section className="surface-card" aria-label="Wellbeing and habits">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <Sparkles size={18} aria-hidden="true" />
            <h3 className="section-heading" style={{ margin: 0 }}>
              {goal === 'perimenopause' ? 'Vitals & transition' : 'Habits & vitals'}
            </h3>
          </div>
          <div className="stats-grid">
            {(avgSleep !== null || sleepGoalHours !== undefined) && (
              <div className="stat-box">
                <div className="stat-val">{avgSleep !== null ? `${avgSleep}h` : `${sleepGoalHours}h`}</div>
                <div className="stat-lbl">{avgSleep !== null ? 'Avg sleep' : 'Sleep goal'}</div>
                {avgSleep !== null && sleepGoalHours !== undefined && (
                  <div className="stat-sub">goal {sleepGoalHours}h</div>
                )}
              </div>
            )}
            {avgWaterLitres !== null && (
              <div className="stat-box">
                <div className="stat-val">{avgWaterLitres} L</div>
                <div className="stat-lbl">Avg water</div>
              </div>
            )}
            {pillDaysCount > 0 && (
              <div className="stat-box">
                <div className="stat-val">{pillDaysCount}d</div>
                <div className="stat-lbl">Pill (30d)</div>
              </div>
            )}
            {(latestWeight !== null || weightGoalKg !== undefined) && (
              <div className="stat-box">
                <div className="stat-val">
                  {latestWeight !== null ? `${latestWeight} kg` : `${weightGoalKg} kg`}
                </div>
                <div className="stat-lbl">{latestWeight !== null ? 'Latest weight' : 'Goal weight'}</div>
                {latestWeight !== null && weightGoalKg !== undefined && (
                  <div className="stat-sub">goal {weightGoalKg} kg</div>
                )}
              </div>
            )}
            {bmi !== null && (
              <div className="stat-box">
                <div className="stat-val">{bmi}</div>
                <div className="stat-lbl">BMI</div>
                {heightCm && <div className="stat-sub">{heightCm} cm</div>}
              </div>
            )}
            {goal === 'perimenopause' && (
              <div className="stat-box">
                <div className="stat-val">{hotFlashCount}×</div>
                <div className="stat-lbl">Hot flashes</div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* BBT Curve */}
      <section className="surface-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Thermometer size={18} aria-hidden="true" />
          <h3 className="section-heading" style={{ margin: 0 }}>
            BBT
          </h3>
          {bbtPoints.length > 0 && (
            <span className="section-sub" style={{ marginLeft: 'auto' }}>
              {bbtPoints.length} pts ({(bbtMin + 0.1).toFixed(2)}–{(bbtMax - 0.1).toFixed(2)}°C)
            </span>
          )}
        </div>
        {bbtPoints.length === 0 && (
          <p className="section-sub">Add morning temp or Watch sync to plot curve.</p>
        )}

        {bbtPoints.length > 0 && (
          <svg viewBox="0 0 320 110" width="100%" height="110" role="img" aria-label="BBT trend chart">
            <line x1="16" y1="94" x2="304" y2="94" stroke="#E3DBEE" strokeWidth="1" />
            <line x1="16" y1="54" x2="304" y2="54" stroke="#EDE7F5" strokeDasharray="3 3" strokeWidth="1" />
            <line x1="16" y1="18" x2="304" y2="18" stroke="#EDE7F5" strokeDasharray="3 3" strokeWidth="1" />
            {bbtPoints.length > 1 && (
              <polyline
                fill="none"
                stroke="#D4A24C"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={bbtPolyline}
              />
            )}
            {bbtPoints.map((p, idx) => {
              const x = bbtPoints.length === 1 ? 160 : 18 + (idx / (bbtPoints.length - 1)) * 284;
              const y = 94 - (((p.bbtCelsius as number) - bbtMin) / bbtSpan) * 76;
              return <circle key={p.date} cx={x} cy={y} r="3.5" fill="#281E3D" />;
            })}
          </svg>
        )}
      </section>

      {/* Symptom Patterns */}
      <section className="accordion-card">
        <button
          type="button"
          className="accordion-trigger"
          aria-expanded={showPatterns}
          onClick={() => setShowPatterns((v) => !v)}
        >
          <span className="accordion-title-wrap">
            <HeartPulse size={18} aria-hidden="true" />
            <span>
              <span className="accordion-title">Patterns</span>
              <span className="accordion-sub">
                {topSymptoms.length > 0
                  ? `${topSymptoms[0].symptom} most frequent`
                  : 'Log check-ins to reveal'}
              </span>
            </span>
          </span>
          {showPatterns ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        {showPatterns && (
          <div className="accordion-body">
            {topSymptoms.length === 0 && topTriggers.length === 0 && topActivities.length === 0 ? (
              <p className="section-sub">Your symptom, trigger, and movement patterns appear here automatically.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {topSymptoms.map((item) => (
                  <div
                    key={item.symptom}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 12px',
                      borderRadius: 12,
                      background: 'var(--bg-paper)',
                    }}
                  >
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        fontWeight: 600,
                        fontSize: '0.88rem',
                      }}
                    >
                      <SymptomIcon symptom={item.symptom} size={15} />
                      {item.symptom}
                    </span>
                    <span style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                      {item.count}× · {item.topPhase}
                    </span>
                  </div>
                ))}

                {(topTriggers.length > 0 || topActivities.length > 0) && (
                  <div className="chip-group" style={{ marginTop: 4 }}>
                    {topTriggers.map((t) => (
                      <span key={`tr-${t.label}`} className="chip active">
                        {t.label} · {t.count}×
                      </span>
                    ))}
                    {topActivities.map((a) => (
                      <span key={`ac-${a.label}`} className="chip active fertile">
                        {a.label} · {a.count}×
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {healthProfile && (healthProfile.activeSigns.length > 0 || healthProfile.conditions.length > 0) && (
        <section className="surface-card" aria-label="Health screening background">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <h3 className="section-heading" style={{ margin: 0 }}>
              Health check-in summary
            </h3>
            {healthProfile.updatedAt && (
              <span className="section-sub">{healthProfile.updatedAt.slice(0, 10)}</span>
            )}
          </div>
          {healthProfile.activeSigns.length > 0 && (
            <div className="chip-group" style={{ marginBottom: 10 }}>
              {healthProfile.activeSigns.map((sign) => (
                <span key={sign} className="chip active">
                  {sign}
                </span>
              ))}
            </div>
          )}
          {healthProfile.conditions.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {healthProfile.conditions.map((cond) => (
                <div
                  key={cond.condition}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 12px',
                    borderRadius: 12,
                    background: 'var(--bg-paper)',
                    fontSize: '0.84rem',
                  }}
                >
                  <strong>{cond.condition}</strong>
                  <span style={{ color: 'var(--ink-secondary)' }}>
                    {cond.isConfirmed
                      ? 'Confirmed'
                      : cond.match.replace(/_/g, ' ')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};

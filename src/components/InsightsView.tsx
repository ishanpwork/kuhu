import React, { useState } from 'react';
import {
  Activity,
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  Clock,
  HeartPulse,
  Pencil,
  Printer,
  Thermometer,
} from 'lucide-react';
import { formatShortDate } from '../lib/dates';
import { computeTopSymptomsByPhase, extractCycles } from '../lib/predictions';
import { buildCalendarIcs } from '../lib/storage';
import { SymptomIcon } from './SymbolIcons';
import type { CyclePrediction, DailyLog } from '../types/cycle';

interface InsightsViewProps {
  logs: DailyLog[];
  prediction: CyclePrediction;
  discreetCalendar?: boolean;
  rangeLabel?: string;
  onEditRange?: () => void;
}

export const InsightsView: React.FC<InsightsViewProps> = ({
  logs,
  prediction,
  discreetCalendar = false,
  rangeLabel,
  onEditRange,
}) => {
  const cycles = extractCycles(logs).slice(-6);
  const [showAllChapters, setShowAllChapters] = useState(false);
  const [showPatterns, setShowPatterns] = useState(true);
  const bbtPoints = logs
    .filter((l) => typeof l.bbtCelsius === 'number')
    .slice(-28);
  const topSymptoms = computeTopSymptomsByPhase(logs, prediction);
  const visibleCycles = showAllChapters ? [...cycles].reverse() : [...cycles].reverse().slice(0, 3);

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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
      <section className="surface-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Activity size={18} aria-hidden="true" />
            <h2 className="section-heading" style={{ margin: 0 }}>
              Rhythm
            </h2>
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

        <div className="stats-grid">
          <div className="stat-box">
            <div className="stat-val">{prediction.averageCycleLength}d</div>
            <div className="stat-lbl">Cycle</div>
          </div>
          <div className="stat-box">
            <div className="stat-val">{prediction.averagePeriodLength}d</div>
            <div className="stat-lbl">Period</div>
          </div>
          <div className="stat-box">
            <div className="stat-val">±{prediction.cycleLengthStdDev}d</div>
            <div className="stat-lbl">Shift</div>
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

      <section className="surface-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Clock size={18} aria-hidden="true" />
            <h3 className="section-heading" style={{ margin: 0 }}>
              Chapters
            </h3>
          </div>
          {cycles.length > 3 && (
            <button
              type="button"
              className="editorial-text-link"
              onClick={() => setShowAllChapters((v) => !v)}
            >
              {showAllChapters ? 'Recent' : `All (${cycles.length})`}
            </button>
          )}
        </div>

        {cycles.length === 0 ? (
          <p className="section-sub">Log periods to see your cycle bars.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {visibleCycles.map((c) => {
              const len = c.cycleLength ?? prediction.averageCycleLength;
              const periodPct = Math.min(100, (c.periodLength / Math.max(len, 28)) * 100);
              const totalPct = Math.min(100, (len / 45) * 100);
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
                      {c.periodEndDate !== c.startDate ? ` – ${formatShortDate(c.periodEndDate)}` : ''}
                    </span>
                    <span style={{ color: 'var(--ink-secondary)' }}>
                      {c.periodLength}d period, {c.cycleLength ? `${c.cycleLength}d cycle` : 'Ongoing'}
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

      <section className="surface-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Thermometer size={18} aria-hidden="true" />
          <h3 className="section-heading" style={{ margin: 0 }}>
            BBT
          </h3>
          {bbtPoints.length > 0 && (
            <span className="section-sub" style={{ marginLeft: 'auto' }}>
              {bbtPoints.length} pts (°C)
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
            {topSymptoms.length === 0 ? (
              <p className="section-sub">Your symptom patterns appear here automatically.</p>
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
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};

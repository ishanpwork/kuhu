import React, { useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Edit3 } from 'lucide-react';
import { formatMonthYear, getMonthMatrix, todayKey } from '../lib/dates';
import { buildDaySummary } from '../lib/predictions';
import type { CyclePrediction, DailyLog } from '../types/cycle';

interface CalendarViewProps {
  logMap: Map<string, DailyLog>;
  prediction: CyclePrediction;
  onSelectDate: (dateKey: string) => void;
  onTogglePeriodDate: (dateKey: string) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const CalendarView: React.FC<CalendarViewProps> = ({
  logMap,
  prediction,
  onSelectDate,
  onTogglePeriodDate,
}) => {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [editPeriodMode, setEditPeriodMode] = useState(false);
  const today = todayKey();

  const cells = getMonthMatrix(year, month);

  const prevMonth = () => {
    if (month === 0) {
      setYear((y) => y - 1);
      setMonth(11);
    } else {
      setMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (month === 11) {
      setYear((y) => y + 1);
      setMonth(0);
    } else {
      setMonth((m) => m + 1);
    }
  };

  return (
    <section className="surface-card" aria-label="Cycle calendar">
      <div className="cal-header">
        <button type="button" className="cal-nav-btn" onClick={prevMonth} aria-label="Previous month">
          <ChevronLeft size={18} />
        </button>
        <h2 className="section-heading" style={{ margin: 0 }}>
          {formatMonthYear(year, month)}
        </h2>
        <button type="button" className="cal-nav-btn" onClick={nextMonth} aria-label="Next month">
          <ChevronRight size={18} />
        </button>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8 }}>
        <p className="section-sub" style={{ margin: 0 }}>
          {editPeriodMode
            ? 'Tap any day to mark or unmark period bleeding'
            : 'Tap any day to log symptoms, flow, or notes'}
        </p>
        <button
          type="button"
          className={`chip ${editPeriodMode ? 'active menstrual' : ''}`}
          style={{ flex: '0 0 auto', display: 'inline-flex', alignItems: 'center', gap: 5 }}
          onClick={() => setEditPeriodMode((m) => !m)}
        >
          {editPeriodMode ? <Check size={14} /> : <Edit3 size={14} />}
          {editPeriodMode ? 'Done' : 'Edit period'}
        </button>
      </div>

      <div className="cal-weekdays">
        {WEEKDAYS.map((w) => (
          <div key={w}>{w}</div>
        ))}
      </div>

      <div className="cal-grid">
        {cells.map((dateKey, idx) => {
          if (!dateKey) {
            return <div key={`empty-${idx}`} className="cal-cell empty" />;
          }
          const summary = buildDaySummary(dateKey, logMap, prediction);
          const dayNumber = Number(dateKey.split('-')[2]);

          const classes = ['cal-cell'];
          if (dateKey === today) classes.push('today');
          if (summary.isLoggedPeriod) classes.push('period');
          else if (summary.isSpotting) classes.push('spotting');
          else if (summary.isOvulation) classes.push('ovulation');
          else if (summary.isPredictedPeriod) classes.push('predicted');
          else if (summary.isFertile) classes.push('fertile');

          const hasExtraDetails =
            summary.log &&
            (summary.log.symptoms.length > 0 ||
              summary.log.moods.length > 0 ||
              summary.log.bbtCelsius !== undefined ||
              summary.log.notes.trim() !== '');

          return (
            <button
              key={dateKey}
              type="button"
              className={classes.join(' ')}
              onClick={() => (editPeriodMode ? onTogglePeriodDate(dateKey) : onSelectDate(dateKey))}
              aria-label={`Log for ${dateKey}`}
            >
              <span>{dayNumber}</span>
              {hasExtraDetails && (
                <span
                  className="mini-dot"
                  style={{
                    background: summary.isLoggedPeriod ? '#FFFFFF' : 'var(--accent-luteal)',
                  }}
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="cal-legend">
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: 'var(--accent-menstrual)' }} />
          Period
        </span>
        <span className="legend-item">
          <span
            className="legend-swatch"
            style={{
              background: 'var(--accent-menstrual-soft)',
              border: '1px dashed var(--accent-menstrual)',
            }}
          />
          Predicted
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: 'var(--accent-fertile-soft)' }} />
          Fertile
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: 'var(--accent-gold)' }} />
          Ovulation
        </span>
      </div>
    </section>
  );
};

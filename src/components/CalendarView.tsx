import React, { useRef, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Edit3 } from 'lucide-react';
import { formatMonthYear, formatShortDate, getMonthMatrix, todayKey } from '../lib/dates';
import { buildDaySummary } from '../lib/predictions';
import type { CyclePrediction, DailyLog } from '../types/cycle';

interface CalendarViewProps {
  logMap: Map<string, DailyLog>;
  prediction: CyclePrediction;
  selectedDate: string;
  onSelectToday: () => void;
  onOpenSymptoms: (dateKey: string) => void;
  onOpenVitals: (dateKey: string) => void;
  onSelectDate: (dateKey: string) => void;
  onTogglePeriodDate: (dateKey: string) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export const CalendarView: React.FC<CalendarViewProps> = ({
  logMap,
  prediction,
  selectedDate,
  onSelectToday,
  onOpenSymptoms,
  onOpenVitals,
  onSelectDate,
  onTogglePeriodDate,
}) => {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [editPeriodMode, setEditPeriodMode] = useState(false);
  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const touchOriginRef = useRef<{ x: number; y: number; lockedAxis: 'x' | 'y' | null } | null>(null);
  const today = todayKey();
  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth();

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

  const jumpToToday = () => {
    setYear(now.getFullYear());
    setMonth(now.getMonth());
    setShowMonthPicker(false);
    onSelectToday();
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    touchOriginRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      lockedAxis: null,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const origin = touchOriginRef.current;
    if (!origin || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - origin.x;
    const dy = e.touches[0].clientY - origin.y;

    if (!origin.lockedAxis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      origin.lockedAxis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
    }
    if (origin.lockedAxis === 'x') {
      setDragOffsetX(Math.max(-96, Math.min(96, dx)));
    }
  };

  const handleTouchEnd = () => {
    const dx = dragOffsetX;
    touchOriginRef.current = null;
    setDragOffsetX(0);
    if (dx <= -45) {
      nextMonth();
    } else if (dx >= 45) {
      prevMonth();
    }
  };

  return (
    <section className="surface-card" aria-label="Cycle calendar">
      <h2 className="section-heading home-calendar-heading">Cycle calendar</h2>
      <div className="cal-header">
        <button type="button" className="cal-nav-btn" onClick={prevMonth} aria-label="Previous month">
          <ChevronLeft size={18} />
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="cal-title-btn"
            onClick={() => setShowMonthPicker((v) => !v)}
            aria-expanded={showMonthPicker}
            aria-label="Choose month and year"
          >
            <span>{formatMonthYear(year, month)}</span>
            <ChevronDown size={15} aria-hidden="true" />
          </button>
          {(!isCurrentMonth || selectedDate !== today) && (
            <button type="button" className="week-today-btn highlight" onClick={jumpToToday}>
              Today
            </button>
          )}
        </div>

        <button type="button" className="cal-nav-btn" onClick={nextMonth} aria-label="Next month">
          <ChevronRight size={18} />
        </button>
      </div>

      {showMonthPicker && (
        <div className="cal-jump-picker" aria-label="Jump to month and year">
          <div className="cal-jump-years">
            <button
              type="button"
              className="cal-nav-btn"
              style={{ width: 32, height: 32 }}
              onClick={() => setYear((y) => y - 1)}
              aria-label="Previous year"
            >
              <ChevronLeft size={15} />
            </button>
            <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.05rem' }}>{year}</strong>
            <button
              type="button"
              className="cal-nav-btn"
              style={{ width: 32, height: 32 }}
              onClick={() => setYear((y) => y + 1)}
              aria-label="Next year"
            >
              <ChevronRight size={15} />
            </button>
          </div>
          <div className="cal-jump-months">
            {SHORT_MONTHS.map((label, idx) => (
              <button
                key={label}
                type="button"
                className={`chip ${month === idx ? 'active menstrual' : ''}`}
                style={{ justifyContent: 'center', minHeight: 34, padding: '4px 6px' }}
                onClick={() => {
                  setMonth(idx);
                  setShowMonthPicker(false);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8 }}>
        <p className="section-sub" style={{ margin: 0 }}>
          {editPeriodMode
            ? 'Tap Day 1 to auto-mark ahead; tap any day to adjust or end early'
            : 'Tap a date to view or edit your log.'}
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

      <div
        className="cal-swipe-stage"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{
          transform: dragOffsetX ? `translateX(${dragOffsetX}px)` : undefined,
          transition: dragOffsetX ? 'none' : 'transform 0.18s ease-out',
        }}
      >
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
            const summary = buildDaySummary(dateKey, logMap, prediction, today);
            const dayNumber = Number(dateKey.split('-')[2]);

            const classes = ['cal-cell'];
            if (dateKey === today) classes.push('today');
            if (dateKey === selectedDate) classes.push('selected');
            if (summary.isLoggedPeriod) classes.push('period');
            else if (summary.isSpotting) classes.push('spotting');
            else if (summary.isOvulation) classes.push('ovulation');
            else if (summary.isPredictedPeriod) classes.push('predicted');
            else if (summary.isDelayedPeriod) classes.push('delayed');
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
                disabled={editPeriodMode && dateKey > today}
                aria-pressed={editPeriodMode ? summary.isLoggedPeriod : dateKey === selectedDate}
                onClick={() => (editPeriodMode ? onTogglePeriodDate(dateKey) : onSelectDate(dateKey))}
                aria-label={`${editPeriodMode ? 'Toggle period for' : 'Select'} ${dateKey}${summary.isLoggedPeriod ? ' (period logged)' : summary.isPredictedPeriod ? ' (predicted period)' : ''}`}
              >
                <span className="cal-day-num">{dayNumber}</span>
                <span className="cal-dot-slot">
                  {hasExtraDetails && <span className="mini-dot" />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {selectedDate !== today && !editPeriodMode && (
        <div className="calendar-selection">
          <strong role="status">{formatShortDate(selectedDate)}</strong>
          {selectedDate > today ? <p className="section-sub">Forecast only. Log on the day itself.</p> : (
            <div className="hero-actions">
              <button className="btn-secondary" type="button" aria-haspopup="dialog" onClick={() => onOpenSymptoms(selectedDate)}>Symptoms</button>
              <button className="btn-secondary" type="button" aria-haspopup="dialog" onClick={() => onOpenVitals(selectedDate)}>Log vitals</button>
            </div>
          )}
        </div>
      )}

      <div className="cal-legend">
        <span className="legend-item">
          <span
            className="legend-swatch"
            style={{ background: 'var(--accent-menstrual)', borderRadius: '50%' }}
          />
          Period
        </span>
        <span className="legend-item">
          <span
            className="legend-swatch"
            style={{
              background: 'var(--accent-menstrual-soft)',
              border: '1.5px dashed var(--accent-menstrual)',
              borderRadius: '50%',
            }}
          />
          Estimated period
        </span>
        <span className="legend-item">
          <span
            className="legend-swatch"
            style={{ background: 'var(--accent-fertile-soft)', borderRadius: '50%' }}
          />
          Estimated fertile window
        </span>
        <span className="legend-item">
          <span
            className="legend-swatch"
            style={{ background: 'var(--accent-gold)', borderRadius: '50%' }}
          />
          Estimated ovulation
        </span>
        {prediction.isPeriodDelayed && (
          <span className="legend-item">
            <span
              className="legend-swatch"
              style={{
                background: 'var(--bg-muted)',
                border: '1.5px dashed var(--ink-muted)',
                borderRadius: '50%',
              }}
            />
            Delayed
          </span>
        )}
      </div>
    </section>
  );
};

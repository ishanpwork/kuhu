import React from 'react';
import { Minus, Plus } from 'lucide-react';

interface CycleRangePickerProps {
  minVal: number;
  maxVal: number;
  onChange: (nextMin: number, nextMax: number) => void;
  variant?: 'light' | 'dark';
}

const ABS_MIN = 18;
const ABS_MAX = 60;

export const CycleRangePicker: React.FC<CycleRangePickerProps> = ({
  minVal,
  maxVal,
  onChange,
  variant = 'light',
}) => {
  const safeMin = Math.max(ABS_MIN, Math.min(ABS_MAX, minVal));
  const safeMax = Math.max(safeMin, Math.min(ABS_MAX, maxVal));

  const span = ABS_MAX - ABS_MIN;
  const leftPct = ((safeMin - ABS_MIN) / span) * 100;
  const widthPct = ((safeMax - safeMin) / span) * 100;

  const handleMinChange = (raw: number) => {
    const clamped = Math.max(ABS_MIN, Math.min(safeMax, raw));
    onChange(clamped, safeMax);
  };

  const handleMaxChange = (raw: number) => {
    const clamped = Math.min(ABS_MAX, Math.max(safeMin, raw));
    onChange(safeMin, clamped);
  };

  return (
    <div className={`range-picker ${variant === 'dark' ? 'dark' : 'light'}`}>
      <div className="range-picker-head">
        <div>
          <div className="range-picker-title">Cycle length range</div>
          <div className="range-picker-sub">Shortest to longest gap (Day 1 to next Day 1)</div>
        </div>
        <span className="range-picker-badge">
          {safeMin === safeMax ? `${safeMin}d exact` : `${safeMin}–${safeMax}d`}
        </span>
      </div>

      {/* Tactile dual-handle track */}
      <div className="dual-slider-wrap">
        <div className="dual-slider-rail" />
        <div
          className="dual-slider-fill"
          style={{ left: `${leftPct}%`, width: `${Math.max(2, widthPct)}%` }}
        />
        <input
          type="range"
          min={ABS_MIN}
          max={ABS_MAX}
          value={safeMin}
          aria-label="Shortest cycle length"
          className="dual-thumb-input thumb-min"
          onChange={(e) => handleMinChange(Number(e.target.value))}
        />
        <input
          type="range"
          min={ABS_MIN}
          max={ABS_MAX}
          value={safeMax}
          aria-label="Longest cycle length"
          className="dual-thumb-input thumb-max"
          onChange={(e) => handleMaxChange(Number(e.target.value))}
        />
      </div>

      <div className="range-scale-labels" aria-hidden="true">
        <span>{ABS_MIN}d</span>
        <span>28d</span>
        <span>40d</span>
        <span>{ABS_MAX}d</span>
      </div>

      {/* Tap-friendly precision controls for lower & upper limit */}
      <div className="range-steppers-grid">
        <div className="range-limit-box">
          <span className="range-limit-lbl">Lower limit</span>
          <div className="stepper-controls">
            <button
              type="button"
              className="range-step-btn"
              aria-label="Decrease lower cycle limit"
              onClick={() => handleMinChange(safeMin - 1)}
            >
              <Minus size={14} />
            </button>
            <strong className="range-limit-val">{safeMin}d</strong>
            <button
              type="button"
              className="range-step-btn"
              aria-label="Increase lower cycle limit"
              onClick={() => handleMinChange(safeMin + 1)}
            >
              <Plus size={14} />
            </button>
          </div>
        </div>

        <div className="range-limit-box">
          <span className="range-limit-lbl">Upper limit</span>
          <div className="stepper-controls">
            <button
              type="button"
              className="range-step-btn"
              aria-label="Decrease upper cycle limit"
              onClick={() => handleMaxChange(safeMax - 1)}
            >
              <Minus size={14} />
            </button>
            <strong className="range-limit-val">{safeMax}d</strong>
            <button
              type="button"
              className="range-step-btn"
              aria-label="Increase upper cycle limit"
              onClick={() => handleMaxChange(safeMax + 1)}
            >
              <Plus size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

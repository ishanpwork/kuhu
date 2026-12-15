import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Droplets,
  HeartHandshake,
  HeartPulse,
  MessageSquare,
  Plus,
  Smile,
  Sparkles,
  Thermometer,
  Trash2,
  X,
} from 'lucide-react';
import { createEmptyLog } from '../lib/storage';
import { formatShortDate } from '../lib/dates';
import { FlowGlyph, SymptomIcon } from './SymbolIcons';
import {
  CARE_ACTION_OPTIONS,
  MOOD_OPTIONS,
  SYMPTOM_OPTIONS,
  type CyclePhase,
  type DailyLog,
  type DischargeType,
  type FlowIntensity,
  type OvulationTestResult,
  type PregnancyTestResult,
  type SexLogType,
} from '../types/cycle';

interface DailyLogSheetProps {
  dateKey: string;
  initialLog?: DailyLog;
  isActivePeriodDay?: boolean;
  cycleDay?: number | null;
  phase?: CyclePhase | null;
  customSymptoms?: string[];
  customMoods?: string[];
  onAddCustomSymptom?: (label: string) => void;
  onAddCustomMood?: (label: string) => void;
  onSave: (log: DailyLog) => void;
  onClose: () => void;
}

const FLOW_OPTIONS: Array<{ value: FlowIntensity; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'spotting', label: 'Spotting' },
  { value: 'light', label: 'Light' },
  { value: 'medium', label: 'Medium' },
  { value: 'heavy', label: 'Heavy' },
  { value: 'clots', label: 'Clots' },
];

const DISCHARGE_OPTIONS: Array<{ value: DischargeType; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'dry', label: 'Dry' },
  { value: 'sticky', label: 'Sticky' },
  { value: 'creamy', label: 'Creamy' },
  { value: 'watery', label: 'Watery' },
  { value: 'egg_white', label: 'Egg white' },
  { value: 'unusual', label: 'Unusual' },
];

const PRIMARY_SYMPTOM_COUNT = 6;
const PRIMARY_MOOD_COUNT = 4;

const PHASE_LABELS: Record<CyclePhase, string> = {
  menstrual: 'Period phase',
  follicular: 'Follicular phase',
  fertile: 'Fertile window',
  ovulation: 'Ovulation day',
  luteal: 'Luteal phase',
  pregnancy: 'Pregnancy',
};

export const DailyLogSheet: React.FC<DailyLogSheetProps> = ({
  dateKey,
  initialLog,
  isActivePeriodDay = false,
  cycleDay = null,
  phase = null,
  customSymptoms = [],
  customMoods = [],
  onAddCustomSymptom,
  onAddCustomMood,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState<DailyLog>(() => {
    const base = initialLog ?? createEmptyLog(dateKey);
    if (isActivePeriodDay && base.flow === 'none') {
      return { ...base, flow: 'medium' };
    }
    return base;
  });
  const [newSymptom, setNewSymptom] = useState('');
  const [newMood, setNewMood] = useState('');
  const [addingSymptom, setAddingSymptom] = useState(false);
  const [addingMood, setAddingMood] = useState(false);

  const allSymptoms = Array.from(
    new Set([...SYMPTOM_OPTIONS, ...customSymptoms, ...draft.symptoms])
  );
  const allMoods = Array.from(new Set([...MOOD_OPTIONS, ...customMoods, ...draft.moods]));

  const hasSecondarySymptom = draft.symptoms.some(
    (s) => !allSymptoms.slice(0, PRIMARY_SYMPTOM_COUNT).includes(s)
  );
  const hasSecondaryMood = draft.moods.some(
    (m) => !allMoods.slice(0, PRIMARY_MOOD_COUNT).includes(m)
  );
  const hasVitals =
    draft.discharge !== 'none' ||
    draft.ovulationTest !== 'none' ||
    draft.pregnancyTest !== 'none' ||
    draft.sex !== 'none' ||
    Boolean(draft.pillTaken) ||
    draft.bbtCelsius !== undefined ||
    draft.weightKg !== undefined ||
    draft.sleepHours !== undefined ||
    draft.waterGlasses !== undefined;

  const [showAllSymptoms, setShowAllSymptoms] = useState(hasSecondarySymptom || customSymptoms.length > 0);
  const [showAllMoods, setShowAllMoods] = useState(hasSecondaryMood || customMoods.length > 0);
  const [showVitals, setShowVitals] = useState(hasVitals);

  const visibleSymptoms = showAllSymptoms
    ? allSymptoms
    : allSymptoms.slice(0, PRIMARY_SYMPTOM_COUNT);
  const visibleMoods = showAllMoods ? allMoods : allMoods.slice(0, PRIMARY_MOOD_COUNT);

  const vitalsSummaryParts: string[] = [];
  if (draft.bbtCelsius !== undefined) vitalsSummaryParts.push(`${draft.bbtCelsius}°C`);
  if (draft.ovulationTest !== 'none') vitalsSummaryParts.push(`LH ${draft.ovulationTest}`);
  if (draft.discharge !== 'none') vitalsSummaryParts.push(draft.discharge.replace('_', ' '));
  if (draft.pillTaken) vitalsSummaryParts.push('Pill');

  const toggleInList = (list: string[], item: string) =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

  const handleSave = () => {
    onSave({ ...draft, updatedAt: new Date().toISOString() });
    onClose();
  };

  const handleClearDay = () => {
    onSave(createEmptyLog(dateKey));
    onClose();
  };

  const handleCommitCustomSymptom = () => {
    const clean = newSymptom.trim();
    if (!clean) {
      setAddingSymptom(false);
      return;
    }
    onAddCustomSymptom?.(clean);
    setDraft((d) => ({
      ...d,
      symptoms: d.symptoms.includes(clean) ? d.symptoms : [...d.symptoms, clean],
    }));
    setNewSymptom('');
    setAddingSymptom(false);
    setShowAllSymptoms(true);
  };

  const handleCommitCustomMood = () => {
    const clean = newMood.trim();
    if (!clean) {
      setAddingMood(false);
      return;
    }
    onAddCustomMood?.(clean);
    setDraft((d) => ({
      ...d,
      moods: d.moods.includes(clean) ? d.moods : [...d.moods, clean],
    }));
    setNewMood('');
    setAddingMood(false);
    setShowAllMoods(true);
  };

  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label={`Check-in for ${dateKey}`}>
      <div className="sheet-panel">
        <div className="sheet-header">
          <div>
            <h2 className="section-heading" style={{ margin: 0 }}>
              Check-in · {formatShortDate(dateKey)}
            </h2>
            <p className="section-sub">
              {cycleDay ? `Cycle Day ${cycleDay}` : dateKey}
              {phase ? ` · ${PHASE_LABELS[phase]}` : ''}
            </p>
          </div>
          <button type="button" className="cal-nav-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="sheet-body">
          <div>
            <span className="field-label field-label-icon">
              <Droplets size={14} aria-hidden="true" />
              Flow
            </span>
            <div className="chip-group">
              {FLOW_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`chip ${draft.flow === opt.value ? 'active menstrual' : ''}`}
                  onClick={() => setDraft((d) => ({ ...d, flow: opt.value }))}
                >
                  <FlowGlyph flow={opt.value} />
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="field-label field-label-icon">
              <HeartPulse size={14} aria-hidden="true" />
              Body signals
            </span>
            <div className="chip-group">
              {visibleSymptoms.map((symptom) => (
                <button
                  key={symptom}
                  type="button"
                  className={`chip ${draft.symptoms.includes(symptom) ? 'active' : ''}`}
                  onClick={() =>
                    setDraft((d) => ({ ...d, symptoms: toggleInList(d.symptoms, symptom) }))
                  }
                >
                  <SymptomIcon symptom={symptom} size={13} />
                  {symptom}
                </button>
              ))}
              <button
                type="button"
                className="chip"
                style={{ borderStyle: 'dashed', color: 'var(--accent-menstrual)' }}
                onClick={() => setShowAllSymptoms((v) => !v)}
              >
                {showAllSymptoms
                  ? 'Less'
                  : `+${Math.max(0, allSymptoms.length - PRIMARY_SYMPTOM_COUNT)} more`}
              </button>
              {!addingSymptom && (
                <button
                  type="button"
                  className="chip"
                  style={{ borderStyle: 'dashed', color: 'var(--ink-secondary)' }}
                  onClick={() => setAddingSymptom(true)}
                >
                  <Plus size={13} />
                  Custom
                </button>
              )}
            </div>
            {addingSymptom && (
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <input
                  type="text"
                  className="text-input"
                  placeholder="Add body signal..."
                  value={newSymptom}
                  onChange={(e) => setNewSymptom(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCommitCustomSymptom();
                  }}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ flex: '0 0 auto' }}
                  onClick={handleCommitCustomSymptom}
                >
                  Add
                </button>
              </div>
            )}
          </div>

          <div>
            <span className="field-label field-label-icon">
              <Smile size={14} aria-hidden="true" />
              Mood
            </span>
            <div className="chip-group">
              {visibleMoods.map((mood) => (
                <button
                  key={mood}
                  type="button"
                  className={`chip ${draft.moods.includes(mood) ? 'active' : ''}`}
                  onClick={() => setDraft((d) => ({ ...d, moods: toggleInList(d.moods, mood) }))}
                >
                  {mood}
                </button>
              ))}
              <button
                type="button"
                className="chip"
                style={{ borderStyle: 'dashed', color: 'var(--accent-menstrual)' }}
                onClick={() => setShowAllMoods((v) => !v)}
              >
                {showAllMoods
                  ? 'Less'
                  : `+${Math.max(0, allMoods.length - PRIMARY_MOOD_COUNT)} more`}
              </button>
              {!addingMood && (
                <button
                  type="button"
                  className="chip"
                  style={{ borderStyle: 'dashed', color: 'var(--ink-secondary)' }}
                  onClick={() => setAddingMood(true)}
                >
                  <Plus size={13} />
                  Custom
                </button>
              )}
            </div>
            {addingMood && (
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <input
                  type="text"
                  className="text-input"
                  placeholder="Add mood..."
                  value={newMood}
                  onChange={(e) => setNewMood(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCommitCustomMood();
                  }}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ flex: '0 0 auto' }}
                  onClick={handleCommitCustomMood}
                >
                  Add
                </button>
              </div>
            )}
          </div>

          {/* Progressive Disclosure: Vitals, BBT, Tests & Fluid */}
          <div className="sheet-accordion">
            <button
              type="button"
              className="accordion-trigger"
              style={{ padding: '12px 14px' }}
              aria-expanded={showVitals}
              onClick={() => setShowVitals((v) => !v)}
            >
              <span className="accordion-title-wrap">
                <Thermometer size={16} aria-hidden="true" />
                <span>
                  <span className="accordion-title">Vitals, BBT &amp; tests</span>
                  <span className="accordion-sub">
                    {vitalsSummaryParts.length > 0
                      ? vitalsSummaryParts.join(' · ')
                      : 'Fluid, BBT, LH, intimacy, sleep, pill'}
                  </span>
                </span>
              </span>
              {showVitals ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
            </button>

            {showVitals && (
              <div className="sheet-accordion-body">
                <div>
                  <span className="field-label field-label-icon">
                    <Sparkles size={14} aria-hidden="true" />
                    Fluid
                  </span>
                  <div className="chip-group">
                    {DISCHARGE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`chip ${draft.discharge === opt.value ? 'active fertile' : ''}`}
                        onClick={() => setDraft((d) => ({ ...d, discharge: opt.value }))}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="input-row">
                  <div>
                    <label className="field-label" htmlFor="ovul-test">
                      LH test
                    </label>
                    <select
                      id="ovul-test"
                      className="select-input"
                      value={draft.ovulationTest}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          ovulationTest: e.target.value as OvulationTestResult,
                        }))
                      }
                    >
                      <option value="none">—</option>
                      <option value="negative">Negative</option>
                      <option value="positive">Positive</option>
                    </select>
                  </div>
                  <div>
                    <label className="field-label" htmlFor="preg-test">
                      Pregnancy test
                    </label>
                    <select
                      id="preg-test"
                      className="select-input"
                      value={draft.pregnancyTest}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          pregnancyTest: e.target.value as PregnancyTestResult,
                        }))
                      }
                    >
                      <option value="none">—</option>
                      <option value="negative">Negative</option>
                      <option value="faint">Faint line</option>
                      <option value="positive">Positive</option>
                    </select>
                  </div>
                </div>

                <div className="input-row">
                  <div>
                    <label className="field-label" htmlFor="bbt-input">
                      BBT (°C)
                    </label>
                    <input
                      id="bbt-input"
                      type="number"
                      step="0.01"
                      min="35"
                      max="40"
                      placeholder="36.45"
                      className="text-input"
                      value={draft.bbtCelsius ?? ''}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          bbtCelsius: e.target.value ? Number(e.target.value) : undefined,
                        }))
                      }
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="pill-log">
                      Daily pill
                    </label>
                    <button
                      id="pill-log"
                      type="button"
                      className={`chip ${draft.pillTaken ? 'active fertile' : ''}`}
                      style={{ width: '100%', minHeight: 44, justifyContent: 'center' }}
                      onClick={() => setDraft((d) => ({ ...d, pillTaken: !d.pillTaken }))}
                    >
                      {draft.pillTaken ? 'Taken today' : 'Mark taken'}
                    </button>
                  </div>
                </div>

                <div className="input-row">
                  <div>
                    <label className="field-label" htmlFor="sex-log">
                      Intimacy
                    </label>
                    <select
                      id="sex-log"
                      className="select-input"
                      value={draft.sex}
                      onChange={(e) => setDraft((d) => ({ ...d, sex: e.target.value as SexLogType }))}
                    >
                      <option value="none">—</option>
                      <option value="protected">Protected</option>
                      <option value="unprotected">Unprotected</option>
                      <option value="high_drive">High drive</option>
                      <option value="low_drive">Low drive</option>
                    </select>
                  </div>
                  <div>
                    <label className="field-label" htmlFor="weight-input">
                      Weight (kg)
                    </label>
                    <input
                      id="weight-input"
                      type="number"
                      step="0.1"
                      min="25"
                      max="250"
                      placeholder="56.0"
                      className="text-input"
                      value={draft.weightKg ?? ''}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          weightKg: e.target.value ? Number(e.target.value) : undefined,
                        }))
                      }
                    />
                  </div>
                </div>

                <div className="input-row">
                  <div>
                    <label className="field-label" htmlFor="sleep-input">
                      Sleep (hrs)
                    </label>
                    <input
                      id="sleep-input"
                      type="number"
                      step="0.5"
                      min="0"
                      max="24"
                      placeholder="7.5"
                      className="text-input"
                      value={draft.sleepHours ?? ''}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          sleepHours: e.target.value ? Number(e.target.value) : undefined,
                        }))
                      }
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="water-input">
                      Water
                    </label>
                    <input
                      id="water-input"
                      type="number"
                      min="0"
                      max="30"
                      placeholder="7"
                      className="text-input"
                      value={draft.waterGlasses ?? ''}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          waterGlasses: e.target.value ? Number(e.target.value) : undefined,
                        }))
                      }
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

            <div>
              <span className="field-label field-label-icon">
                <HeartHandshake size={14} aria-hidden="true" />
                Care &amp; comfort
                {draft.careUpdatedBy ? ` · Helper: ${draft.careUpdatedBy}` : ''}
              </span>
              <div className="chip-group">
                {CARE_ACTION_OPTIONS.map((care) => {
                  const selected = (draft.careActions ?? []).includes(care);
                  return (
                    <button
                      key={care}
                      type="button"
                      className={`chip ${selected ? 'active fertile' : ''}`}
                      onClick={() =>
                        setDraft((d) => ({
                          ...d,
                          careActions: toggleInList(d.careActions ?? [], care),
                        }))
                      }
                    >
                      {care}
                    </button>
                  );
                })}
              </div>
            </div>

          <div>
            <label className="field-label field-label-icon" htmlFor="notes-input">
              <MessageSquare size={14} aria-hidden="true" />
              Note
            </label>
            <textarea
              id="notes-input"
              rows={2}
              className="textarea-input"
              placeholder="Tea, cravings, energy..."
              value={draft.notes}
              onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
            />
          </div>

          <div className="hero-actions" style={{ marginTop: 0 }}>
            {initialLog && (
              <button
                type="button"
                className="btn-secondary"
                style={{ flex: '0 0 auto', color: 'var(--accent-menstrual)' }}
                onClick={handleClearDay}
                aria-label="Clear day log"
              >
                <Trash2 size={16} />
                Clear
              </button>
            )}
            <button type="button" className="btn-primary" onClick={handleSave}>
              Save check-in
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import {
  Activity,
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
  Wind,
  X,
} from 'lucide-react';
import { createEmptyLog } from '../lib/storage';
import { formatShortDate } from '../lib/dates';
import { FlowGlyph, SymptomIcon } from './SymbolIcons';
import {
  ACTIVITY_OPTIONS,
  CARE_ACTION_OPTIONS,
  MOOD_OPTIONS,
  SYMPTOM_OPTIONS,
  TRIGGER_OPTIONS,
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
  allLogs?: DailyLog[];
  isActivePeriodDay?: boolean;
  cycleDay?: number | null;
  phase?: CyclePhase | null;
  customSymptoms?: string[];
  customMoods?: string[];
  customTriggers?: string[];
  customActivities?: string[];
  onAddCustomSymptom?: (label: string) => void;
  onAddCustomMood?: (label: string) => void;
  onAddCustomTrigger?: (label: string) => void;
  onAddCustomActivity?: (label: string) => void;
  onSave: (log: DailyLog) => void | Promise<void>;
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
const PRIMARY_MOOD_COUNT = 5;
const PRIMARY_TRIGGER_COUNT = 4;
const PRIMARY_ACTIVITY_COUNT = 4;

const PHASE_LABELS: Record<CyclePhase, string> = {
  menstrual: 'Menstrual phase',
  follicular: 'Follicular phase (estimated)',
  fertile: 'Follicular phase (estimated)',
  ovulation: 'Ovulation phase (estimated)',
  luteal: 'Luteal phase (estimated)',
  pregnancy: 'Pregnancy',
};

function sortByLogFrequency(
  baseOptions: readonly string[],
  customOptions: string[],
  selectedOptions: string[],
  logs: DailyLog[],
  pick: (log: DailyLog) => string[] | undefined
): string[] {
  const counts = new Map<string, number>();
  for (const log of logs) {
    for (const item of pick(log) ?? []) {
      counts.set(item, (counts.get(item) ?? 0) + 1);
    }
  }
  const unique = Array.from(new Set([...baseOptions, ...customOptions, ...selectedOptions]));
  const baseIndex = new Map<string, number>();
  unique.forEach((item, idx) => baseIndex.set(item, idx));

  return unique.sort((a, b) => {
    const diff = (counts.get(b) ?? 0) - (counts.get(a) ?? 0);
    if (diff !== 0) return diff;
    return (baseIndex.get(a) ?? 0) - (baseIndex.get(b) ?? 0);
  });
}

interface TagPickerSectionProps {
  label: string;
  icon: React.ReactNode;
  options: string[];
  selected: string[];
  primaryCount: number;
  expanded: boolean;
  onToggleExpand: () => void;
  onToggleItem: (item: string) => void;
  adding: boolean;
  newValue: string;
  placeholder: string;
  onStartAdding: () => void;
  onChangeNewValue: (val: string) => void;
  onCommitNewValue: () => void;
  renderIcon?: (item: string) => React.ReactNode;
  activeClass?: string;
}

const TagPickerSection: React.FC<TagPickerSectionProps> = ({
  label,
  icon,
  options,
  selected,
  primaryCount,
  expanded,
  onToggleExpand,
  onToggleItem,
  adding,
  newValue,
  placeholder,
  onStartAdding,
  onChangeNewValue,
  onCommitNewValue,
  renderIcon,
  activeClass = '',
}) => {
  const visible = expanded ? options : options.slice(0, primaryCount);
  const hiddenCount = Math.max(0, options.length - primaryCount);

  return (
    <div>
      <span className="field-label field-label-icon">
        {icon}
        {label}
      </span>
      <div className="chip-group">
        {visible.map((item) => (
          <button
            key={item}
            type="button"
            className={`chip ${selected.includes(item) ? `active ${activeClass}`.trim() : ''}`}
            aria-pressed={selected.includes(item)}
            onClick={() => onToggleItem(item)}
          >
            {renderIcon?.(item)}
            {item}
          </button>
        ))}
        {hiddenCount > 0 && (
          <button
            type="button"
            className="chip"
            style={{ borderStyle: 'dashed', color: 'var(--accent-menstrual)' }}
            onClick={onToggleExpand}
          >
            {expanded ? 'Less' : `+${hiddenCount} more`}
          </button>
        )}
        {!adding && (
          <button
            type="button"
            className="chip"
            style={{ borderStyle: 'dashed', color: 'var(--ink-secondary)' }}
            onClick={onStartAdding}
          >
            <Plus size={13} />
            Custom
          </button>
        )}
      </div>
      {adding && (
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input
            type="text"
            className="text-input"
            placeholder={placeholder}
            value={newValue}
            onChange={(e) => onChangeNewValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onCommitNewValue();
            }}
          />
          <button
            type="button"
            className="btn-secondary"
            style={{ flex: '0 0 auto' }}
            onClick={onCommitNewValue}
          >
            Add
          </button>
        </div>
      )}
    </div>
  );
};

export const DailyLogSheet: React.FC<DailyLogSheetProps> = ({
  dateKey,
  initialLog,
  allLogs = [],
  isActivePeriodDay = false,
  cycleDay = null,
  phase = null,
  customSymptoms = [],
  customMoods = [],
  customTriggers = [],
  customActivities = [],
  onAddCustomSymptom,
  onAddCustomMood,
  onAddCustomTrigger,
  onAddCustomActivity,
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

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [newSymptom, setNewSymptom] = useState('');
  const [newMood, setNewMood] = useState('');
  const [newTrigger, setNewTrigger] = useState('');
  const [newActivity, setNewActivity] = useState('');
  const [addingSymptom, setAddingSymptom] = useState(false);
  const [addingMood, setAddingMood] = useState(false);
  const [addingTrigger, setAddingTrigger] = useState(false);
  const [addingActivity, setAddingActivity] = useState(false);

  const allSymptoms = useMemo(
    () => sortByLogFrequency(SYMPTOM_OPTIONS, customSymptoms, draft.symptoms, allLogs, (l) => l.symptoms),
    [customSymptoms, draft.symptoms, allLogs]
  );
  const allMoods = useMemo(
    () => sortByLogFrequency(MOOD_OPTIONS, customMoods, draft.moods, allLogs, (l) => l.moods),
    [customMoods, draft.moods, allLogs]
  );
  const allTriggers = useMemo(
    () => sortByLogFrequency(TRIGGER_OPTIONS, customTriggers, draft.triggers ?? [], allLogs, (l) => l.triggers),
    [customTriggers, draft.triggers, allLogs]
  );
  const allActivities = useMemo(
    () => sortByLogFrequency(ACTIVITY_OPTIONS, customActivities, draft.activities ?? [], allLogs, (l) => l.activities),
    [customActivities, draft.activities, allLogs]
  );

  const hasSecondarySymptom = draft.symptoms.some(
    (s) => !allSymptoms.slice(0, PRIMARY_SYMPTOM_COUNT).includes(s)
  );
  const hasSecondaryMood = draft.moods.some(
    (m) => !allMoods.slice(0, PRIMARY_MOOD_COUNT).includes(m)
  );
  const hasSecondaryTrigger = (draft.triggers ?? []).some(
    (t) => !allTriggers.slice(0, PRIMARY_TRIGGER_COUNT).includes(t)
  );
  const hasSecondaryActivity = (draft.activities ?? []).some(
    (a) => !allActivities.slice(0, PRIMARY_ACTIVITY_COUNT).includes(a)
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
    draft.waterLitres !== undefined;

  const [showAllSymptoms, setShowAllSymptoms] = useState(
    hasSecondarySymptom || customSymptoms.length > 0
  );
  const [showAllMoods, setShowAllMoods] = useState(hasSecondaryMood || customMoods.length > 0);
  const [showAllTriggers, setShowAllTriggers] = useState(
    hasSecondaryTrigger || customTriggers.length > 0
  );
  const [showAllActivities, setShowAllActivities] = useState(
    hasSecondaryActivity || customActivities.length > 0
  );
  const [showVitals, setShowVitals] = useState(hasVitals);

  const vitalsSummaryParts: string[] = [];
  if (draft.bbtCelsius !== undefined) vitalsSummaryParts.push(`${draft.bbtCelsius}°C`);
  if (draft.waterLitres !== undefined) vitalsSummaryParts.push(`${draft.waterLitres} L`);
  if (draft.weightKg !== undefined) vitalsSummaryParts.push(`${draft.weightKg} kg`);
  if (draft.ovulationTest !== 'none') vitalsSummaryParts.push(`LH ${draft.ovulationTest}`);
  if (draft.discharge !== 'none') vitalsSummaryParts.push(draft.discharge.replace('_', ' '));
  if (draft.pillTaken) vitalsSummaryParts.push('Pill');

  const toggleInList = (list: string[], item: string) =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

  // Keep the sheet open until the IndexedDB transaction has committed; closing
  // immediately made a fast reload lose a just-saved symptom.
  const saveAndClose = async (log: DailyLog) => {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(log);
      onClose();
    } catch {
      setSaveError('Could not save this entry. Your changes are still here; please try again.');
    } finally {
      setSaving(false);
    }
  };
  const handleSave = () => void saveAndClose({ ...draft, updatedAt: new Date().toISOString() });
  const handleClearDay = () => void saveAndClose(createEmptyLog(dateKey));

  const commitCustom = (
    raw: string,
    setRaw: (v: string) => void,
    setAdding: (v: boolean) => void,
    setExpanded: (v: boolean) => void,
    onAdd?: (label: string) => void,
    field: 'symptoms' | 'moods' | 'triggers' | 'activities' = 'symptoms'
  ) => {
    const clean = raw.trim();
    if (!clean) {
      setAdding(false);
      return;
    }
    onAdd?.(clean);
    setDraft((d) => {
      const existing = d[field] ?? [];
      return {
        ...d,
        [field]: existing.includes(clean) ? existing : [...existing, clean],
      };
    });
    setRaw('');
    setAdding(false);
    setExpanded(true);
  };

  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label={`Symptoms for ${dateKey}`}>
      <div className="sheet-panel">
        <div className="sheet-header">
          <div>
            <h2 className="section-heading" style={{ margin: 0 }}>
              Symptoms · {formatShortDate(dateKey)}
            </h2>
            <p className="section-sub">
              {cycleDay ? `Cycle Day ${cycleDay}` : dateKey}
              {phase ? ` · ${PHASE_LABELS[phase]}` : ''}
            </p>
          </div>
          <button type="button" className="cal-nav-btn" onClick={onClose} disabled={saving} aria-label="Close">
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
                  aria-pressed={draft.flow === opt.value}
                  onClick={() => setDraft((d) => ({ ...d, flow: opt.value }))}
                >
                  <FlowGlyph flow={opt.value} />
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <TagPickerSection
            label="Body signals"
            icon={<HeartPulse size={14} aria-hidden="true" />}
            options={allSymptoms}
            selected={draft.symptoms}
            primaryCount={PRIMARY_SYMPTOM_COUNT}
            expanded={showAllSymptoms}
            onToggleExpand={() => setShowAllSymptoms((v) => !v)}
            onToggleItem={(item) =>
              setDraft((d) => ({ ...d, symptoms: toggleInList(d.symptoms, item) }))
            }
            adding={addingSymptom}
            newValue={newSymptom}
            placeholder="Add body signal..."
            onStartAdding={() => setAddingSymptom(true)}
            onChangeNewValue={setNewSymptom}
            onCommitNewValue={() =>
              commitCustom(
                newSymptom,
                setNewSymptom,
                setAddingSymptom,
                setShowAllSymptoms,
                onAddCustomSymptom,
                'symptoms'
              )
            }
            renderIcon={(item) => <SymptomIcon symptom={item} size={13} />}
          />

          <TagPickerSection
            label="Mood"
            icon={<Smile size={14} aria-hidden="true" />}
            options={allMoods}
            selected={draft.moods}
            primaryCount={PRIMARY_MOOD_COUNT}
            expanded={showAllMoods}
            onToggleExpand={() => setShowAllMoods((v) => !v)}
            onToggleItem={(item) =>
              setDraft((d) => ({ ...d, moods: toggleInList(d.moods, item) }))
            }
            adding={addingMood}
            newValue={newMood}
            placeholder="Add mood..."
            onStartAdding={() => setAddingMood(true)}
            onChangeNewValue={setNewMood}
            onCommitNewValue={() =>
              commitCustom(
                newMood,
                setNewMood,
                setAddingMood,
                setShowAllMoods,
                onAddCustomMood,
                'moods'
              )
            }
          />

          <TagPickerSection
            label="Life & triggers"
            icon={<Wind size={14} aria-hidden="true" />}
            options={allTriggers}
            selected={draft.triggers ?? []}
            primaryCount={PRIMARY_TRIGGER_COUNT}
            expanded={showAllTriggers}
            onToggleExpand={() => setShowAllTriggers((v) => !v)}
            onToggleItem={(item) =>
              setDraft((d) => ({ ...d, triggers: toggleInList(d.triggers ?? [], item) }))
            }
            adding={addingTrigger}
            newValue={newTrigger}
            placeholder="Add trigger (e.g. Travel)..."
            onStartAdding={() => setAddingTrigger(true)}
            onChangeNewValue={setNewTrigger}
            onCommitNewValue={() =>
              commitCustom(
                newTrigger,
                setNewTrigger,
                setAddingTrigger,
                setShowAllTriggers,
                onAddCustomTrigger,
                'triggers'
              )
            }
          />

          <TagPickerSection
            label="Movement & activity"
            icon={<Activity size={14} aria-hidden="true" />}
            options={allActivities}
            selected={draft.activities ?? []}
            primaryCount={PRIMARY_ACTIVITY_COUNT}
            expanded={showAllActivities}
            onToggleExpand={() => setShowAllActivities((v) => !v)}
            onToggleItem={(item) =>
              setDraft((d) => ({ ...d, activities: toggleInList(d.activities ?? [], item) }))
            }
            adding={addingActivity}
            newValue={newActivity}
            placeholder="Add movement (e.g. Pilates)..."
            onStartAdding={() => setAddingActivity(true)}
            onChangeNewValue={setNewActivity}
            onCommitNewValue={() =>
              commitCustom(
                newActivity,
                setNewActivity,
                setAddingActivity,
                setShowAllActivities,
                onAddCustomActivity,
                'activities'
              )
            }
            activeClass="fertile"
          />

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
                      : 'Fluid, BBT, LH, intimacy, water (L), sleep, pill'}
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
                      placeholder="65.0"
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
                      Water (L)
                    </label>
                    <input
                      id="water-input"
                      type="number"
                      step="0.05"
                      min="0"
                      max="15"
                      placeholder="1.5"
                      className="text-input"
                      value={draft.waterLitres ?? ''}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          waterLitres: e.target.value ? Number(e.target.value) : undefined,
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

          {saveError && <p role="alert" className="section-sub">{saveError}</p>}
          <div className="hero-actions" style={{ marginTop: 0 }}>
            {initialLog && (
              <button
                type="button"
                className="btn-secondary"
                style={{ flex: '0 0 auto', color: 'var(--accent-menstrual)' }}
                onClick={handleClearDay}
                disabled={saving}
                aria-label="Clear day log"
              >
                <Trash2 size={16} />
                Clear
              </button>
            )}
            <button type="button" className="btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? 'Saving…' : 'Save symptoms'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

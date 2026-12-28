import React, { useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, HeartHandshake, Lock, Minus, Plus, Smartphone, Sparkles, Upload } from 'lucide-react';
import { addDays, formatDateRangeNoYear, formatShortDate, todayKey } from '../lib/dates';
import { computePrediction } from '../lib/predictions';
import { parseCycleExportFiles } from '../lib/cycleImport';
import { createCareCircleConfig } from '../lib/careCircle';
import { createEmptyLog, hashPin } from '../lib/storage';
import { CycleRangePicker } from './CycleRangePicker';
import { MascotCompanion } from './MascotCompanion';
import { APP_CONFIG } from '../config/appConfig';
import {
  CARE_ROLE_LABELS,
  type AppBackup,
  type CareRole,
  type CopyTone,
  type DailyLog,
  type ThemeId,
  type UserGoal,
  type UserSettings,
} from '../types/cycle';

interface OnboardingFlowProps {
  initialSettings: UserSettings;
  onComplete: (nextSettings: UserSettings, initialLogs: DailyLog[]) => Promise<void>;
  onImportBackup: (backup: AppBackup) => Promise<void>;
  onTryDemo?: () => Promise<void>;
}

const GOAL_CARDS: Array<{ id: UserGoal; title: string; subtitle: string }> = [
  {
    id: 'track_cycle',
    title: 'Track my cycle',
    subtitle: 'Know when to pack pads, snacks, and boundaries.',
  },
  {
    id: 'get_pregnant',
    title: 'Trying to conceive',
    subtitle: 'Spotlight fertile windows, LH peaks, and morning BBT.',
  },
  {
    id: 'track_pregnancy',
    title: 'Track pregnancy',
    subtitle: 'Week-by-week countdown and gentle symptom notes.',
  },
  {
    id: 'perimenopause',
    title: 'Perimenopause',
    subtitle: 'Track shifting rhythms, hot flashes, and sleep patterns.',
  },
];

export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({
  initialSettings,
  onComplete,
  onImportBackup,
  onTryDemo,
}) => {
  const [step, setStep] = useState<number>(0);
  const [displayName, setDisplayName] = useState(
    initialSettings.displayName === APP_CONFIG.defaultRecipientName ? '' : initialSettings.displayName
  );
  const [theme, setTheme] = useState<ThemeId>(initialSettings.theme);
  const [copyTone, setCopyTone] = useState<CopyTone>(initialSettings.copyTone);
  const [goal, setGoal] = useState<UserGoal>(initialSettings.goal);
  const [dueDate, setDueDate] = useState(initialSettings.pregnancyDueDate ?? '');
  const [cycleMin, setCycleMin] = useState(
    initialSettings.cycleLengthMin ?? Math.max(18, initialSettings.defaultCycleLength - 2)
  );
  const [cycleMax, setCycleMax] = useState(
    initialSettings.cycleLengthMax ?? Math.min(60, initialSettings.defaultCycleLength + 2)
  );
  const [periodLength, setPeriodLength] = useState(initialSettings.defaultPeriodLength);
  const [lastPeriodStart, setLastPeriodStart] = useState<string>('');
  const [pinDraft, setPinDraft] = useState('');
  const [carerName, setCarerName] = useState(initialSettings.careCircle?.carerName ?? '');
  const [careRole, setCareRole] = useState<CareRole>(initialSettings.careCircle?.role ?? 'partner');
  const [customNote, setCustomNote] = useState(
    initialSettings.customNote ?? APP_CONFIG.defaultPepNote
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const today = todayKey();
  const cleanName = displayName.trim() || APP_CONFIG.defaultRecipientName;
  const hasPersonalName = cleanName.toLowerCase() !== 'friend';

  const previewLogs = useMemo<DailyLog[]>(() => {
    if (!lastPeriodStart || goal === 'track_pregnancy') return [];
    const logs: DailyLog[] = [];
    for (let i = 0; i < periodLength; i += 1) {
      const date = addDays(lastPeriodStart, i);
      if (date <= today) {
        logs.push({
          ...createEmptyLog(date),
          flow: i <= 1 ? 'medium' : 'light',
        });
      }
    }
    return logs;
  }, [lastPeriodStart, periodLength, goal, today]);

  const previewCycleMid = Math.round((cycleMin + cycleMax) / 2);

  const previewSettings: UserSettings = useMemo(
    () => ({
      ...initialSettings,
      displayName: cleanName,
      theme,
      copyTone,
      goal,
      pregnancyDueDate: goal === 'track_pregnancy' ? dueDate || undefined : undefined,
      defaultCycleLength: previewCycleMid,
      cycleLengthMin: cycleMin,
      cycleLengthMax: cycleMax,
      cycleLengthRangeConfigured: true,
      defaultPeriodLength: periodLength,
      customNote: customNote.trim() || undefined,
      onboardingCompleted: true,
      namePromptCompleted: Boolean(displayName.trim()),
      careCirclePromptCompleted: true,
    }),
    [
      initialSettings,
      cleanName,
      theme,
      copyTone,
      goal,
      dueDate,
      previewCycleMid,
      cycleMin,
      cycleMax,
      periodLength,
      customNote,
    ]
  );

  const previewPrediction = useMemo(
    () => computePrediction(previewLogs, previewSettings, today),
    [previewLogs, previewSettings, today]
  );

  const handleFinish = async () => {
    if (submitting) return;
    setErrorMsg(null);
    if (pinDraft.length > 0 && !/^\d{4}$/.test(pinDraft)) {
      setErrorMsg('Enter all 4 digits for your PIN, or leave it blank.');
      return;
    }

    setSubmitting(true);
    try {
      const finalSettings: UserSettings = { ...previewSettings };
      if (/^\d{4}$/.test(pinDraft)) {
        const { hash, salt } = await hashPin(pinDraft);
        finalSettings.pinHash = hash;
        finalSettings.pinSalt = salt;
      }
      if (carerName.trim()) {
        finalSettings.careCircle = await createCareCircleConfig(carerName, careRole);
      }
      await onComplete(finalSettings, previewLogs);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkipToJournal = async () => {
    setSubmitting(true);
    try {
      await onComplete({ ...initialSettings, displayName: cleanName, onboardingCompleted: true }, []);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    if (fileList.length === 0) return;
    try {
      const payloads = await Promise.all(
        fileList.map(async (f) => ({ name: f.name, text: await f.text() }))
      );
      const result = parseCycleExportFiles(payloads, initialSettings);
      await onImportBackup(result.backup);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not read those backup files.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="onboarding-shell" role="main" aria-label="Welcome setup">
      <div className="onboarding-top">
        {step > 0 ? (
          <button
            type="button"
            className="onboarding-icon-btn"
            onClick={() => {
              setErrorMsg(null);
              setStep((s) => Math.max(0, s - 1));
            }}
            aria-label="Previous step"
          >
            <ArrowLeft size={18} />
          </button>
        ) : (
          <div style={{ width: 36 }} />
        )}

        <div className="onboarding-dots" aria-label={`Step ${step + 1} of 6`}>
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <span
              key={idx}
              className={`onboarding-step-pill ${idx === step ? 'active' : idx < step ? 'done' : ''}`}
            />
          ))}
        </div>

        <button type="button" className="onboarding-skip-btn" onClick={handleSkipToJournal}>
          Skip
        </button>
      </div>

      <div className="onboarding-body">
        {step === 0 && (
          <div className="onboarding-step onboarding-welcome">
            <div className="celestial-emblem" aria-hidden="true">
              <MascotCompanion phase={null} mood="happy" size={116} />
            </div>

            <h1 className="onboarding-title">
              {hasPersonalName
                ? `Welcome to ${cleanName}'s ${APP_CONFIG.appName}`
                : `Welcome to ${APP_CONFIG.appName}`}
            </h1>
            <p className="onboarding-copy">
              A calm, private corner built just for you. No subscriptions, no weird ads, and zero
              data ever leaves your phone.
            </p>

            <div className="onboarding-perks">
              <div className="perk-row">
                <Sparkles size={16} color="#D4A24C" />
                <span>Smart cycle, ovulation &amp; BBT predictions on-device</span>
              </div>
              <div className="perk-row">
                <Lock size={16} color="#AEEBE8" />
                <span>100% offline IndexedDB storage + optional secret PIN</span>
              </div>
              <div className="perk-row">
                <Smartphone size={16} color="#FFC3D2" />
                <span>Save to iPhone Home Screen—free forever, never expires</span>
              </div>
            </div>

            <div className="onboarding-footer-stack">
              <button type="button" className="btn-primary" onClick={() => setStep(1)}>
                Let&apos;s set it up
                <ArrowRight size={17} />
              </button>
              {onTryDemo && (
                <button
                  type="button"
                  className="btn-celestial-ghost"
                  disabled={submitting}
                  onClick={async () => {
                    if (submitting) return;
                    setSubmitting(true);
                    try {
                      await onTryDemo();
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                >
                  <Sparkles size={16} />
                  Preview with sample data
                </button>
              )}
              <button
                type="button"
                className="btn-celestial-ghost"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={16} />
                Import Cycle Data / Apple Health
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".json,.csv,.xml,.txt,application/json,text/csv,text/plain,text/xml,application/xml"
                hidden
                onChange={handleRestoreFile}
              />
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="onboarding-step">
            <h1 className="onboarding-title">What chapter are we tracking?</h1>
            <p className="onboarding-copy">
              Pick what fits right now—you can switch chapters anytime in Settings.
            </p>

            <div className="goal-card-list">
              {GOAL_CARDS.map((card) => {
                const selected = goal === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    className={`onboarding-choice-card ${selected ? 'selected' : ''}`}
                    onClick={() => setGoal(card.id)}
                  >
                    <div>
                      <div className="choice-title">{card.title}</div>
                      <div className="choice-sub">{card.subtitle}</div>
                    </div>
                    <span className={`choice-check ${selected ? 'selected' : ''}`}>
                      {selected && <Check size={14} />}
                    </span>
                  </button>
                );
              })}
            </div>

            {goal === 'track_pregnancy' && (
              <div className="onboarding-card-box">
                <label className="onboarding-label" htmlFor="onboard-due-date">
                  Estimated due date
                </label>
                <input
                  id="onboard-due-date"
                  type="date"
                  className="onboarding-input"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
                <label className="onboarding-label" htmlFor="onboard-lmp-date" style={{ marginTop: 10 }}>
                  Or first day of last period (calculates due date)
                </label>
                <input
                  id="onboard-lmp-date"
                  type="date"
                  max={today}
                  className="onboarding-input"
                  value={dueDate ? addDays(dueDate, -280) : ''}
                  onChange={(e) =>
                    setDueDate(e.target.value ? addDays(e.target.value, 280) : '')
                  }
                />
              </div>
            )}

            <div className="onboarding-footer-stack">
              <button type="button" className="btn-primary" onClick={() => setStep(2)}>
                Continue
                <ArrowRight size={17} />
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="onboarding-step">
            <h1 className="onboarding-title">Your usual rhythm</h1>
            <p className="onboarding-copy">
              Rough guesses are totally fine—your predictions learn and adapt with every check-in.
            </p>

            <div className="onboarding-card-box">
              <CycleRangePicker
                minVal={cycleMin}
                maxVal={cycleMax}
                variant="dark"
                onChange={(nextMin, nextMax) => {
                  setCycleMin(nextMin);
                  setCycleMax(nextMax);
                }}
              />

              <div className="stepper-divider" />

              <div className="stepper-row">
                <div>
                  <div className="choice-title">Period length</div>
                  <div className="choice-sub">Typical bleeding days</div>
                </div>
                <div className="stepper-controls">
                  <button
                    type="button"
                    className="stepper-btn"
                    aria-label="Decrease period length"
                    onClick={() => setPeriodLength((v) => Math.max(1, v - 1))}
                  >
                    <Minus size={16} />
                  </button>
                  <span className="stepper-val">{periodLength}d</span>
                  <button
                    type="button"
                    className="stepper-btn"
                    aria-label="Increase period length"
                    onClick={() => setPeriodLength((v) => Math.min(12, v + 1))}
                  >
                    <Plus size={16} />
                  </button>
                </div>
              </div>
            </div>

            {goal !== 'track_pregnancy' && (
              <div className="onboarding-card-box">
                <label className="onboarding-label" htmlFor="onboard-last-period">
                  When did your last period start?
                </label>
                <div className="chip-group" style={{ marginBottom: 10 }}>
                  {[
                    { label: 'Today', date: today },
                    { label: 'Yesterday', date: addDays(today, -1) },
                    { label: '7 days ago', date: addDays(today, -7) },
                    { label: '14 days ago', date: addDays(today, -14) },
                    { label: 'Not sure yet', date: '' },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      className={`onboarding-chip ${lastPeriodStart === opt.date ? 'active' : ''}`}
                      onClick={() => setLastPeriodStart(opt.date)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <input
                  id="onboard-last-period"
                  type="date"
                  max={today}
                  className="onboarding-input"
                  value={lastPeriodStart}
                  onChange={(e) => setLastPeriodStart(e.target.value)}
                />
              </div>
            )}

            <div className="onboarding-footer-stack">
              <button type="button" className="btn-primary" onClick={() => setStep(3)}>
                Next
                <ArrowRight size={17} />
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="onboarding-step">
            <h1 className="onboarding-title">Make it truly yours</h1>
            <p className="onboarding-copy">
              Add a personal reminder note and an optional 4-digit PIN to keep nosy eyes out.
            </p>

            <div className="onboarding-card-box">
              <label className="onboarding-label" htmlFor="onboard-name">
                Your name
              </label>
              <input
                id="onboard-name"
                type="text"
                autoComplete="given-name"
                placeholder="Type your first name..."
                className="onboarding-input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />

              <label className="onboarding-label" htmlFor="onboard-note" style={{ marginTop: 12 }}>
                Daily pep note (shows on quiet days)
              </label>
              <textarea
                id="onboard-note"
                rows={2}
                className="onboarding-input"
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
              />

              <span className="onboarding-label" style={{ marginTop: 12 }}>
                Color style
              </span>
              <div className="chip-group">
                {(
                  [
                    { id: 'rose_cream', label: 'Editorial Blush' },
                    { id: 'celestial', label: 'Lavender & Celestial' },
                    { id: 'peach_butter', label: 'Peach & Butter' },
                    { id: 'minimal_chic', label: 'Minimalist Chic' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`onboarding-chip ${theme === t.id ? 'active' : ''}`}
                    onClick={() => {
                      setTheme(t.id);
                      document.documentElement.setAttribute('data-theme', t.id);
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <span className="onboarding-label" style={{ marginTop: 12 }}>
                Copy vibe
              </span>
              <div className="chip-group">
                {(
                  [
                    { id: 'warm_cheeky', label: 'Warm & cheeky' },
                    { id: 'sweet_cozy', label: 'Sweet & cozy' },
                    { id: 'sassy_funny', label: 'Sassy & funny' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`onboarding-chip ${copyTone === t.id ? 'active' : ''}`}
                    onClick={() => setCopyTone(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="onboarding-card-box">
              <label className="onboarding-label" htmlFor="onboard-pin">
                Optional 4-digit secret PIN
              </label>
              <input
                id="onboard-pin"
                type="password"
                inputMode="numeric"
                maxLength={4}
                placeholder="Leave blank for no lock"
                className="onboarding-input"
                value={pinDraft}
                onChange={(e) => {
                  setErrorMsg(null);
                  setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4));
                }}
              />
            </div>

            {errorMsg && <p className="onboarding-error">{errorMsg}</p>}

            <div className="onboarding-footer-stack">
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  if (pinDraft.length > 0 && !/^\d{4}$/.test(pinDraft)) {
                    setErrorMsg('Enter all 4 digits for your PIN, or leave it blank.');
                    return;
                  }
                  setStep(4);
                }}
              >
                Next
                <ArrowRight size={17} />
              </button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="onboarding-step">
            <h1 className="onboarding-title">Optional: 1-person Care Circle</h1>
            <p className="onboarding-copy">
              Invite one trusted person (partner, mom, or friend) to help log flow, symptoms, and
              comfort care—without ever seeing your private notes.
            </p>

            <div className="onboarding-card-box">
              <label className="onboarding-label" htmlFor="onboard-carer-name">
                Helper&apos;s name (1 slot)
              </label>
              <input
                id="onboard-carer-name"
                type="text"
                placeholder="e.g. Aarav, Mom, Maya (or leave blank)"
                className="onboarding-input"
                value={carerName}
                onChange={(e) => setCarerName(e.target.value)}
              />

              <span className="onboarding-label" style={{ marginTop: 12 }}>
                Relationship
              </span>
              <div className="chip-group">
                {(Object.keys(CARE_ROLE_LABELS) as CareRole[]).map((roleKey) => (
                  <button
                    key={roleKey}
                    type="button"
                    className={`onboarding-chip ${careRole === roleKey ? 'active' : ''}`}
                    onClick={() => setCareRole(roleKey)}
                  >
                    {CARE_ROLE_LABELS[roleKey]}
                  </button>
                ))}
              </div>
            </div>

            <div className="onboarding-card-box">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <HeartHandshake size={16} color="#AEEBE8" />
                <span className="choice-title">What they can &amp; cannot see</span>
              </div>
              <div className="choice-sub">
                They get a private QR &amp; link to log flow, symptoms, and care, view tailored Care
                Advice, and ask Care AI. Your private notes, intimacy, and test results stay hidden.
              </div>
            </div>

            <div className="onboarding-footer-stack">
              <button type="button" className="btn-primary" onClick={() => setStep(5)}>
                {carerName.trim() ? 'Save helper & preview' : 'Skip & preview'}
                <ArrowRight size={17} />
              </button>
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="onboarding-step onboarding-welcome">
            <div className="celestial-emblem" aria-hidden="true">
              <MascotCompanion phase={previewPrediction.currentPhase} size={108} />
            </div>

            <h1 className="onboarding-title">
              {hasPersonalName ? `Your chapter is set, ${cleanName}` : 'Your chapter is set'}
            </h1>

            <div className="onboarding-summary-card">
              {previewPrediction.currentCycleDay !== null ? (
                <>
                  <div className="summary-big">Cycle Day {previewPrediction.currentCycleDay}</div>
                  <div className="choice-sub">
                    {previewPrediction.nextPeriodStart
                      ? previewPrediction.nextPeriodWindowMin &&
                        previewPrediction.nextPeriodWindowMax &&
                        previewPrediction.nextPeriodWindowMin !== previewPrediction.nextPeriodWindowMax
                        ? `Next period ${formatShortDate(previewPrediction.nextPeriodStart)} (${formatDateRangeNoYear(previewPrediction.nextPeriodWindowMin, previewPrediction.nextPeriodWindowMax)})`
                        : `Next period ${formatShortDate(previewPrediction.nextPeriodStart)}`
                      : 'Ready to track your daily rhythm'}
                  </div>
                </>
              ) : previewPrediction.pregnancyWeek !== undefined ? (
                <>
                  <div className="summary-big">Week {previewPrediction.pregnancyWeek}</div>
                  <div className="choice-sub">Day {previewPrediction.pregnancyDay ?? 0} of pregnancy</div>
                </>
              ) : (
                <>
                  <div className="summary-big">
                    {cycleMin === cycleMax ? `${cycleMin}d` : `${cycleMin}–${cycleMax}d`} rhythm set
                  </div>
                  <div className="choice-sub">
                    Tap Period today or open the Calendar whenever your next Day 1 arrives.
                  </div>
                </>
              )}
            </div>

            <div className="onboarding-card-box" style={{ textAlign: 'left' }}>
              <div className="choice-title" style={{ marginBottom: 4 }}>
                Save as an iPhone app in 2 taps
              </div>
              <div className="choice-sub">
                In Safari, tap <strong>Share</strong> and choose <strong>Add to Home Screen</strong>.
                It opens full-screen, works offline, and never expires.
              </div>
            </div>

            {carerName.trim() && (
              <div className="onboarding-card-box" style={{ textAlign: 'left' }}>
                <div className="choice-title" style={{ marginBottom: 4 }}>
                  Care Circle slot: {carerName.trim()} ({CARE_ROLE_LABELS[careRole]})
                </div>
                <div className="choice-sub">
                  Your private Care QR code &amp; shareable link will be waiting in{' '}
                  <strong>Profile → Care Circle</strong> right after you enter.
                </div>
              </div>
            )}

            <div className="onboarding-footer-stack">
              <button
                type="button"
                className="btn-primary"
                disabled={submitting}
                onClick={handleFinish}
              >
                {submitting ? 'Preparing journal...' : 'Enter my journal'}
                <ArrowRight size={17} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

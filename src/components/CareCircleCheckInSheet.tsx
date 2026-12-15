import React, { useState } from 'react';
import { HeartHandshake, Pause, RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react';
import {
  buildCareSnapshot,
  createCareCircleConfig,
  getCareCheckInCopy,
  pushCareSnapshotToRelay,
  revokeCareCircleOnRelay,
} from '../lib/careCircle';
import { getGeminiProxyUrl } from '../lib/geminiAi';
import {
  CARE_ROLE_LABELS,
  type CareCircleConfig,
  type CareRole,
  type CyclePrediction,
  type DailyLog,
  type UserSettings,
} from '../types/cycle';
import { CareCircleInviteCard } from './CareCircleInviteCard';
import { MascotCompanion } from './MascotCompanion';

export type CarePromptMode = 'existing_once' | 'six_month' | 'tracking_gap';

interface CareCircleCheckInSheetProps {
  mode: CarePromptMode;
  gapDays?: number;
  settings: UserSettings;
  logs: DailyLog[];
  prediction: CyclePrediction;
  onUpdateSettings: (next: UserSettings) => Promise<void> | void;
  onClose: () => void;
  onToast: (msg: string) => void;
  onPreviewCarerUrl?: (url: string) => void;
}

export const CareCircleCheckInSheet: React.FC<CareCircleCheckInSheetProps> = ({
  mode,
  gapDays = 0,
  settings,
  logs,
  prediction,
  onUpdateSettings,
  onClose,
  onToast,
  onPreviewCarerUrl,
}) => {
  const existingCircle = settings.careCircle;
  const [step, setStep] = useState<'prompt' | 'edit' | 'invite'>('prompt');
  const [carerName, setCarerName] = useState(
    mode === 'existing_once' ? '' : existingCircle?.carerName ?? ''
  );
  const [role, setRole] = useState<CareRole>(existingCircle?.role ?? 'partner');
  const [createdCircle, setCreatedCircle] = useState<CareCircleConfig | null>(null);
  const [busy, setBusy] = useState(false);

  const relayUrl = getGeminiProxyUrl();
  const checkInCopy =
    mode === 'six_month' || mode === 'tracking_gap'
      ? getCareCheckInCopy(mode, existingCircle?.carerName, gapDays)
      : {
          title: 'Add 1 person to your Care Circle?',
          subtitle:
            'Invite one trusted helper (partner, mom, or best friend) to log flow, symptoms, and comfort care—never your private notes.',
          coverageHighlights: [
            '1-person trusted slot with QR + shareable link + Home Screen pin',
            'Helper sees tailored Care Advice & Ask Care AI—zero private notes',
            'Updates auto-save for you cleanly without morning approval chores',
          ],
        };

  const handleSaveSlot = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (existingCircle?.circleId && relayUrl) {
        void revokeCareCircleOnRelay(relayUrl, existingCircle.circleId);
      }
      const nextCircle = await createCareCircleConfig(carerName, role);
      const nextSettings: UserSettings = {
        ...settings,
        careCircle: nextCircle,
        careCirclePromptCompleted: true,
        careCircleGapSnoozedUntil: undefined,
      };
      await onUpdateSettings(nextSettings);
      if (relayUrl) {
        const snap = buildCareSnapshot(prediction, logs, nextSettings);
        void pushCareSnapshotToRelay(relayUrl, nextCircle, snap);
      }
      setCreatedCircle(nextCircle);
      setStep('invite');
      onToast(`Care Circle ready for ${nextCircle.carerName}.`);
    } finally {
      setBusy(false);
    }
  };

  const handleKeep = async () => {
    const nowIso = new Date().toISOString();
    if (existingCircle) {
      const updatedCircle: CareCircleConfig = {
        ...existingCircle,
        status: 'active',
        updatedAt: nowIso,
        lastCheckInAt: nowIso,
        checkInSnoozedUntil: undefined,
      };
      const nextSettings: UserSettings = {
        ...settings,
        careCircle: updatedCircle,
        careCirclePromptCompleted: true,
      };
      await onUpdateSettings(nextSettings);
      if (relayUrl) {
        const snap = buildCareSnapshot(prediction, logs, nextSettings);
        void pushCareSnapshotToRelay(relayUrl, updatedCircle, snap);
      }
      onToast(`Keeping ${existingCircle.carerName} in your Care Circle.`);
    } else {
      const snoozeUntil = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      await onUpdateSettings({
        ...settings,
        careCirclePromptCompleted: true,
        careCircleGapSnoozedUntil: snoozeUntil,
      });
    }
    onClose();
  };

  const handlePause = async () => {
    const nowIso = new Date().toISOString();
    if (existingCircle) {
      const updatedCircle: CareCircleConfig = {
        ...existingCircle,
        status: 'paused',
        updatedAt: nowIso,
        lastCheckInAt: nowIso,
        checkInSnoozedUntil: undefined,
      };
      const nextSettings: UserSettings = {
        ...settings,
        careCircle: updatedCircle,
        careCirclePromptCompleted: true,
      };
      await onUpdateSettings(nextSettings);
      if (relayUrl) {
        const snap = buildCareSnapshot(prediction, logs, nextSettings);
        void pushCareSnapshotToRelay(relayUrl, updatedCircle, snap);
      }
      onToast('Care Circle paused—resume anytime in Profile.');
    } else {
      const snoozeUntil = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString();
      await onUpdateSettings({
        ...settings,
        careCirclePromptCompleted: true,
        careCircleGapSnoozedUntil: snoozeUntil,
      });
      onToast('Care Circle reminders paused.');
    }
    onClose();
  };

  const handleDismissExistingOnce = async () => {
    await onUpdateSettings({
      ...settings,
      careCirclePromptCompleted: true,
    });
    onClose();
  };

  const handleSnoozeCheckIn = async () => {
    const snoozeUntil = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    if (existingCircle) {
      await onUpdateSettings({
        ...settings,
        careCircle: {
          ...existingCircle,
          checkInSnoozedUntil: snoozeUntil,
        },
      });
    } else {
      await onUpdateSettings({
        ...settings,
        careCircleGapSnoozedUntil: snoozeUntil,
      });
    }
    onClose();
  };

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={checkInCopy.title}
    >
      <div className="sheet-panel">
        <div className="sheet-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <MascotCompanion phase={prediction.currentPhase} size={42} mood="happy" />
            <div>
              <h2 className="section-heading" style={{ margin: 0 }}>
                {step === 'edit'
                  ? existingCircle
                    ? 'Replace Care Circle helper'
                    : 'Set up 1-person Care Circle'
                  : step === 'invite'
                    ? 'Share Care Circle invite'
                    : checkInCopy.title}
              </h2>
              <p className="section-sub">
                {step === 'invite'
                  ? 'QR code + link ready for your helper'
                  : '1 trusted helper · Private notes stay yours'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="cal-nav-btn"
            aria-label="Close"
            onClick={() => {
              if (mode === 'existing_once') {
                void handleDismissExistingOnce();
              } else {
                void handleSnoozeCheckIn();
              }
            }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="sheet-body">
          {step === 'prompt' && (
            <>
              <p className="section-sub" style={{ fontSize: '0.9rem', color: 'var(--ink-primary)' }}>
                {checkInCopy.subtitle}
              </p>

              <div className="bridge-guide-box" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {checkInCopy.coverageHighlights.map((line) => (
                  <div
                    key={line}
                    style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: '0.84rem' }}
                  >
                    <ShieldCheck
                      size={15}
                      style={{ color: 'var(--accent-fertile)', flexShrink: 0, marginTop: 2 }}
                      aria-hidden="true"
                    />
                    <span>{line}</span>
                  </div>
                ))}
              </div>

              {mode === 'existing_once' ? (
                <div className="hero-actions" style={{ marginTop: 4 }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void handleDismissExistingOnce()}
                  >
                    Not right now
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => setStep('edit')}
                  >
                    <HeartHandshake size={16} />
                    Add 1 helper
                  </button>
                </div>
              ) : existingCircle ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => void handleKeep()}
                  >
                    <Sparkles size={16} />
                    Keep {existingCircle.carerName}
                  </button>
                  <div className="hero-actions" style={{ marginTop: 0 }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => {
                        setCarerName('');
                        setStep('edit');
                      }}
                    >
                      <RefreshCw size={15} />
                      Replace
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => void handlePause()}
                    >
                      <Pause size={15} />
                      Pause
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => setStep('edit')}
                  >
                    <HeartHandshake size={16} />
                    Add 1 helper
                  </button>
                  <div className="hero-actions" style={{ marginTop: 0 }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => void handleKeep()}
                    >
                      Keep solo
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => void handlePause()}
                    >
                      Pause
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {step === 'edit' && (
            <>
              <div>
                <label className="field-label" htmlFor="care-sheet-name">
                  Helper&apos;s name (1 slot)
                </label>
                <input
                  id="care-sheet-name"
                  type="text"
                  placeholder="e.g. Aarav, Mom, Maya..."
                  className="text-input"
                  value={carerName}
                  onChange={(e) => setCarerName(e.target.value)}
                />
              </div>

              <div>
                <span className="field-label">Who are they to you?</span>
                <div className="chip-group">
                  {(Object.keys(CARE_ROLE_LABELS) as CareRole[]).map((roleKey) => (
                    <button
                      key={roleKey}
                      type="button"
                      className={`chip ${role === roleKey ? 'active menstrual' : ''}`}
                      onClick={() => setRole(roleKey)}
                    >
                      {CARE_ROLE_LABELS[roleKey]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="hero-actions" style={{ marginTop: 4 }}>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setStep('prompt')}
                >
                  Back
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={busy}
                  onClick={() => void handleSaveSlot()}
                >
                  {busy ? 'Creating...' : 'Create Care link'}
                </button>
              </div>
            </>
          )}

          {step === 'invite' && createdCircle && (
            <>
              <CareCircleInviteCard
                careCircle={createdCircle}
                prediction={prediction}
                logs={logs}
                settings={{ ...settings, careCircle: createdCircle }}
                onStatusToast={onToast}
                onPreviewCarerUrl={onPreviewCarerUrl}
              />
              <button type="button" className="btn-primary" onClick={onClose}>
                Done
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildCareShareUrl,
  buildCareSnapshot,
  buildCareSyncBackUrl,
  buildTailoredCareAdvice,
  createCareCircleConfig,
  createCareSyncEvent,
  decryptCarePayload,
  encryptCarePayload,
  evaluateCareCircleCheckIn,
  getCareCheckInCopy,
  mergeCareEventIntoLog,
  parseCareSyncBackUrl,
  parseCareUrl,
} from './careCircle';
import { answerCareAiOffline, buildDeidentifiedCareContext } from './geminiAi';
import { computePrediction } from './predictions';
import { createEmptyLog, DEFAULT_SETTINGS } from './storage';
import type { DailyLog, UserSettings } from '../types/cycle';
import { CareCircleCheckInSheet } from '../components/CareCircleCheckInSheet';
import { CareCircleInviteCard } from '../components/CareCircleInviteCard';
import { CarerHelperView } from '../components/CarerHelperView';
import { QrCodeSvg } from '../components/QrCodeSvg';

describe('Care Circle — Privacy, E2EE, QR & Auto-Save Merge', () => {
  it('encrypts and decrypts Care Circle payloads via AES-256-GCM and rejects mismatched keys', async () => {
    const alice = await createCareCircleConfig('Aarav', 'partner');
    const bob = await createCareCircleConfig('Maya', 'friend');

    const payload = { hello: 'care', count: 2 };
    const token = await encryptCarePayload(alice.circleKey, payload);
    expect(token).toContain('.');
    expect(token).not.toContain('care');

    const decrypted = await decryptCarePayload<typeof payload>(alice.circleKey, token);
    expect(decrypted).toEqual(payload);

    await expect(decryptCarePayload(bob.circleKey, token)).rejects.toThrow();
  });

  it('strictly strips private notes, intimacy, test results, PINs, and API keys from Care snapshots and links', async () => {
    const circle = await createCareCircleConfig('Aarav', 'partner');
    const settings: UserSettings = {
      ...DEFAULT_SETTINGS,
      displayName: 'Ananya',
      customNote: 'SECRET_PEP_NOTE',
      pinHash: 'SECRET_PIN_HASH',
      pinSalt: 'SECRET_PIN_SALT',
      geminiApiKey: 'AIzaSECRET_KEY',
      onboardingCompleted: true,
      careCircle: circle,
      careCirclePromptCompleted: true,
    };

    const logs: DailyLog[] = [
      {
        ...createEmptyLog('2026-12-01'),
        flow: 'medium',
        symptoms: ['Cramps', 'Fatigue'],
        sex: 'unprotected',
        pregnancyTest: 'faint',
        notes: 'SUPER_PRIVATE_DIARY_ENTRY',
      },
    ];
    const pred = computePrediction(logs, settings, '2026-12-02');
    const snapshot = buildCareSnapshot(pred, logs, settings);
    const snapJson = JSON.stringify(snapshot);

    expect(snapJson).toContain('Ananya');
    expect(snapJson).toContain('Cramps');
    expect(snapJson).not.toContain('SUPER_PRIVATE_DIARY_ENTRY');
    expect(snapJson).not.toContain('unprotected');
    expect(snapJson).not.toContain('faint');
    expect(snapJson).not.toContain('SECRET_PEP_NOTE');
    expect(snapJson).not.toContain('SECRET_PIN_HASH');
    expect(snapJson).not.toContain('AIzaSECRET_KEY');

    const url = await buildCareShareUrl('https://ishanpwork.github.io/kuhu/', circle, pred, logs, settings);
    expect(url).toContain('?care=1#');
    const parsed = await parseCareUrl(url);
    expect(parsed).not.toBeNull();
    expect(parsed!.circleId).toBe(circle.circleId);
    expect(parsed!.snapshot.recipientName).toBe('Ananya');
    expect(JSON.stringify(parsed!.snapshot)).not.toContain('SUPER_PRIVATE_DIARY_ENTRY');

    const aiCtx = buildDeidentifiedCareContext(snapshot, snapshot.recentLogs[0]);
    expect(aiCtx).not.toContain('Ananya');
    expect(aiCtx).not.toContain('SUPER_PRIVATE_DIARY_ENTRY');
  });

  it('auto-saves carer events non-destructively into DailyLog without touching private notes or personal flow', async () => {
    const circle = await createCareCircleConfig('Aarav', 'partner');
    const existing: DailyLog = {
      ...createEmptyLog('2026-12-10'),
      flow: 'light',
      symptoms: ['Fatigue'],
      notes: 'Keep this private note untouched',
    };

    const event = createCareSyncEvent(
      circle.circleId,
      'Aarav',
      '2026-12-10',
      'heavy',
      ['Cramps', 'Fatigue'],
      ['Heating pad', 'Warm tea']
    );

    const merged = mergeCareEventIntoLog(existing, event);
    // Preserves her explicit personal flow & private note while adding symptoms + care actions
    expect(merged.flow).toBe('light');
    expect(merged.notes).toBe('Keep this private note untouched');
    expect(merged.symptoms).toEqual(['Fatigue', 'Cramps']);
    expect(merged.careActions).toEqual(['Heating pad', 'Warm tea']);
    expect(merged.careUpdatedBy).toBe('Aarav');

    // When she had no flow logged yet, adopts carer-logged flow automatically
    const emptyMerged = mergeCareEventIntoLog(undefined, event);
    expect(emptyMerged.flow).toBe('heavy');
    expect(emptyMerged.careActions).toEqual(['Heating pad', 'Warm tea']);

    // Static sync-back URL round-trips cleanly
    const syncUrl = await buildCareSyncBackUrl(
      'https://ishanpwork.github.io/kuhu/',
      circle.circleKey,
      event
    );
    const decoded = await parseCareSyncBackUrl(syncUrl, circle.circleKey);
    expect(decoded?.id).toBe(event.id);
    expect(decoded?.careActions).toEqual(['Heating pad', 'Warm tea']);
  });

  it('generates tailored Care Advice and offline Care AI guidance without private notes', async () => {
    const circle = await createCareCircleConfig('Mom', 'mom');
    const settings: UserSettings = {
      ...DEFAULT_SETTINGS,
      displayName: 'Meera',
      onboardingCompleted: true,
      careCircle: circle,
    };
    const logs: DailyLog[] = [
      {
        ...createEmptyLog('2026-12-01'),
        flow: 'heavy',
        symptoms: ['Cramps', 'Fatigue'],
        notes: 'Hidden note',
      },
    ];
    const pred = computePrediction(logs, settings, '2026-12-01');
    const snapshot = buildCareSnapshot(pred, logs, settings);
    const advice = buildTailoredCareAdvice(snapshot, snapshot.recentLogs[0]);

    expect(advice.headline).toBeTruthy();
    expect(advice.suggestions.some((s) => s.careAction === 'Heating pad')).toBe(true);
    expect(JSON.stringify(advice)).not.toContain('Hidden note');

    const offlineAnswer = answerCareAiOffline(
      'How can I help with cramps right now?',
      snapshot,
      snapshot.recentLogs[0]
    );
    expect(offlineAnswer.toLowerCase()).toContain('heating pad');
  });

  it('triggers 6-month and tracking-gap check-ins with positive, zero-blame copy and respects snooze/cooldown', async () => {
    const created190DaysAgo = new Date(Date.parse('2026-06-01T10:00:00Z')).toISOString();
    const nowMs = Date.parse('2026-12-11T10:00:00Z');
    const circle = await createCareCircleConfig('Aarav', 'partner', created190DaysAgo);

    const recentLogs = [
      { ...createEmptyLog('2026-12-05'), flow: 'medium' as const },
      { ...createEmptyLog('2026-12-06'), flow: 'light' as const },
      { ...createEmptyLog('2026-12-07'), symptoms: ['Calm'] },
    ];
    const settingsWithOldCircle: UserSettings = {
      ...DEFAULT_SETTINGS,
      onboardingCompleted: true,
      careCirclePromptCompleted: true,
      careCircle: circle,
    };

    const sixMonthEval = evaluateCareCircleCheckIn(
      recentLogs,
      settingsWithOldCircle,
      nowMs,
      '2026-12-11'
    );
    expect(sixMonthEval.shouldPrompt).toBe(true);
    expect(sixMonthEval.reason).toBe('six_month');

    // Gap check-in when last log was 20 days ago
    const oldLogs = [
      { ...createEmptyLog('2026-11-18'), flow: 'medium' as const },
      { ...createEmptyLog('2026-11-19'), flow: 'light' as const },
      { ...createEmptyLog('2026-11-20'), flow: 'light' as const },
    ];
    const recentCircle = await createCareCircleConfig(
      'Aarav',
      'partner',
      '2026-11-01T10:00:00Z'
    );
    // Clear lastCheckInAt cooldown so gap triggers (simulating older setup > 30d)
    recentCircle.lastCheckInAt = '2026-11-01T10:00:00Z';

    const gapEval = evaluateCareCircleCheckIn(
      oldLogs,
      { ...settingsWithOldCircle, careCircle: recentCircle },
      nowMs,
      '2026-12-11'
    );
    expect(gapEval.shouldPrompt).toBe(true);
    expect(gapEval.reason).toBe('tracking_gap');
    expect(gapEval.gapDays).toBe(21);

    // Snoozed check-in stays quiet
    const snoozed = evaluateCareCircleCheckIn(
      oldLogs,
      {
        ...settingsWithOldCircle,
        careCircle: {
          ...recentCircle,
          checkInSnoozedUntil: '2026-12-25T10:00:00Z',
        },
      },
      nowMs,
      '2026-12-11'
    );
    expect(snoozed.shouldPrompt).toBe(false);

    // Ensure copy has zero blame/guilt wording
    for (const reason of ['six_month', 'tracking_gap'] as const) {
      const copy = getCareCheckInCopy(reason, 'Aarav', 21);
      const joined = `${copy.title} ${copy.subtitle} ${copy.coverageHighlights.join(' ')}`.toLowerCase();
      for (const blameWord of ['forgot', 'missed', 'failed', 'slacked', 'behind', 'broken', 'guilt']) {
        expect(joined).not.toContain(blameWord);
      }
    }
  });

  it('SSR-renders QR SVG, CareCircleInviteCard, CareCircleCheckInSheet, and CarerHelperView cleanly', async () => {
    const circle = await createCareCircleConfig('Aarav', 'partner');
    const settings: UserSettings = {
      ...DEFAULT_SETTINGS,
      displayName: 'Diya',
      onboardingCompleted: true,
      careCircle: circle,
      careCirclePromptCompleted: true,
    };
    const logs = [{ ...createEmptyLog('2026-12-01'), flow: 'medium' as const }];
    const pred = computePrediction(logs, settings, '2026-12-02');
    const snapshot = buildCareSnapshot(pred, logs, settings);

    const qrHtml = renderToStaticMarkup(
      React.createElement(QrCodeSvg, { value: 'https://ishanpwork.github.io/kuhu/?care=1' })
    );
    expect(qrHtml).toContain('<svg');
    expect(qrHtml).toContain('<rect');

    const inviteHtml = renderToStaticMarkup(
      React.createElement(CareCircleInviteCard, {
        careCircle: circle,
        prediction: pred,
        logs,
        settings,
      })
    );
    expect(inviteHtml).toContain('Aarav');
    expect(inviteHtml).toContain('Pin to Home Screen');

    const checkInHtml = renderToStaticMarkup(
      React.createElement(CareCircleCheckInSheet, {
        mode: 'six_month',
        settings,
        logs,
        prediction: pred,
        onUpdateSettings: () => {},
        onClose: () => {},
        onToast: () => {},
      })
    );
    expect(checkInHtml).toContain('Keep Aarav');
    expect(checkInHtml).toContain('Replace');
    expect(checkInHtml).toContain('Pause');

    const carerHtml = renderToStaticMarkup(
      React.createElement(CarerHelperView, {
        initialSession: {
          circleId: circle.circleId,
          circleKey: circle.circleKey,
          snapshot,
          pendingEvents: [],
          savedAt: new Date().toISOString(),
        },
        onExitCarerMode: () => {},
      })
    );
    expect(carerHtml).toContain('Helping Diya');
    expect(carerHtml).toContain('Care Advice');
    expect(carerHtml).toContain('Ask Care AI');
    expect(carerHtml).toContain('Pin to Home Screen');
  });
});

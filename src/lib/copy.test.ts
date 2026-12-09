import { describe, expect, it } from 'vitest';
import { getDailyPepNote, getSaveToast } from './copy';
import { computePrediction } from './predictions';
import { createEmptyLog, DEFAULT_SETTINGS } from './storage';

describe('Copy personalization', () => {
  it('shows symptom-reactive heating pad note when cramps are logged', () => {
    const log = { ...createEmptyLog('2026-12-09'), flow: 'heavy' as const, symptoms: ['Cramps'] };
    const pred = computePrediction([log], DEFAULT_SETTINGS, '2026-12-09');
    const note = getDailyPepNote(pred, log, 'Maya');
    expect(note.title).toContain('Heating pad');
    expect(note.body).toContain('Maya');
  });

  it('shows custom note when provided in empty state', () => {
    const pred = computePrediction([], DEFAULT_SETTINGS, '2026-12-09');
    const note = getDailyPepNote(pred, undefined, 'Maya', 'Drink tea and relax');
    expect(note.title).toContain('Maya');
    expect(note.body).toBe('Drink tea and relax');
  });

  it('produces friendly toast on saving BBT', () => {
    const log = { ...createEmptyLog('2026-12-09'), bbtCelsius: 36.45 };
    expect(getSaveToast(log, 'Maya')).toContain('36.45°C');
  });
});

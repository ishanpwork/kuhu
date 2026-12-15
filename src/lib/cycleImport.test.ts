import { describe, expect, it } from 'vitest';
import { getBrandTitle } from './copy';
import { parseCycleExportText } from './cycleImport';
import { DEFAULT_SETTINGS } from './storage';

describe('Cycle data importer (JSON & CSV)', () => {
  it('imports operational_data JSON with cycles and point_events schemas', () => {
    const cycleExport = JSON.stringify({
      operational_data: {
        preferences: { cycle_length: 29, period_length: 4 },
        cycles: [
          {
            id: 'c1',
            period_start_local_date: '2026-10-01',
            period_end_local_date: '2026-10-04',
            period_intensity: { '0': 2, '1': 4, '2': 3, '3': 2 },
          },
          {
            id: 'c2',
            period_start_local_date: '2026-10-30',
            period_end_local_date: '2026-11-02',
          },
        ],
        point_events: [
          {
            category: 'symptoms',
            subcategory: 'abdominal_pain',
            date: '2026-10-01T10:00:00Z',
          },
          {
            category: 'mood',
            subcategory: 'calm',
            date: '2026-10-02',
          },
          {
            category: 'bbt',
            subcategory: 'temperature',
            date: '2026-10-12',
            properties: { value: 36.52 },
          },
          {
            category: 'ovulation_test',
            subcategory: 'positive',
            date: '2026-10-14',
          },
        ],
        notes: [{ date: '2026-10-01', text: 'Needed tea and blanket' }],
      },
    });

    const result = parseCycleExportText(cycleExport, DEFAULT_SETTINGS);
    expect(result.sourceKind).toBe('cycle_json');
    expect(result.importedDays).toBe(10);
    expect(result.backup.settings.defaultCycleLength).toBe(29);
    expect(result.backup.settings.defaultPeriodLength).toBe(4);
    expect(result.backup.settings.cycleLengthRangeConfigured).toBe(true);
    expect(result.backup.settings.cycleLengthMin).toBe(29);
    expect(result.backup.settings.cycleLengthMax).toBe(29);

    const oct1 = result.backup.logs.find((l) => l.date === '2026-10-01')!;
    expect(oct1.flow).toBe('light');
    expect(oct1.symptoms).toContain('Cramps');
    expect(oct1.notes).toBe('Needed tea and blanket');

    const oct2 = result.backup.logs.find((l) => l.date === '2026-10-02')!;
    expect(oct2.flow).toBe('heavy');
    expect(oct2.moods).toContain('Calm');

    const oct12 = result.backup.logs.find((l) => l.date === '2026-10-12')!;
    expect(oct12.bbtCelsius).toBe(36.52);

    const oct14 = result.backup.logs.find((l) => l.date === '2026-10-14')!;
    expect(oct14.ovulationTest).toBe('positive');
  });

  it('imports CSV period tracker export', () => {
    const csv = [
      'date,flow,symptoms,mood,bbt,notes',
      '2026-11-01,heavy,"Cramps;Fatigue",Calm,36.3,"Day 1"',
      '2026-11-02,medium,Bloating,Happy,36.35,',
    ].join('\n');

    const result = parseCycleExportText(csv, DEFAULT_SETTINGS);
    expect(result.sourceKind).toBe('csv');
    expect(result.importedDays).toBe(2);
    expect(result.backup.logs[0].flow).toBe('heavy');
    expect(result.backup.logs[0].symptoms).toEqual(['Cramps', 'Fatigue']);
    expect(result.backup.logs[1].moods).toEqual(['Happy']);
  });

  it('formats brand modes cleanly', () => {
    expect(getBrandTitle('Maya', 'personal')).toBe("Maya's Kuhu");
    expect(getBrandTitle('Maya', 'discreet')).toBe('Bloom');
    expect(getBrandTitle('Maya', 'classic')).toBe('Kuhu');
  });
});

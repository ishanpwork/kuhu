import { describe, expect, it } from 'vitest';
import { getBrandTitle } from './copy';
import { parseCycleExportFiles, parseCycleExportText } from './cycleImport';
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
    expect(oct1.symptoms).toContain('Abdominal pain');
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

  it('imports synthetic Flo GDPR multi-file dump (JSON + summaries + 0-byte notes.txt) without PII', () => {
    const syntheticFloJson = JSON.stringify({
      symptomCheckerData: {
        user_signs_data: [
          { sign: 'Regular cycles according to standard deviation', present: true, last_update_at: '2026-08-01 10:00:00' },
          { sign: 'Smoking', present: false, last_update_at: '2026-08-01 10:00:00' },
        ],
        user_conditions_data: [
          { condition: 'Polycystic ovary syndrome', match: 'low', is_confirmed: false },
        ],
      },
      operationalData: {
        preferences: [
          {
            preferences: JSON.stringify({ metric_measures: true }),
          },
        ],
        profiles: [
          {
            birth_date: '1995-05-14',
            height: 162.0,
            weight_goal: 58.0,
            sleep_hours_norm: 7,
            period_length_avg_estimation: 5,
          },
        ],
        cycles: [
          {
            id: 'syn-c1',
            period_start_date: '2020-06-07 19:30:00.0',
            period_end_date: '2020-06-11 19:30:00.0',
            period_intensity: '{"0": 1, "1": 2, "4": 1}',
            pregnant: false,
          },
          {
            id: 'syn-c2',
            period_start_date: '2026-07-10 00:00:00.0',
            period_end_date: '2026-07-14 00:00:00.0',
            period_intensity: '{"3": 3}',
            pregnant: false,
          },
        ],
        notes: [],
      },
      pointEventsManualData: {
        point_events_manual_v2: [
          {
            date: '2020-06-07 19:30:00',
            local_date: '2020-06-07 19:30:00',
            category: 'Water',
            subcategory: 'Water',
            properties: { volume: 1.5 },
          },
          {
            date: '2020-06-07 19:30:00',
            local_date: '2020-06-07 19:30:00',
            category: 'Symptom',
            subcategory: 'DrawingPain',
            properties: {},
          },
          {
            date: '2026-07-13 14:20:15',
            local_date: '2026-07-13 14:20:15',
            category: 'Weight',
            subcategory: 'Weight',
            properties: { value: 62.5 },
          },
          {
            date: '2026-07-13 00:00:00',
            local_date: '2026-07-13 00:00:00',
            category: 'Symptom',
            subcategory: 'TenderBreasts',
            properties: {},
          },
          {
            date: '2026-07-13 00:00:00',
            local_date: '2026-07-13 00:00:00',
            category: 'Mood',
            subcategory: 'Swings',
            properties: {},
          },
          {
            date: '2026-07-13 00:00:00',
            local_date: '2026-07-13 00:00:00',
            category: 'Disturber',
            subcategory: 'Stress',
            properties: {},
          },
          {
            date: '2026-07-13 00:00:00',
            local_date: '2026-07-13 00:00:00',
            category: 'Sport',
            subcategory: 'Walking',
            properties: {},
          },
        ],
      },
      piiData: {
        email: ['synthetic-test@example.com'],
      },
    });

    const result = parseCycleExportFiles(
      [
        { name: 'notes.txt', text: '' },
        { name: 'summary.txt', text: 'FLO ACCOUNT DATA SUMMARY\nUser ID: test\n' },
        {
          name: 'cycles.txt',
          text: 'cycle 0\nPeriod start date: 2020-06-07 19:30:00.0\nPeriod end date: 2020-06-11 19:30:00.0\n---------------\n',
        },
        { name: 'flo_export.json', text: syntheticFloJson },
      ],
      DEFAULT_SETTINGS
    );

    expect(result.sourceKind).toBe('cycle_json');
    expect(result.importedDays).toBe(10);

    // Midnight-offset 2020-06-07 19:30:00 -> 2020-06-08
    const jun8 = result.backup.logs.find((l) => l.date === '2020-06-08')!;
    expect(jun8).toBeDefined();
    expect(jun8.flow).toBe('light');
    expect(jun8.waterLitres).toBe(1.5);
    expect(jun8.symptoms).toContain('Drawing pain');

    const jun9 = result.backup.logs.find((l) => l.date === '2020-06-09')!;
    expect(jun9.flow).toBe('medium');

    // Exact daytime timestamp 2026-07-13 14:20:15 stays on 2026-07-13
    const jul13 = result.backup.logs.find((l) => l.date === '2026-07-13')!;
    expect(jul13.flow).toBe('heavy');
    expect(jul13.weightKg).toBe(62.5);
    expect(jul13.symptoms).toContain('Tender breasts');
    expect(jul13.moods).toContain('Swings');
    expect(jul13.triggers).toContain('Stress');
    expect(jul13.activities).toContain('Walking');

    // Profile & health background
    expect(result.backup.settings.birthDate).toBe('1995-05-14');
    expect(result.backup.settings.heightCm).toBe(162);
    expect(result.backup.settings.weightGoalKg).toBe(58);
    expect(result.backup.settings.sleepGoalHours).toBe(7);
    expect(result.backup.settings.healthProfile?.activeSigns).toContain(
      'Regular cycles according to standard deviation'
    );
    expect(result.backup.settings.healthProfile?.conditions[0]).toEqual({
      condition: 'Polycystic ovary syndrome',
      match: 'low',
      isConfirmed: false,
    });
    expect(JSON.stringify(result.backup)).not.toContain('synthetic-test@example.com');
  });

  it('falls back cleanly to Flo plain-text cycles summary if JSON is omitted', () => {
    const txt = [
      'cycle 0',
      'Period start date: 2026-05-01 00:00:00.0',
      'Period end date: 2026-05-05 00:00:00.0',
      'Pregnant: False',
      'Period intensity: ',
      'Day 0: intensity: Low ',
      'Day 3: intensity: High ',
      '---------------',
      'manual events ',
      '0 - 2026-05-02 00:00:00 - 2026-05-02 00:00:00 - Water - Water - volume=2.0',
    ].join('\n');

    const res = parseCycleExportFiles(
      [
        { name: 'notes.txt', text: '' },
        { name: 'cycles.txt', text: txt },
      ],
      DEFAULT_SETTINGS
    );
    expect(res.sourceKind).toBe('flo_text');
    expect(res.importedDays).toBe(5);
    expect(res.backup.logs.find((l) => l.date === '2026-05-01')?.flow).toBe('light');
    expect(res.backup.logs.find((l) => l.date === '2026-05-04')?.flow).toBe('heavy');
    expect(res.backup.logs.find((l) => l.date === '2026-05-02')?.waterLitres).toBe(2);
  });

  it('formats brand modes cleanly', () => {
    expect(getBrandTitle('Maya', 'personal')).toBe("Maya's Kuhu");
    expect(getBrandTitle('Maya', 'discreet')).toBe('Bloom');
    expect(getBrandTitle('Maya', 'classic')).toBe('Kuhu');
  });
});

export type UserGoal = 'track_cycle' | 'get_pregnant' | 'track_pregnancy' | 'perimenopause';

export type ThemeId = 'celestial' | 'rose_cream' | 'peach_butter' | 'minimal_chic';
export type CopyTone = 'warm_cheeky' | 'sweet_cozy' | 'sassy_funny';
export type BrandMode = 'personal' | 'discreet' | 'classic';
export type CareRole = 'partner' | 'mom' | 'sister' | 'friend' | 'other';
export type CareCircleStatus = 'active' | 'paused';

export type FlowIntensity = 'none' | 'spotting' | 'light' | 'medium' | 'heavy' | 'clots';

export type DischargeType =
  | 'none'
  | 'dry'
  | 'sticky'
  | 'creamy'
  | 'watery'
  | 'egg_white'
  | 'unusual';

export type OvulationTestResult = 'none' | 'negative' | 'positive';
export type PregnancyTestResult = 'none' | 'negative' | 'faint' | 'positive';
export type SexLogType = 'none' | 'protected' | 'unprotected' | 'high_drive' | 'low_drive';

export type CyclePhase = 'menstrual' | 'follicular' | 'fertile' | 'ovulation' | 'luteal' | 'pregnancy';

export interface HealthConditionMatch {
  condition: string;
  match: string;
  isConfirmed: boolean;
}

export interface HealthProfileAssessment {
  updatedAt?: string;
  activeSigns: string[];
  conditions: HealthConditionMatch[];
}

export interface DailyLog {
  date: string; // YYYY-MM-DD (local date key)
  flow: FlowIntensity;
  symptoms: string[];
  moods: string[];
  triggers?: string[];
  activities?: string[];
  discharge: DischargeType;
  ovulationTest: OvulationTestResult;
  pregnancyTest: PregnancyTestResult;
  sex: SexLogType;
  bbtCelsius?: number;
  weightKg?: number;
  waterLitres?: number;
  /** @deprecated Legacy backup field normalized into waterLitres on load/import */
  waterGlasses?: number;
  sleepHours?: number;
  pillTaken?: boolean;
  careActions?: string[];
  careUpdatedBy?: string;
  notes: string;
  updatedAt: string;
}

export interface CareCircleConfig {
  circleId: string;
  circleKey: string;
  carerName: string;
  role: CareRole;
  status: CareCircleStatus;
  createdAt: string;
  updatedAt: string;
  lastSyncedAt?: string;
  lastCheckInAt?: string;
  checkInSnoozedUntil?: string;
}

export interface CycleSpan {
  id: string;
  startDate: string; // YYYY-MM-DD
  periodEndDate: string; // YYYY-MM-DD (inclusive last bleeding day)
  cycleLength: number | null; // null for the ongoing/latest cycle
  periodLength: number;
}

export type TodaySectionId = 'ticker' | 'hero' | 'strip' | 'whisper' | 'checkin';

export interface TodayLayoutConfig {
  order: TodaySectionId[];
  hidden: TodaySectionId[];
}

export type GeminiModelId =
  | 'gemini-3.5-flash-lite'
  | 'gemini-3.8-flash'
  | 'gemini-helium'
  | 'llama-4-scout'
  | 'llama-3.3-70b';

export const GEMINI_MODEL_OPTIONS: {
  id: GeminiModelId;
  provider: 'gemini' | 'workers-ai';
  label: string;
  desc: string;
}[] = [
  {
    id: 'llama-4-scout',
    provider: 'workers-ai',
    label: 'Llama 4 Scout',
    desc: 'Free open-source · Llama Guard 3',
  },
  {
    id: 'llama-3.3-70b',
    provider: 'workers-ai',
    label: 'Llama 3.3 70B',
    desc: 'Deep open-source · Llama Guard 3',
  },
  {
    id: 'gemini-3.5-flash-lite',
    provider: 'gemini',
    label: 'Flash-Lite 3.5',
    desc: 'Highest free-tier rate limits (default)',
  },
  {
    id: 'gemini-3.8-flash',
    provider: 'gemini',
    label: 'Flash 3.8',
    desc: 'Balanced reasoning & speed',
  },
  {
    id: 'gemini-helium',
    provider: 'gemini',
    label: 'Helium',
    desc: 'Deepest free-tier Gemini model',
  },
];

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  savedLogDate?: string;
}

export interface AiChatMemoryState {
  compactedSummary: string;
  messages: AiChatMessage[];
  compactedAt?: string;
  compactedTurnCount: number;
}

export interface UserSettings {
  displayName: string;
  customNote?: string;
  theme: ThemeId;
  copyTone: CopyTone;
  brandMode: BrandMode;
  discreetCalendar?: boolean;
  goal: UserGoal;
  defaultCycleLength: number;
  cycleLengthMin?: number;
  cycleLengthMax?: number;
  cycleLengthRangeConfigured?: boolean;
  defaultPeriodLength: number;
  lutealLength: number;
  pregnancyDueDate?: string; // YYYY-MM-DD when goal === 'track_pregnancy'
  pinHash?: string; // salted SHA-256 hex if PIN lock enabled
  pinSalt?: string;
  geminiApiKey?: string; // optional BYOK key kept strictly on-device in IndexedDB
  geminiModel?: GeminiModelId;
  aiProxyUrl?: string; // optional Cloudflare Worker URL for free Workers AI + Llama Guard 3
  lastBackupAt?: string; // ISO timestamp of last manual iCloud/Files backup
  backupSnoozedUntil?: string; // ISO timestamp if user tapped Later
  onboardingCompleted: boolean;
  namePromptCompleted?: boolean;
  careCircle?: CareCircleConfig;
  careCirclePromptCompleted?: boolean;
  careCircleGapSnoozedUntil?: string;
  /** Maps cycle startDate (YYYY-MM-DD) -> inclusive last bleeding date when ended early */
  periodEndedDates?: Record<string, string>;
  /** Optional toggle (e.g. hormonal birth control) to hide fertile/ovulation markers */
  hideFertilePredictions?: boolean;
  /** User-added custom symptom, mood, trigger, or activity labels */
  customSymptoms?: string[];
  customMoods?: string[];
  customTriggers?: string[];
  customActivities?: string[];
  /** Personal profile & body goal baselines */
  birthDate?: string; // YYYY-MM-DD
  heightCm?: number;
  weightGoalKg?: number;
  sleepGoalHours?: number;
  /** Symptom-checker background imported from Flo or user profile */
  healthProfile?: HealthProfileAssessment;
  /** Custom ordering & visibility of Today screen sections */
  todayLayout?: TodayLayoutConfig;
}

export interface CyclePrediction {
  currentCycleStart: string | null;
  currentCycleDay: number | null;
  currentPhase: CyclePhase | null;
  averageCycleLength: number;
  cycleLengthStdDev: number;
  averagePeriodLength: number;
  isIrregular: boolean;
  nextPeriodStart: string | null;
  nextPeriodEnd: string | null;
  nextPeriodWindowMin: string | null;
  nextPeriodWindowMax: string | null;
  daysUntilNextPeriod: number | null;
  isPeriodDelayed: boolean;
  daysLate: number;
  currentPeriodDuration: number | null;
  currentPeriodExpectedDuration: number;
  predictedCurrentPeriod: { start: string; end: string } | null;
  previousCycle: CycleSpan | null;
  completedCycleCount: number;
  dataSource: 'user_history' | 'user_partial' | 'baseline';
  cycleSpans: CycleSpan[];
  ovulationDate: string | null;
  ovulationConfirmedBy: 'estimate' | 'lh_test' | 'bbt_shift';
  fertileStart: string | null;
  fertileEnd: string | null;
  daysUntilOvulation: number | null;
  predictedFuturePeriods: Array<{ start: string; end: string }>;
  pregnancyWeek?: number;
  pregnancyDay?: number;
}

export interface DaySummary {
  date: string;
  hasLog: boolean;
  log?: DailyLog;
  isLoggedPeriod: boolean;
  isSpotting: boolean;
  isPredictedPeriod: boolean;
  isDelayedPeriod: boolean;
  isFertile: boolean;
  isOvulation: boolean;
  phase: CyclePhase | null;
  cycleDay: number | null;
}

export interface AppBackup {
  version: 1;
  exportedAt: string;
  settings: UserSettings;
  logs: DailyLog[];
}

export const SYMPTOM_OPTIONS = [
  'Cramps',
  'Drawing pain',
  'Abdominal pain',
  'Tender breasts',
  'Bloating',
  'Fatigue',
  'Acne',
  'Increased appetite',
  'Cravings',
  'Headache',
  'Backache',
  'Nausea',
  'Feel good',
  'Hot flashes',
  'Night sweats',
  'Insomnia',
  'Brain fog',
  'Joint pain',
] as const;

export const MOOD_OPTIONS = [
  'Calm',
  'Happy',
  'Neutral',
  'Energetic',
  'Swings',
  'Mood swings',
  'Low energy',
  'Sad',
  'Anxious',
  'Panic',
  'Irritated',
  'Angry',
  'Very self-critical',
] as const;

export const TRIGGER_OPTIONS = [
  'Stress',
  'Travel',
  'Illness',
  'Poor sleep',
  'Alcohol',
  'Medication',
] as const;

export const ACTIVITY_OPTIONS = [
  'Walking',
  'Yoga',
  'Running',
  'Strength',
  'Cycling',
  'Swimming',
  'Rest',
] as const;

export const GOAL_LABELS: Record<UserGoal, string> = {
  track_cycle: 'Track cycle',
  get_pregnant: 'Trying to conceive',
  track_pregnancy: 'Track pregnancy',
  perimenopause: 'Perimenopause',
};

export const CARE_ROLE_LABELS: Record<CareRole, string> = {
  partner: 'Partner',
  mom: 'Mom',
  sister: 'Sister',
  friend: 'Best friend',
  other: 'Trusted helper',
};

export const CARE_ACTION_OPTIONS = [
  'Heating pad',
  'Warm tea',
  'Pain relief',
  'Meals / snacks',
  'Water & electrolytes',
  'Quiet rest',
  'Errands covered',
] as const;

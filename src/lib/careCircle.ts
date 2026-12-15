import { diffDays, todayKey } from './dates';
import { createEmptyLog } from './storage';
import {
  CARE_ACTION_OPTIONS,
  CARE_ROLE_LABELS,
  type BrandMode,
  type CareCircleConfig,
  type CareRole,
  type CopyTone,
  type CyclePhase,
  type CyclePrediction,
  type DailyLog,
  type FlowIntensity,
  type ThemeId,
  type UserGoal,
  type UserSettings,
} from '../types/cycle';

export interface CareSanitizedLog {
  date: string;
  flow: FlowIntensity;
  symptoms: string[];
  moods: string[];
  careActions: string[];
  careUpdatedBy?: string;
  updatedAt: string;
}

export interface CareSnapshotPrediction {
  currentCycleDay: number | null;
  currentPhase: CyclePhase | null;
  averageCycleLength: number;
  averagePeriodLength: number;
  daysUntilNextPeriod: number | null;
  nextPeriodStart: string | null;
  nextPeriodWindowMin: string | null;
  nextPeriodWindowMax: string | null;
  ovulationDate: string | null;
  fertileStart: string | null;
  fertileEnd: string | null;
  pregnancyWeek?: number;
  pregnancyDay?: number;
}

export interface CareSnapshot {
  version: 1;
  circleId: string;
  recipientName: string;
  carerName: string;
  role: CareRole;
  paused: boolean;
  goal: UserGoal;
  copyTone: CopyTone;
  theme: ThemeId;
  brandMode: BrandMode;
  prediction: CareSnapshotPrediction;
  recentLogs: CareSanitizedLog[];
  updatedAt: string;
}

export interface CareSyncEvent {
  id: string;
  circleId: string;
  date: string;
  flow: FlowIntensity;
  symptoms: string[];
  careActions: string[];
  carerName: string;
  updatedAt: string;
}

export interface CarerSession {
  circleId: string;
  circleKey: string;
  snapshot: CareSnapshot;
  pendingEvents: CareSyncEvent[];
  savedAt: string;
}

export interface CareAdviceSuggestion {
  title: string;
  detail: string;
  careAction?: (typeof CARE_ACTION_OPTIONS)[number];
}

export interface CareAdviceSummary {
  headline: string;
  summary: string;
  suggestions: CareAdviceSuggestion[];
  gentleReminder: string;
}

export interface CareCheckInEvaluation {
  shouldPrompt: boolean;
  reason: 'six_month' | 'tracking_gap' | null;
  gapDays: number;
  hasCarer: boolean;
}

export const CARER_SESSION_STORAGE_KEY = 'kuhu_carer_session_v1';
export const CARE_LOCAL_EVENTS_PREFIX = 'kuhu_care_events_v1_';
export const CARE_BROADCAST_CHANNEL = 'kuhu_care_circle_v1';

const SIX_MONTHS_MS = 180 * 24 * 60 * 60 * 1000;
const CHECKIN_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
const GAP_THRESHOLD_DAYS = 14;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64u: string): Uint8Array {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function getCryptoApi(): Crypto {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    return globalThis.crypto;
  }
  throw new Error('Web Crypto API is required for Care Circle encryption.');
}

async function importAesKey(circleKeyB64: string): Promise<CryptoKey> {
  const cryptoApi = getCryptoApi();
  const rawBytes = base64UrlToBytes(circleKeyB64);
  if (rawBytes.length !== 32) {
    throw new Error('Invalid Care Circle key length.');
  }
  const keyBuffer = new ArrayBuffer(rawBytes.length);
  new Uint8Array(keyBuffer).set(rawBytes);
  return cryptoApi.subtle.importKey('raw', keyBuffer, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function generateCareCredentials(): Promise<{
  circleId: string;
  circleKey: string;
}> {
  const cryptoApi = getCryptoApi();
  const idBytes = new Uint8Array(12);
  const keyBytes = new Uint8Array(32);
  cryptoApi.getRandomValues(idBytes);
  cryptoApi.getRandomValues(keyBytes);
  return {
    circleId: bytesToBase64Url(idBytes),
    circleKey: bytesToBase64Url(keyBytes),
  };
}

export async function createCareCircleConfig(
  carerName: string,
  role: CareRole,
  nowIso = new Date().toISOString()
): Promise<CareCircleConfig> {
  const cleanName = carerName.trim() || CARE_ROLE_LABELS[role];
  const { circleId, circleKey } = await generateCareCredentials();
  return {
    circleId,
    circleKey,
    carerName: cleanName,
    role,
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
    lastCheckInAt: nowIso,
  };
}

export async function encryptCarePayload(circleKeyB64: string, payload: unknown): Promise<string> {
  const cryptoApi = getCryptoApi();
  const key = await importAesKey(circleKeyB64);
  const iv = new Uint8Array(12);
  cryptoApi.getRandomValues(iv);
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuffer = await cryptoApi.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return `${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(cipherBuffer))}`;
}

export async function decryptCarePayload<T>(circleKeyB64: string, token: string): Promise<T> {
  const cryptoApi = getCryptoApi();
  const [ivPart, cipherPart] = token.split('.');
  if (!ivPart || !cipherPart) {
    throw new Error('Malformed encrypted Care Circle token.');
  }
  const key = await importAesKey(circleKeyB64);
  const ivBytes = base64UrlToBytes(ivPart);
  const cipherBytes = base64UrlToBytes(cipherPart);
  const ivBuffer = new ArrayBuffer(ivBytes.length);
  new Uint8Array(ivBuffer).set(ivBytes);
  const cipherBuffer = new ArrayBuffer(cipherBytes.length);
  new Uint8Array(cipherBuffer).set(cipherBytes);
  const plainBuffer = await cryptoApi.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(ivBuffer) },
    key,
    cipherBuffer
  );
  return JSON.parse(new TextDecoder().decode(plainBuffer)) as T;
}

/**
 * Strictly allow-lists non-private cycle & comfort fields for Care Circle.
 * NEVER includes private notes, intimacy, pregnancy test results, PINs, or API keys.
 */
export function sanitizeLogForCare(log: DailyLog): CareSanitizedLog {
  return {
    date: log.date,
    flow: log.flow,
    symptoms: [...log.symptoms],
    moods: [...log.moods],
    careActions: [...(log.careActions ?? [])],
    ...(log.careUpdatedBy ? { careUpdatedBy: log.careUpdatedBy } : {}),
    updatedAt: log.updatedAt,
  };
}

export function buildCareSnapshot(
  prediction: CyclePrediction,
  logs: DailyLog[],
  settings: UserSettings,
  maxRecentLogs = 14,
  nowIso = new Date().toISOString()
): CareSnapshot {
  const circle = settings.careCircle;
  const recipientName =
    settings.brandMode === 'discreet'
      ? 'Friend'
      : settings.displayName.trim() || 'Friend';

  const recentLogs = logs
    .slice(-Math.max(1, maxRecentLogs))
    .map(sanitizeLogForCare)
    .filter(
      (l) =>
        l.flow !== 'none' ||
        l.symptoms.length > 0 ||
        l.moods.length > 0 ||
        l.careActions.length > 0
    );

  return {
    version: 1,
    circleId: circle?.circleId ?? 'pending',
    recipientName,
    carerName: circle?.carerName ?? 'Helper',
    role: circle?.role ?? 'partner',
    paused: circle?.status === 'paused',
    goal: settings.goal,
    copyTone: settings.copyTone,
    theme: settings.theme,
    brandMode: settings.brandMode,
    prediction: {
      currentCycleDay: prediction.currentCycleDay,
      currentPhase: prediction.currentPhase,
      averageCycleLength: prediction.averageCycleLength,
      averagePeriodLength: prediction.averagePeriodLength,
      daysUntilNextPeriod: prediction.daysUntilNextPeriod,
      nextPeriodStart: prediction.nextPeriodStart,
      nextPeriodWindowMin: prediction.nextPeriodWindowMin,
      nextPeriodWindowMax: prediction.nextPeriodWindowMax,
      ovulationDate: prediction.ovulationDate,
      fertileStart: prediction.fertileStart,
      fertileEnd: prediction.fertileEnd,
      pregnancyWeek: prediction.pregnancyWeek,
      pregnancyDay: prediction.pregnancyDay,
    },
    recentLogs,
    updatedAt: nowIso,
  };
}

export async function buildCareShareUrl(
  baseHref: string,
  config: CareCircleConfig,
  prediction: CyclePrediction,
  logs: DailyLog[],
  settings: UserSettings
): Promise<string> {
  const compactSnapshot = buildCareSnapshot(prediction, logs, settings, 4);
  const encryptedSnapshot = await encryptCarePayload(config.circleKey, compactSnapshot);
  const url = new URL(baseHref);
  url.search = '?care=1';
  const hashParams = new URLSearchParams({
    c: config.circleId,
    k: config.circleKey,
    p: encryptedSnapshot,
  });
  url.hash = hashParams.toString();
  return url.toString();
}

export async function parseCareUrl(href: string): Promise<{
  circleId: string;
  circleKey: string;
  snapshot: CareSnapshot;
} | null> {
  try {
    const url = new URL(href);
    const hashRaw = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
    const hashParams = new URLSearchParams(hashRaw);
    const circleId = hashParams.get('c');
    const circleKey = hashParams.get('k');
    const payloadToken = hashParams.get('p');

    const isCareRoute = url.searchParams.get('care') === '1' || Boolean(circleId && circleKey && payloadToken);
    if (!isCareRoute || !circleId || !circleKey || !payloadToken) {
      return null;
    }

    const snapshot = await decryptCarePayload<CareSnapshot>(circleKey, payloadToken);
    if (!snapshot || snapshot.version !== 1) return null;
    return { circleId, circleKey, snapshot };
  } catch {
    return null;
  }
}

export async function buildCareSyncBackUrl(
  baseHref: string,
  circleKey: string,
  event: CareSyncEvent
): Promise<string> {
  const token = await encryptCarePayload(circleKey, event);
  const url = new URL(baseHref);
  url.search = '?careSync=1';
  url.hash = new URLSearchParams({ e: token }).toString();
  return url.toString();
}

export async function parseCareSyncBackUrl(
  href: string,
  circleKey: string
): Promise<CareSyncEvent | null> {
  try {
    const url = new URL(href);
    if (url.searchParams.get('careSync') !== '1') return null;
    const hashRaw = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
    const token = new URLSearchParams(hashRaw).get('e');
    if (!token) return null;
    const event = await decryptCarePayload<CareSyncEvent>(circleKey, token);
    if (!event || !event.date || !event.id) return null;
    return event;
  } catch {
    return null;
  }
}

/**
 * Merges a Carer Helper log entry directly into the user's DailyLog without overwriting
 * her private notes or explicit personal flow entries. Auto-saves cleanly with zero approval chores.
 */
export function mergeCareEventIntoLog(existing: DailyLog | undefined, event: CareSyncEvent): DailyLog {
  const base = existing ?? createEmptyLog(event.date);
  const nextFlow =
    event.flow !== 'none' && (base.flow === 'none' || Boolean(base.careUpdatedBy))
      ? event.flow
      : base.flow;

  return {
    ...base,
    flow: nextFlow,
    symptoms: Array.from(new Set([...base.symptoms, ...event.symptoms])),
    careActions: Array.from(new Set([...(base.careActions ?? []), ...event.careActions])),
    careUpdatedBy: event.carerName,
    notes: base.notes,
    updatedAt: event.updatedAt || new Date().toISOString(),
  };
}

export function createCareSyncEvent(
  circleId: string,
  carerName: string,
  date: string,
  flow: FlowIntensity,
  symptoms: string[],
  careActions: string[],
  nowIso = new Date().toISOString()
): CareSyncEvent {
  const rand =
    typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues
      ? bytesToBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(8)))
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  return {
    id: `ce_${rand}`,
    circleId,
    date,
    flow,
    symptoms: [...symptoms],
    careActions: [...careActions],
    carerName: carerName.trim() || 'Helper',
    updatedAt: nowIso,
  };
}

export function loadCarerSession(): CarerSession | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CARER_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CarerSession;
    if (!parsed?.circleId || !parsed?.circleKey || !parsed?.snapshot) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveCarerSession(session: CarerSession): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CARER_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore quota errors
  }
}

export function clearCarerSession(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(CARER_SESSION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function enqueueLocalCareEvent(event: CareSyncEvent): void {
  if (typeof localStorage !== 'undefined') {
    try {
      const key = `${CARE_LOCAL_EVENTS_PREFIX}${event.circleId}`;
      const existingRaw = localStorage.getItem(key);
      const list = existingRaw ? (JSON.parse(existingRaw) as CareSyncEvent[]) : [];
      const deduped = [...list.filter((e) => e.id !== event.id), event].slice(-50);
      localStorage.setItem(key, JSON.stringify(deduped));
    } catch {
      // ignore storage errors
    }
  }
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(CARE_BROADCAST_CHANNEL);
      ch.postMessage({ type: 'care_event', event });
      ch.close();
    } catch {
      // ignore BroadcastChannel errors
    }
  }
}

export function drainLocalCareEvents(circleId: string): CareSyncEvent[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const key = `${CARE_LOCAL_EVENTS_PREFIX}${circleId}`;
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    localStorage.removeItem(key);
    const parsed = JSON.parse(raw) as CareSyncEvent[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function normalizeRelayUrl(relayBaseUrl: string): string {
  return relayBaseUrl.trim().replace(/\/+$/, '');
}

export async function pushCareSnapshotToRelay(
  relayBaseUrl: string,
  config: CareCircleConfig,
  snapshot: CareSnapshot
): Promise<boolean> {
  const base = normalizeRelayUrl(relayBaseUrl);
  if (!base) return false;
  try {
    const encrypted = await encryptCarePayload(config.circleKey, snapshot);
    const res = await fetch(`${base}/care/${encodeURIComponent(config.circleId)}/snapshot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ encrypted }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchCareSnapshotFromRelay(
  relayBaseUrl: string,
  circleId: string,
  circleKey: string
): Promise<CareSnapshot | null> {
  const base = normalizeRelayUrl(relayBaseUrl);
  if (!base) return null;
  try {
    const res = await fetch(`${base}/care/${encodeURIComponent(circleId)}/snapshot`, {
      method: 'GET',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { encrypted?: string };
    if (!data.encrypted) return null;
    return await decryptCarePayload<CareSnapshot>(circleKey, data.encrypted);
  } catch {
    return null;
  }
}

export async function pushCareEventToRelay(
  relayBaseUrl: string,
  circleId: string,
  circleKey: string,
  event: CareSyncEvent
): Promise<boolean> {
  const base = normalizeRelayUrl(relayBaseUrl);
  if (!base) return false;
  try {
    const encrypted = await encryptCarePayload(circleKey, event);
    const res = await fetch(`${base}/care/${encodeURIComponent(circleId)}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: event.id, encrypted }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function pullCareEventsFromRelay(
  relayBaseUrl: string,
  circleId: string,
  circleKey: string
): Promise<CareSyncEvent[]> {
  const base = normalizeRelayUrl(relayBaseUrl);
  if (!base) return [];
  try {
    const res = await fetch(`${base}/care/${encodeURIComponent(circleId)}/events`, {
      method: 'GET',
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      events?: Array<{ id: string; encrypted: string }>;
    };
    if (!Array.isArray(data.events) || data.events.length === 0) return [];
    const decrypted: CareSyncEvent[] = [];
    for (const item of data.events) {
      try {
        const ev = await decryptCarePayload<CareSyncEvent>(circleKey, item.encrypted);
        if (ev?.date && ev?.id) decrypted.push(ev);
      } catch {
        // skip unreadable item
      }
    }
    return decrypted;
  } catch {
    return [];
  }
}

export async function ackCareEventsOnRelay(
  relayBaseUrl: string,
  circleId: string,
  ids: string[]
): Promise<boolean> {
  const base = normalizeRelayUrl(relayBaseUrl);
  if (!base || ids.length === 0) return false;
  try {
    const res = await fetch(`${base}/care/${encodeURIComponent(circleId)}/ack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function revokeCareCircleOnRelay(
  relayBaseUrl: string,
  circleId: string
): Promise<boolean> {
  const base = normalizeRelayUrl(relayBaseUrl);
  if (!base) return false;
  try {
    const res = await fetch(`${base}/care/${encodeURIComponent(circleId)}`, {
      method: 'DELETE',
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Builds tailored, symptom- and phase-aware Care Advice for the helper without ever touching private notes.
 */
export function buildTailoredCareAdvice(
  snapshot: CareSnapshot,
  activeLog?: CareSanitizedLog
): CareAdviceSummary {
  const name = snapshot.recipientName;
  const phase = snapshot.prediction.currentPhase;
  const symptoms = activeLog?.symptoms ?? [];
  const flow = activeLog?.flow ?? 'none';

  const suggestions: CareAdviceSuggestion[] = [];

  if (symptoms.includes('Cramps') || symptoms.includes('Backache')) {
    suggestions.push({
      title: 'Warmth first',
      detail: `Offer a heating pad or hot-water bottle for ${name}’s lower belly or lower back.`,
      careAction: 'Heating pad',
    });
    suggestions.push({
      title: 'Soothing mug',
      detail: 'Bring ginger, chamomile, or warm water to help smooth muscle tension.',
      careAction: 'Warm tea',
    });
  }

  if (flow === 'heavy' || flow === 'clots') {
    suggestions.push({
      title: 'Iron & hydration boost',
      detail: 'Keep electrolytes or water nearby plus an easy iron-rich snack or warm meal.',
      careAction: 'Water & electrolytes',
    });
    suggestions.push({
      title: 'Take errands off her plate',
      detail: 'Offer to handle groceries, dishes, or pickup runs so she can rest comfortably.',
      careAction: 'Errands covered',
    });
  }

  if (symptoms.includes('Headache') || symptoms.includes('Fatigue') || symptoms.includes('Insomnia')) {
    suggestions.push({
      title: 'Low-stimulation pocket',
      detail: 'Dim bright lights, lower screen volume, and protect a quiet hour of rest.',
      careAction: 'Quiet rest',
    });
  }

  if (symptoms.includes('Hot flashes') || symptoms.includes('Night sweats')) {
    suggestions.push({
      title: 'Cool comfort',
      detail: 'Keep cold water, a light layer, or a fan nearby without making a fuss.',
      careAction: 'Water & electrolytes',
    });
  }

  if (symptoms.includes('Cravings') || symptoms.includes('Nausea') || symptoms.includes('Bloating')) {
    suggestions.push({
      title: 'Gentle nourishment',
      detail:
        symptoms.includes('Nausea')
          ? 'Small plain bites (toast, fruit, ginger tea) beat heavy meals right now.'
          : 'Surprise her with a favorite cozy snack or balanced magnesium-rich treat.',
      careAction: 'Meals / snacks',
    });
  }

  // Phase-tailored defaults if few symptom cards triggered
  if (suggestions.length < 3) {
    if (phase === 'menstrual' || flow !== 'none') {
      suggestions.push(
        {
          title: 'Cozy warmth & zero chores',
          detail: `Early period days take real energy—handle dinner or small errands without asking twice.`,
          careAction: 'Errands covered',
        },
        {
          title: 'Heating pad & hydration',
          detail: 'Keep a warm drink and cozy throw within arm’s reach.',
          careAction: 'Heating pad',
        }
      );
    } else if (phase === 'luteal') {
      suggestions.push(
        {
          title: 'Buffer the pre-period dip',
          detail:
            snapshot.prediction.daysUntilNextPeriod !== null &&
            snapshot.prediction.daysUntilNextPeriod <= 4
              ? `Period may arrive in ~${snapshot.prediction.daysUntilNextPeriod} days—extra patience and warm snacks go a long way.`
              : 'Progesterone makes evenings feel slower—keep plans low-key and cozy.',
          careAction: 'Meals / snacks',
        },
        {
          title: 'Protect wind-down time',
          detail: 'Quiet evening routines and early rest help smooth luteal fatigue.',
          careAction: 'Quiet rest',
        }
      );
    } else if (phase === 'fertile' || phase === 'ovulation') {
      suggestions.push({
        title: 'Match rising energy',
        detail:
          snapshot.goal === 'get_pregnant'
            ? 'Peak fertile window—keep hydration steady, mornings calm, and connection unhurried.'
            : 'Estrogen tends to lift mood and momentum—great time for a walk or fun dinner together.',
        careAction: 'Water & electrolytes',
      });
    } else if (phase === 'pregnancy' || snapshot.goal === 'track_pregnancy') {
      suggestions.push(
        {
          title: 'Small steady nourishment',
          detail: 'Keep water and easy protein snacks nearby so energy stays even.',
          careAction: 'Meals / snacks',
        },
        {
          title: 'Extra rest cushion',
          detail: 'Take over standing chores and build in guilt-free rest.',
          careAction: 'Quiet rest',
        }
      );
    } else {
      suggestions.push(
        {
          title: 'Light, steady check-in',
          detail: `Ask ${name} one simple question: “Tea, snack, or quiet time right now?”`,
          careAction: 'Warm tea',
        },
        {
          title: 'Cover one daily detail',
          detail: 'Taking one small task off her list keeps the day feeling effortless.',
          careAction: 'Errands covered',
        }
      );
    }
  }

  const dedupedSuggestions = suggestions.filter(
    (item, idx, arr) => arr.findIndex((other) => other.title === item.title) === idx
  );

  let headline = `Supporting ${name} today`;
  let summary = 'Small, low-pressure comfort acts make the biggest difference.';

  if (phase === 'menstrual' || flow !== 'none') {
    headline = 'Warmth, rest & lighter load';
    summary =
      snapshot.prediction.currentCycleDay !== null
        ? `Cycle Day ${snapshot.prediction.currentCycleDay} · Focus on physical comfort, fluids, and taking daily errands off her plate.`
        : 'Flow logged today · Focus on warmth, fluids, and unhurried rest.';
  } else if (phase === 'luteal') {
    headline = 'Soft landing & steady energy';
    summary =
      snapshot.prediction.daysUntilNextPeriod !== null && snapshot.prediction.daysUntilNextPeriod <= 5
        ? `Period likely within ~${snapshot.prediction.daysUntilNextPeriod} days—steady snacks, calm evenings, and zero extra friction help most.`
        : 'Luteal phase · Gentle pace, hydration, and thoughtful comfort go far.';
  } else if (phase === 'fertile' || phase === 'ovulation') {
    headline = 'Bright momentum & hydration';
    summary =
      snapshot.goal === 'get_pregnant'
        ? 'Fertile window active · Keep things calm, hydrated, and supportive.'
        : 'Often a higher-energy window · Great day to enjoy time together or plan something light.';
  } else if (phase === 'pregnancy') {
    headline = `Week ${snapshot.prediction.pregnancyWeek ?? ''} gentle support`.trim();
    summary = 'Prioritize hydration, easy snacks, and taking physical chores off her plate.';
  } else if (snapshot.goal === 'perimenopause') {
    headline = 'Cool comfort & steady sleep';
    summary = 'Shifting rhythms respond best to cool air, hydration, and calm wind-down cues.';
  }

  return {
    headline,
    summary,
    suggestions: dedupedSuggestions.slice(0, 4),
    gentleReminder:
      'If pain is severe, sudden, or bleeding soaks through pads hourly, encourage checking in with a clinician.',
  };
}

/**
 * Evaluates whether to show the positive-tone 6-month or uncovered tracking gap check-in.
 */
export function evaluateCareCircleCheckIn(
  logs: DailyLog[],
  settings: UserSettings,
  nowMs = Date.now(),
  today = todayKey()
): CareCheckInEvaluation {
  const circle = settings.careCircle;
  const hasCarer = Boolean(circle);

  if (!settings.onboardingCompleted || !settings.careCirclePromptCompleted) {
    return { shouldPrompt: false, reason: null, gapDays: 0, hasCarer };
  }

  const snoozeIso = circle?.checkInSnoozedUntil ?? settings.careCircleGapSnoozedUntil;
  if (snoozeIso) {
    const snoozeMs = Date.parse(snoozeIso);
    if (!Number.isNaN(snoozeMs) && snoozeMs > nowMs) {
      return { shouldPrompt: false, reason: null, gapDays: 0, hasCarer };
    }
  }

  if (circle?.lastCheckInAt) {
    const lastCheckMs = Date.parse(circle.lastCheckInAt);
    if (!Number.isNaN(lastCheckMs) && nowMs - lastCheckMs < CHECKIN_COOLDOWN_MS) {
      return { shouldPrompt: false, reason: null, gapDays: 0, hasCarer };
    }
  }

  const latestLogDate = logs.length > 0 ? logs[logs.length - 1].date : null;
  const gapDays = latestLogDate ? Math.max(0, diffDays(latestLogDate, today)) : 0;

  if (circle) {
    const anchorIso = circle.lastCheckInAt ?? circle.createdAt;
    const anchorMs = Date.parse(anchorIso);
    if (!Number.isNaN(anchorMs) && nowMs - anchorMs >= SIX_MONTHS_MS) {
      return { shouldPrompt: true, reason: 'six_month', gapDays, hasCarer: true };
    }
  }

  if (logs.length >= 3 && gapDays >= GAP_THRESHOLD_DAYS) {
    return { shouldPrompt: true, reason: 'tracking_gap', gapDays, hasCarer };
  }

  return { shouldPrompt: false, reason: null, gapDays, hasCarer };
}

export function getCareCheckInCopy(
  reason: 'six_month' | 'tracking_gap',
  carerName?: string,
  gapDays = 0
): { title: string; subtitle: string; coverageHighlights: string[] } {
  if (reason === 'six_month') {
    const helperLabel = carerName?.trim() || 'your helper';
    return {
      title: '6-month Care Circle check-in',
      subtitle: `Six months of rhythm together! Having ${helperLabel} in your corner adds calm coverage on full days without extra work for you.`,
      coverageHighlights: [
        'Helper check-ins cover busy days so predictions stay steady',
        'Flow, symptoms & comfort care auto-save with zero morning chores',
        'Private notes, intimacy & personal tests always stay yours alone',
      ],
    };
  }

  const gapText =
    gapDays >= 14
      ? `Life got wonderfully full over the last ${gapDays} days—quiet stretches in a journal are completely normal.`
      : 'Quiet stretches in a journal are completely normal whenever life gets busy.';

  return {
    title: 'Extra coverage for busy weeks',
    subtitle: `${gapText} A trusted Care Circle helper can lightly cover flow, comfort care, or symptoms so your rhythm stays clear.`,
    coverageHighlights: [
      'Covers quiet patches effortlessly when you have a full week',
      'Tailored Care Advice helps them bring the right comfort right away',
      'Private notes & personal details remain 100% hidden from helpers',
    ],
  };
}

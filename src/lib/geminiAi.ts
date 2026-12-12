import {
  MOOD_OPTIONS,
  SYMPTOM_OPTIONS,
  type CopyTone,
  type CyclePrediction,
  type DailyLog,
  type FlowIntensity,
  type OvulationTestResult,
  type UserSettings,
} from '../types/cycle';

const GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

/**
 * Optional self-hosted proxy, set with VITE_GEMINI_PROXY_URL at build time.
 * Empty by default: the public build ships no shared credential and calls no
 * proxy unless you point it at one yourself. Bring-your-own-key is the default.
 */
export function getGeminiProxyUrl(): string {
  const envUrl = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
    ?.VITE_GEMINI_PROXY_URL;
  return (envUrl ?? '').trim();
}

export function isGeminiAvailable(apiKey?: string): boolean {
  return Boolean(apiKey?.trim() || getGeminiProxyUrl());
}

/**
 * Pure local natural-language check-in parser that works 100% offline with zero API calls.
 */
export function parseNaturalCheckinOffline(text: string, base: DailyLog): DailyLog {
  const lower = text.toLowerCase();
  const next: DailyLog = {
    ...base,
    symptoms: [...base.symptoms],
    moods: [...base.moods],
    updatedAt: new Date().toISOString(),
  };

  // Flow intensity
  if (/\b(clots?|clotting)\b/.test(lower)) next.flow = 'clots';
  else if (/\bheavy\b/.test(lower)) next.flow = 'heavy';
  else if (/\bmedium\b|\bmoderate\b/.test(lower)) next.flow = 'medium';
  else if (/\blight\b/.test(lower)) next.flow = 'light';
  else if (/\bspotting\b|\bspotted\b/.test(lower)) next.flow = 'spotting';
  else if (/\b(period|bleeding|started)\b/.test(lower) && next.flow === 'none') next.flow = 'medium';

  // Symptoms
  const symSynonyms: Array<[RegExp, (typeof SYMPTOM_OPTIONS)[number]]> = [
    [/\bcramp(s|y|ing)?\b/, 'Cramps'],
    [/\bbloat(ed|ing)?\b/, 'Bloating'],
    [/\bheadache|migraine\b/, 'Headache'],
    [/\bback\s*(ache|pain)\b/, 'Backache'],
    [/\btender|sore\s*breast/, 'Tender breasts'],
    [/\b(fatigue|tired|exhausted|sleepy|drained)\b/, 'Fatigue'],
    [/\bacne|breakout|pimple\b/, 'Acne'],
    [/\b(crav(e|ing|ings)|chocolate|sweet|hungry)\b/, 'Cravings'],
    [/\bnause(a|ous)\b/, 'Nausea'],
    [/\bhot\s*flash/, 'Hot flashes'],
    [/\bnight\s*sweat/, 'Night sweats'],
    [/\binsomnia|can'?t sleep|awake\b/, 'Insomnia'],
    [/\bbrain\s*fog|foggy\b/, 'Brain fog'],
    [/\bjoint\s*pain|achy\b/, 'Joint pain'],
  ];
  for (const [re, label] of symSynonyms) {
    if (re.test(lower) && !next.symptoms.includes(label)) {
      next.symptoms.push(label);
    }
  }

  // Moods
  const moodSynonyms: Array<[RegExp, (typeof MOOD_OPTIONS)[number]]> = [
    [/\bcalm|chill|relaxed\b/, 'Calm'],
    [/\bhappy|good|great|joy|bright\b/, 'Happy'],
    [/\benergetic|high energy|pumped\b/, 'Energetic'],
    [/\banxious|anxiet(y)|stressed|worried\b/, 'Anxious'],
    [/\birritated|annoyed|grumpy|moody\b/, 'Irritated'],
    [/\bsad|down|cry(ing)?|blue\b/, 'Sad'],
    [/\bmood\s*swings?\b/, 'Mood swings'],
    [/\blow\s*energy|sluggish\b/, 'Low energy'],
  ];
  for (const [re, label] of moodSynonyms) {
    if (re.test(lower) && !next.moods.includes(label)) {
      next.moods.push(label);
    }
  }

  // Temperature (°C or °F)
  const tempMatch = lower.match(/(?:temp|bbt|temperature)?\s*(\d{2}(?:\.\d{1,2})?)\s*°?\s*([cf])?/i);
  if (tempMatch) {
    let val = Number(tempMatch[1]);
    const unit = tempMatch[2]?.toLowerCase();
    if (unit === 'f' || (val >= 95 && val <= 104)) {
      val = ((val - 32) * 5) / 9;
    }
    if (val >= 34.5 && val <= 41.5) {
      next.bbtCelsius = Number(val.toFixed(2));
    }
  }

  // Sleep hours
  const sleepMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:hrs?|hours?)\s*(?:of\s*)?(?:sleep)?|slept\s*(\d+(?:\.\d+)?)/i);
  if (sleepMatch) {
    const hrs = Number(sleepMatch[1] ?? sleepMatch[2]);
    if (hrs >= 0 && hrs <= 24) next.sleepHours = hrs;
  }

  // Water glasses
  const waterMatch = lower.match(/(\d+)\s*(?:glasses?|cups?)\s*(?:of\s*)?water|drank\s*(\d+)\s*water/i);
  if (waterMatch) {
    const glasses = Number(waterMatch[1] ?? waterMatch[2]);
    if (glasses >= 0 && glasses <= 30) next.waterGlasses = glasses;
  }

  // LH ovulation test
  if (/\blh\s*(pos|positive|\+)|positive\s*lh\b/.test(lower)) {
    next.ovulationTest = 'positive';
  } else if (/\blh\s*(neg|negative|-)|negative\s*lh\b/.test(lower)) {
    next.ovulationTest = 'negative';
  }

  // Daily pill
  if (/\btook\s*(my\s*)?pill|pill\s*taken\b/.test(lower)) {
    next.pillTaken = true;
  }

  // Preserve original text cleanly as note if none set yet
  if (!next.notes.trim() && text.trim()) {
    next.notes = text.trim();
  }

  return next;
}

/**
 * Builds a de-identified cycle context summary (strips displayName & raw notes for privacy).
 */
export function buildDeidentifiedCycleContext(
  prediction: CyclePrediction,
  logs: DailyLog[],
  settings: UserSettings
): string {
  const recent = logs.slice(-7).map((l) => {
    const parts = [l.date];
    if (l.flow !== 'none') parts.push(`flow:${l.flow}`);
    if (l.symptoms.length > 0) parts.push(`symptoms:[${l.symptoms.join(',')}]`);
    if (l.moods.length > 0) parts.push(`moods:[${l.moods.join(',')}]`);
    if (typeof l.bbtCelsius === 'number') parts.push(`bbt:${l.bbtCelsius}C`);
    if (l.ovulationTest !== 'none') parts.push(`lh:${l.ovulationTest}`);
    return parts.join(' ');
  });

  return [
    `Goal: ${settings.goal}`,
    `Current cycle day: ${prediction.currentCycleDay ?? 'unknown'}`,
    `Current phase: ${prediction.currentPhase ?? 'unknown'}`,
    `Average cycle: ${prediction.averageCycleLength}d (stdDev ±${prediction.cycleLengthStdDev}d)`,
    `Average period: ${prediction.averagePeriodLength}d`,
    `Days until next period: ${prediction.daysUntilNextPeriod ?? 'unknown'}`,
    `Recent logs (up to 7 days): ${recent.length > 0 ? recent.join(' | ') : 'none yet'}`,
  ].join('\n');
}

function voiceInstruction(tone: CopyTone): string {
  if (tone === 'sassy_funny') return 'Be playful, warm, concise, and gently witty.';
  if (tone === 'sweet_cozy') return 'Be gentle, soothing, warm, and reassuring.';
  return 'Be warm, bright, grounded, and concisely practical.';
}

async function callGemini(apiKey: string | undefined, body: Record<string, unknown>): Promise<string> {
  const trimmedKey = apiKey?.trim();
  const proxyUrl = getGeminiProxyUrl();
  if (!trimmedKey && !proxyUrl) {
    throw new Error('Add your own Gemini API key in Profile settings to use Kuhu AI.');
  }

  const endpoint = trimmedKey ? GEMINI_ENDPOINT : proxyUrl;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (trimmedKey) {
    headers['x-goog-api-key'] = trimmedKey;
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      res.status === 400 || res.status === 401 || res.status === 403
        ? 'Gemini rejected the request credentials. Check the API key saved in Profile settings.'
        : `Gemini request failed (${res.status})${errText ? `: ${errText.slice(0, 100)}` : ''}`
    );
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const reply = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!reply) throw new Error('Gemini returned an empty response.');
  return reply;
}

export async function askGeminiCoach(
  apiKey: string | undefined,
  question: string,
  prediction: CyclePrediction,
  logs: DailyLog[],
  settings: UserSettings
): Promise<string> {
  const context = buildDeidentifiedCycleContext(prediction, logs, settings);
  const systemPrompt = [
    'You are Kuhu, a kind, scientifically grounded women’s cycle companion.',
    voiceInstruction(settings.copyTone),
    'Keep answers under 120 words, structured cleanly in plain text or short bullets.',
    'Never diagnose medical conditions; remind the user to check with a clinician for severe pain or persistent irregularity.',
  ].join(' ');

  return callGemini(apiKey, {
    system_instruction: { parts: [{ text: systemPrompt }] },
    contents: [
      {
        parts: [
          {
            text: `Cycle context (anonymous):\n${context}\n\nQuestion:\n${question.trim()}`,
          },
        ],
      },
    ],
  });
}

const DAILY_TIP_CACHE_KEY = 'kuhu_daily_ai_tip_v1';

export async function getDailyGeminiTip(
  apiKey: string | undefined,
  prediction: CyclePrediction,
  logs: DailyLog[],
  settings: UserSettings,
  todayDateKey: string
): Promise<string | null> {
  if (!isGeminiAvailable(apiKey)) return null;
  const cacheSig = `${todayDateKey}:${prediction.currentPhase ?? 'none'}:${prediction.currentCycleDay ?? 'x'}:${logs.length}:${settings.copyTone}`;

  try {
    const cachedRaw = localStorage.getItem(DAILY_TIP_CACHE_KEY);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw) as { sig?: string; tip?: string };
      if (cached.sig === cacheSig && cached.tip) {
        return cached.tip;
      }
    }
  } catch {
    // ignore storage read issues
  }

  try {
    const context = buildDeidentifiedCycleContext(prediction, logs, settings);
    const tip = await callGemini(apiKey, {
      system_instruction: {
        parts: [
          {
            text: `You are Kuhu, a women's wellness companion. ${voiceInstruction(settings.copyTone)} Write ONE crisp insight tip (max 18 words, single sentence, no markdown or emojis) based on this de-identified cycle context.`,
          },
        ],
      },
      contents: [{ parts: [{ text: context }] }],
    });
    const clean = tip.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
    if (!clean) return null;
    try {
      localStorage.setItem(DAILY_TIP_CACHE_KEY, JSON.stringify({ sig: cacheSig, tip: clean }));
    } catch {
      // ignore storage write issues
    }
    return clean;
  } catch {
    return null;
  }
}

export async function parseCheckinWithGemini(
  apiKey: string | undefined,
  text: string,
  base: DailyLog
): Promise<DailyLog> {
  const prompt = `Extract structured daily cycle log fields from this note into strict JSON matching:
{
  "flow": "none" | "spotting" | "light" | "medium" | "heavy" | "clots",
  "symptoms": array from ${JSON.stringify(SYMPTOM_OPTIONS)},
  "moods": array from ${JSON.stringify(MOOD_OPTIONS)},
  "ovulationTest": "none" | "negative" | "positive",
  "bbtCelsius": number or null,
  "sleepHours": number or null,
  "waterGlasses": number or null,
  "pillTaken": boolean or null
}
Note: "${text.trim()}"`;

  try {
    const raw = await callGemini(apiKey, {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' },
    });
    const parsed = JSON.parse(raw) as Partial<{
      flow: FlowIntensity;
      symptoms: string[];
      moods: string[];
      ovulationTest: OvulationTestResult;
      bbtCelsius: number | null;
      sleepHours: number | null;
      waterGlasses: number | null;
      pillTaken: boolean | null;
    }>;

    const validSymptoms = Array.isArray(parsed.symptoms)
      ? parsed.symptoms.filter((s) => (SYMPTOM_OPTIONS as readonly string[]).includes(s))
      : [];
    const validMoods = Array.isArray(parsed.moods)
      ? parsed.moods.filter((m) => (MOOD_OPTIONS as readonly string[]).includes(m))
      : [];

    return {
      ...base,
      flow: parsed.flow && parsed.flow !== 'none' ? parsed.flow : base.flow,
      symptoms: Array.from(new Set([...base.symptoms, ...validSymptoms])),
      moods: Array.from(new Set([...base.moods, ...validMoods])),
      ovulationTest:
        parsed.ovulationTest && parsed.ovulationTest !== 'none'
          ? parsed.ovulationTest
          : base.ovulationTest,
      bbtCelsius:
        typeof parsed.bbtCelsius === 'number' && parsed.bbtCelsius >= 34 && parsed.bbtCelsius <= 41.5
          ? Number(parsed.bbtCelsius.toFixed(2))
          : base.bbtCelsius,
      sleepHours:
        typeof parsed.sleepHours === 'number' && parsed.sleepHours >= 0 && parsed.sleepHours <= 24
          ? parsed.sleepHours
          : base.sleepHours,
      waterGlasses:
        typeof parsed.waterGlasses === 'number' && parsed.waterGlasses >= 0 && parsed.waterGlasses <= 30
          ? parsed.waterGlasses
          : base.waterGlasses,
      pillTaken: typeof parsed.pillTaken === 'boolean' ? parsed.pillTaken : base.pillTaken,
      notes: base.notes.trim() || text.trim(),
      updatedAt: new Date().toISOString(),
    };
  } catch {
    return parseNaturalCheckinOffline(text, base);
  }
}

import {
  ACTIVITY_OPTIONS,
  GEMINI_MODEL_OPTIONS,
  MOOD_OPTIONS,
  SYMPTOM_OPTIONS,
  TRIGGER_OPTIONS,
  type AiChatMemoryState,
  type AiChatMessage,
  type CopyTone,
  type CyclePrediction,
  type DailyLog,
  type FlowIntensity,
  type GeminiModelId,
  type OvulationTestResult,
  type UserSettings,
} from '../types/cycle';
import type { CareSanitizedLog, CareSnapshot } from './careCircle';

export const DEFAULT_GEMINI_MODEL: GeminiModelId = 'gemini-3.5-flash-lite';
export const AI_MEMORY_RECENT_WINDOW = 6;
export const AI_MEMORY_COMPACT_TRIGGER = 8;

const VALID_GEMINI_MODELS = new Set<string>(GEMINI_MODEL_OPTIONS.map((m) => m.id));
const LEGACY_GEMINI_ALIASES: Record<string, GeminiModelId> = {
  'gemini-flash-lite-latest': 'gemini-3.5-flash-lite',
  'gemini-flash-latest': 'gemini-3.8-flash',
  'gemini-pro-latest': 'gemini-helium',
};
const GEMINI_RATE_LIMIT_FALLBACKS: readonly string[] = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
];
const WORKERS_AI_MODEL_IDS = new Set<string>(
  GEMINI_MODEL_OPTIONS.filter((m) => m.provider === 'workers-ai').map((m) => m.id)
);

export function isWorkersAiModel(model?: string): boolean {
  return Boolean(model && WORKERS_AI_MODEL_IDS.has(model));
}

export function resolveGeminiModel(model?: string): GeminiModelId {
  if (model && model in LEGACY_GEMINI_ALIASES) {
    return LEGACY_GEMINI_ALIASES[model];
  }
  if (model && VALID_GEMINI_MODELS.has(model)) {
    return model as GeminiModelId;
  }
  return DEFAULT_GEMINI_MODEL;
}

export function getGeminiEndpoint(model?: string): string {
  const raw = model && model in LEGACY_GEMINI_ALIASES ? LEGACY_GEMINI_ALIASES[model] : model;
  if (raw === 'gemini-3.1-flash-lite') {
    return `https://generativelanguage.googleapis.com/v1beta/models/${raw}:generateContent`;
  }
  const resolved = resolveGeminiModel(raw);
  const geminiModel = isWorkersAiModel(resolved) ? DEFAULT_GEMINI_MODEL : resolved;
  return `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent`;
}

/**
 * Optional self-hosted proxy, set with VITE_GEMINI_PROXY_URL at build time
 * or a user-configured Cloudflare Worker URL in Profile settings.
 * Empty by default: the public open-source build ships no shared credential
 * and calls no proxy unless configured.
 */
export function getGeminiProxyUrl(customProxyUrl?: string): string {
  const custom = (customProxyUrl ?? '').trim();
  if (custom) return custom;
  const envUrl = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
    ?.VITE_GEMINI_PROXY_URL;
  return (envUrl ?? '').trim();
}

export function isGeminiAvailable(apiKey?: string, customProxyUrl?: string): boolean {
  return Boolean(apiKey?.trim() || getGeminiProxyUrl(customProxyUrl));
}

export interface AiGuardrailAssessment {
  status: 'ok' | 'crisis' | 'medical_red_flag';
  directReply?: string;
  urgentNotice?: string;
}

/**
 * Deterministic client-side safety & medical red-flag guardrail that runs before
 * any AI call (Workers AI, Gemini BYOK, or offline).
 */
export function assessAiInputGuardrail(text: string): AiGuardrailAssessment {
  const clean = text.trim();
  if (
    /\b(kill\s*myself|suicide|suicidal|end\s*my\s*life|hurt\s*myself|self[- ]?harm)\b/i.test(clean)
  ) {
    return {
      status: 'crisis',
      directReply:
        'If you are feeling overwhelmed or thinking about hurting yourself, please reach out for support right away: call or text 988 in the US or Canada, contact your local emergency number, or reach a trusted person nearby. You do not have to go through this alone.',
    };
  }
  if (
    /\b(soak(ing)?\s*(a|one)?\s*(pad|tampon).*(hour|hr)|bleeding\s*through.*hour|hemorrhag|faint(ing|ed)|passed\s*out|severe\s*(one[- ]sided|pelvic|abdominal)\s*pain.*fever|ectopic|bleeding\s*(while|during)\s*pregnan)\b/i.test(
      clean
    )
  ) {
    return {
      status: 'medical_red_flag',
      urgentNotice:
        'Urgent care note: symptoms like soaking through a pad every hour for 2+ hours, severe pelvic pain with fever, fainting, or bleeding during pregnancy need prompt in-person medical evaluation.',
    };
  }
  return { status: 'ok' };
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
    [/\bdrawing\s*pain\b/, 'Drawing pain'],
    [/\babdominal\s*pain|belly\s*pain\b/, 'Abdominal pain'],
    [/\bcramp(s|y|ing)?\b/, 'Cramps'],
    [/\bbloat(ed|ing)?\b/, 'Bloating'],
    [/\bheadache|migraine\b/, 'Headache'],
    [/\bback\s*(ache|pain)\b/, 'Backache'],
    [/\btender|sore\s*breast/, 'Tender breasts'],
    [/\b(fatigue|tired|exhausted|sleepy|drained)\b/, 'Fatigue'],
    [/\bacne|breakout|pimple\b/, 'Acne'],
    [/\bincreased\s*appetite\b/, 'Increased appetite'],
    [/\b(crav(e|ing|ings)|chocolate|sweet|hungry)\b/, 'Cravings'],
    [/\bnause(a|ous)\b/, 'Nausea'],
    [/\bfeel(ing)?\s*good\b/, 'Feel good'],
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
    [/\bhappy|great|joy|bright\b/, 'Happy'],
    [/\bneutral\b/, 'Neutral'],
    [/\benergetic|high energy|pumped\b/, 'Energetic'],
    [/\bpanic\b/, 'Panic'],
    [/\banxious|anxiet(y)|worried\b/, 'Anxious'],
    [/\banger|angry\b/, 'Angry'],
    [/\birritated|annoyed|grumpy|moody\b/, 'Irritated'],
    [/\bsad|down|cry(ing)?|blue\b/, 'Sad'],
    [/\bmood\s*swings?\b/, 'Mood swings'],
    [/\bswings?\b/, 'Swings'],
    [/\blow\s*energy|sluggish\b/, 'Low energy'],
    [/\bself[- ]?critical\b/, 'Very self-critical'],
  ];
  for (const [re, label] of moodSynonyms) {
    if (re.test(lower) && !next.moods.includes(label)) {
      next.moods.push(label);
    }
  }

  // Triggers / Life events
  const triggerSynonyms: Array<[RegExp, (typeof TRIGGER_OPTIONS)[number]]> = [
    [/\bstress(ed)?\b/, 'Stress'],
    [/\btravel(ing|led|ed)?|flight|trip\b/, 'Travel'],
    [/\bsick|ill(ness)?|fever|cold\b/, 'Illness'],
    [/\bpoor\s*sleep|bad\s*sleep\b/, 'Poor sleep'],
    [/\balcohol|wine|drink(ing)?\b/, 'Alcohol'],
    [/\bmedication|meds|ibuprofen\b/, 'Medication'],
  ];
  for (const [re, label] of triggerSynonyms) {
    if (re.test(lower)) {
      next.triggers = next.triggers ?? [];
      if (!next.triggers.includes(label)) next.triggers.push(label);
    }
  }

  // Activities
  const activitySynonyms: Array<[RegExp, (typeof ACTIVITY_OPTIONS)[number]]> = [
    [/\bwalk(ing|ed)?\b/, 'Walking'],
    [/\byoga\b/, 'Yoga'],
    [/\brun(ning)?|jog(ging)?\b/, 'Running'],
    [/\bstrength|gym|weights\b/, 'Strength'],
    [/\bcycl(e|ing)|bike\b/, 'Cycling'],
    [/\bswim(ming)?\b/, 'Swimming'],
    [/\brest(ing|ed)?\b/, 'Rest'],
  ];
  for (const [re, label] of activitySynonyms) {
    if (re.test(lower)) {
      next.activities = next.activities ?? [];
      if (!next.activities.includes(label)) next.activities.push(label);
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

  // Water (litres preferred; converts legacy glasses/cups at 0.25 L)
  const litreMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:l|litres?|liters?)\s*(?:of\s*)?(?:water)?/i);
  const glassMatch = lower.match(/(\d+)\s*(?:glasses?|cups?)\s*(?:of\s*)?water|drank\s*(\d+(?:\.\d+)?)\s*water/i);
  if (litreMatch) {
    const litres = Number(litreMatch[1]);
    if (litres >= 0 && litres <= 15) next.waterLitres = Number(litres.toFixed(2));
  } else if (glassMatch) {
    const raw = Number(glassMatch[1] ?? glassMatch[2]);
    if (raw >= 0 && raw <= 30) {
      next.waterLitres = glassMatch[1] ? Number((raw * 0.25).toFixed(2)) : Number(raw.toFixed(2));
    }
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

async function callGemini(
  apiKey: string | undefined,
  body: Record<string, unknown>,
  model?: string,
  customProxyUrl?: string
): Promise<string> {
  const trimmedKey = apiKey?.trim();
  const proxyUrl = getGeminiProxyUrl(customProxyUrl);
  const resolvedModel = resolveGeminiModel(model);
  const wantsWorkersAi = isWorkersAiModel(resolvedModel);

  if (wantsWorkersAi && !proxyUrl && !trimmedKey) {
    throw new Error('Connect a Cloudflare Worker URL or add a Gemini key in Profile settings.');
  }
  if (!trimmedKey && !proxyUrl) {
    throw new Error('Connect a Cloudflare Worker URL or add your Gemini API key in Profile settings.');
  }

  // Open-source Llama models always route through the Cloudflare Worker proxy when configured
  const useProxy = Boolean(proxyUrl) && (wantsWorkersAi || !trimmedKey);
  const effectiveModel = !useProxy && wantsWorkersAi ? DEFAULT_GEMINI_MODEL : resolvedModel;
  const payload = useProxy ? { ...body, model: effectiveModel } : body;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (!useProxy && trimmedKey) {
    headers['x-goog-api-key'] = trimmedKey;
  }

  const candidateModels = useProxy
    ? [effectiveModel]
    : [
        effectiveModel,
        ...GEMINI_RATE_LIMIT_FALLBACKS.filter((m) => m !== effectiveModel),
      ];

  let res: Response | null = null;
  for (let i = 0; i < candidateModels.length; i += 1) {
    const endpoint = useProxy ? proxyUrl : getGeminiEndpoint(candidateModels[i]);
    res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const retryable = res.status === 429 || res.status === 404 || res.status === 503;
    if (res.ok || !retryable || i === candidateModels.length - 1) {
      break;
    }
  }

  if (!res || !res.ok) {
    const errText = res ? await res.text().catch(() => '') : '';
    const status = res?.status ?? 0;
    if (status === 429) {
      throw new Error(
        'Gemini free-tier rate limit reached right now. Wait a few seconds and try again, or switch models above.'
      );
    }
    throw new Error(
      status === 400 || status === 401 || status === 403
        ? 'AI credentials were rejected. Check your API key or Worker settings in Profile.'
        : `AI request failed (${status})${errText ? `: ${errText.slice(0, 100)}` : ''}`
    );
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const reply = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!reply) throw new Error('AI returned an empty response.');
  return reply;
}

/**
 * Converts Markdown-formatted AI text into clean plain text with soft bullet dots
 * so raw *, **, -, #, or backticks never appear in the UI.
 */
export function stripMarkdownForDisplay(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/```[a-zA-Z0-9_-]*\n?/g, '')
    .replace(/```/g, '')
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/(^|[^\w*])\*([^*\n]+)\*([^\w*]|$)/g, '$1$2$3')
    .replace(/(^|[^\w_])_([^_\n]+)_([^\w_]|$)/g, '$1$2$3')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function compactChatMemoryLocally(
  prevSummary: string,
  droppedMessages: AiChatMessage[]
): string {
  const snippets = droppedMessages.map((msg) => {
    const clean = stripMarkdownForDisplay(msg.text).replace(/\s+/g, ' ').trim();
    const clipped = clean.length > 110 ? `${clean.slice(0, 107)}...` : clean;
    return `${msg.role === 'user' ? 'User' : 'Kuhu'}: ${clipped}`;
  });
  const combined = [prevSummary.trim(), ...snippets].filter(Boolean).join(' | ');
  if (combined.length <= 700) return combined;
  return `...${combined.slice(combined.length - 697)}`;
}

async function compactChatMemoryWithGemini(
  apiKey: string | undefined,
  model: string | undefined,
  prevSummary: string,
  droppedMessages: AiChatMessage[],
  customProxyUrl?: string
): Promise<string> {
  const fallback = compactChatMemoryLocally(prevSummary, droppedMessages);
  if (!isGeminiAvailable(apiKey, customProxyUrl) || droppedMessages.length === 0) {
    return fallback;
  }
  const transcript = droppedMessages
    .map((m) => `${m.role === 'user' ? 'User' : 'Kuhu'}: ${m.text.slice(0, 260)}`)
    .join('\n');
  try {
    const summary = await callGemini(
      apiKey,
      {
        skipGuard: true,
        system_instruction: {
          parts: [
            {
              text: 'Summarize ongoing health chat context in plain text (max 90 words, no markdown symbols, omit any personal names). Preserve user questions, logged symptom trends, and practical advice already given.',
            },
          ],
        },
        contents: [
          {
            parts: [
              {
                text: `Previous memory:\n${prevSummary || '(none)'}\n\nTurns to fold into memory:\n${transcript}`,
              },
            ],
          },
        ],
      },
      model,
      customProxyUrl
    );
    const cleaned = stripMarkdownForDisplay(summary).replace(/\s+/g, ' ').trim();
    return cleaned ? cleaned.slice(0, 750) : fallback;
  } catch {
    return fallback;
  }
}

export async function appendAndCompactAiMemory(
  current: AiChatMemoryState,
  addedMessages: AiChatMessage[],
  opts?: { apiKey?: string; model?: string; proxyUrl?: string; forceGemini?: boolean }
): Promise<AiChatMemoryState> {
  const merged = [...current.messages, ...addedMessages];
  if (merged.length <= AI_MEMORY_COMPACT_TRIGGER) {
    return {
      ...current,
      messages: merged,
    };
  }

  const splitIdx = merged.length - AI_MEMORY_RECENT_WINDOW;
  const toCompact = merged.slice(0, splitIdx);
  const recent = merged.slice(splitIdx);
  const nextSummary =
    opts?.forceGemini === true
      ? await compactChatMemoryWithGemini(
          opts?.apiKey,
          opts?.model,
          current.compactedSummary,
          toCompact,
          opts?.proxyUrl
        )
      : compactChatMemoryLocally(current.compactedSummary, toCompact);

  return {
    compactedSummary: nextSummary,
    messages: recent,
    compactedAt: new Date().toISOString(),
    compactedTurnCount: current.compactedTurnCount + toCompact.length,
  };
}

export async function askGeminiCoach(
  apiKey: string | undefined,
  question: string,
  prediction: CyclePrediction,
  logs: DailyLog[],
  settings: UserSettings,
  memory?: AiChatMemoryState
): Promise<string> {
  const guardrail = assessAiInputGuardrail(question);
  if (guardrail.status === 'crisis' && guardrail.directReply) {
    return guardrail.directReply;
  }

  const context = buildDeidentifiedCycleContext(prediction, logs, settings);
  const systemPrompt = [
    'You are Kuhu, a kind, scientifically grounded women’s cycle companion.',
    voiceInstruction(settings.copyTone),
    'Keep answers under 120 words in plain conversational text only—never use Markdown syntax like **, *, -, #, or backticks.',
    'Use any prior conversation memory naturally without repeating what you already said.',
    'Never diagnose medical conditions; remind the user to check with a clinician for severe pain or persistent irregularity.',
  ].join(' ');

  const memoryLines: string[] = [];
  if (memory?.compactedSummary.trim()) {
    memoryLines.push(`Compacted earlier memory:\n${memory.compactedSummary.trim()}`);
  }
  const recentTurns = (memory?.messages ?? []).slice(-AI_MEMORY_RECENT_WINDOW);
  if (recentTurns.length > 0) {
    const turnText = recentTurns
      .map((m) => `${m.role === 'user' ? 'User' : 'Kuhu'}: ${m.text.slice(0, 320)}`)
      .join('\n');
    memoryLines.push(`Recent chat turns:\n${turnText}`);
  }

  const promptSections = [
    `Cycle context (anonymous):\n${context}`,
    ...(memoryLines.length > 0 ? [memoryLines.join('\n\n')] : []),
    `Current message:\n${question.trim()}`,
  ];

  const raw = await callGemini(
    apiKey,
    {
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [
        {
          parts: [
            {
              text: promptSections.join('\n\n'),
            },
          ],
        },
      ],
    },
    settings.geminiModel,
    settings.aiProxyUrl
  );
  const cleaned = stripMarkdownForDisplay(raw);
  if (
    guardrail.status === 'medical_red_flag' &&
    guardrail.urgentNotice &&
    !cleaned.toLowerCase().includes('urgent care') &&
    !cleaned.toLowerCase().includes('medical evaluation')
  ) {
    return `${guardrail.urgentNotice}\n\n${cleaned}`;
  }
  return cleaned;
}

const DAILY_TIP_CACHE_KEY = 'kuhu_daily_ai_tip_v1';

export async function getDailyGeminiTip(
  apiKey: string | undefined,
  prediction: CyclePrediction,
  logs: DailyLog[],
  settings: UserSettings,
  todayDateKey: string
): Promise<string | null> {
  if (!isGeminiAvailable(apiKey, settings.aiProxyUrl)) return null;
  const activeModel = resolveGeminiModel(settings.geminiModel);
  const cacheSig = `${todayDateKey}:${prediction.currentPhase ?? 'none'}:${prediction.currentCycleDay ?? 'x'}:${logs.length}:${settings.copyTone}:${activeModel}`;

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
    const tip = await callGemini(
      apiKey,
      {
        skipGuard: true,
        system_instruction: {
          parts: [
            {
              text: `You are Kuhu, a women's wellness companion. ${voiceInstruction(settings.copyTone)} Write ONE crisp insight tip (max 18 words, single sentence, no markdown or emojis) based on this de-identified cycle context.`,
            },
          ],
        },
        contents: [{ parts: [{ text: context }] }],
      },
      activeModel,
      settings.aiProxyUrl
    );
    const clean = stripMarkdownForDisplay(tip)
      .replace(/\s+/g, ' ')
      .replace(/^["']|["']$/g, '')
      .trim();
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
  base: DailyLog,
  model?: string,
  customProxyUrl?: string
): Promise<DailyLog> {
  const prompt = `Extract structured daily cycle log fields from this note into strict JSON matching:
{
  "flow": "none" | "spotting" | "light" | "medium" | "heavy" | "clots",
  "symptoms": array from ${JSON.stringify(SYMPTOM_OPTIONS)},
  "moods": array from ${JSON.stringify(MOOD_OPTIONS)},
  "triggers": array from ${JSON.stringify(TRIGGER_OPTIONS)},
  "activities": array from ${JSON.stringify(ACTIVITY_OPTIONS)},
  "ovulationTest": "none" | "negative" | "positive",
  "bbtCelsius": number or null,
  "sleepHours": number or null,
  "waterLitres": number or null,
  "pillTaken": boolean or null
}
Note: "${text.trim()}"`;

  try {
    const raw = await callGemini(
      apiKey,
      {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      },
      model,
      customProxyUrl
    );
    const jsonText = raw.match(/\{[\s\S]*\}/)?.[0] ?? raw;
    const parsed = JSON.parse(jsonText) as Partial<{
      flow: FlowIntensity;
      symptoms: string[];
      moods: string[];
      triggers: string[];
      activities: string[];
      ovulationTest: OvulationTestResult;
      bbtCelsius: number | null;
      sleepHours: number | null;
      waterLitres: number | null;
      waterGlasses: number | null;
      pillTaken: boolean | null;
    }>;

    const validSymptoms = Array.isArray(parsed.symptoms)
      ? parsed.symptoms.filter((s) => (SYMPTOM_OPTIONS as readonly string[]).includes(s))
      : [];
    const validMoods = Array.isArray(parsed.moods)
      ? parsed.moods.filter((m) => (MOOD_OPTIONS as readonly string[]).includes(m))
      : [];
    const validTriggers = Array.isArray(parsed.triggers)
      ? parsed.triggers.filter((t) => (TRIGGER_OPTIONS as readonly string[]).includes(t))
      : [];
    const validActivities = Array.isArray(parsed.activities)
      ? parsed.activities.filter((a) => (ACTIVITY_OPTIONS as readonly string[]).includes(a))
      : [];

    const incomingWaterLitres =
      typeof parsed.waterLitres === 'number' && parsed.waterLitres >= 0 && parsed.waterLitres <= 15
        ? Number(parsed.waterLitres.toFixed(2))
        : typeof parsed.waterGlasses === 'number' && parsed.waterGlasses >= 0 && parsed.waterGlasses <= 30
          ? Number((parsed.waterGlasses * 0.25).toFixed(2))
          : undefined;

    return {
      ...base,
      flow: parsed.flow && parsed.flow !== 'none' ? parsed.flow : base.flow,
      symptoms: Array.from(new Set([...base.symptoms, ...validSymptoms])),
      moods: Array.from(new Set([...base.moods, ...validMoods])),
      triggers: Array.from(new Set([...(base.triggers ?? []), ...validTriggers])),
      activities: Array.from(new Set([...(base.activities ?? []), ...validActivities])),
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
      waterLitres: incomingWaterLitres ?? base.waterLitres,
      pillTaken: typeof parsed.pillTaken === 'boolean' ? parsed.pillTaken : base.pillTaken,
      notes: base.notes.trim() || text.trim(),
      updatedAt: new Date().toISOString(),
    };
  } catch {
    return parseNaturalCheckinOffline(text, base);
  }
}

/**
 * Builds a strictly de-identified, note-free context for Ask Care AI.
 */
export function buildDeidentifiedCareContext(
  snapshot: CareSnapshot,
  selectedLog?: CareSanitizedLog
): string {
  const active = selectedLog ?? snapshot.recentLogs[snapshot.recentLogs.length - 1];
  const recentSummary = snapshot.recentLogs.slice(-5).map((l) => {
    const parts = [l.date];
    if (l.flow !== 'none') parts.push(`flow:${l.flow}`);
    if (l.symptoms.length > 0) parts.push(`symptoms:[${l.symptoms.join(',')}]`);
    if (l.careActions.length > 0) parts.push(`care:[${l.careActions.join(',')}]`);
    return parts.join(' ');
  });

  return [
    `Goal: ${snapshot.goal}`,
    `Current cycle day: ${snapshot.prediction.currentCycleDay ?? 'unknown'}`,
    `Current phase: ${snapshot.prediction.currentPhase ?? 'unknown'}`,
    `Days until next period: ${snapshot.prediction.daysUntilNextPeriod ?? 'unknown'}`,
    active
      ? `Selected day (${active.date}): flow=${active.flow}, symptoms=[${active.symptoms.join(',')}], care=[${active.careActions.join(',')}]`
      : 'Selected day: no symptoms logged yet',
    `Recent non-private logs: ${recentSummary.length > 0 ? recentSummary.join(' | ') : 'none yet'}`,
  ].join('\n');
}

export function answerCareAiOffline(
  question: string,
  snapshot: CareSnapshot,
  selectedLog?: CareSanitizedLog
): string {
  const lower = question.toLowerCase();
  const phase = snapshot.prediction.currentPhase;
  const active = selectedLog ?? snapshot.recentLogs[snapshot.recentLogs.length - 1];
  const symptoms = active?.symptoms ?? [];

  if (/\b(cramp|pain|back|ache|hurt)\b/.test(lower) || symptoms.includes('Cramps')) {
    return 'Warmth helps most right away: offer a heating pad on the lower belly or lower back, warm ginger or chamomile tea, and water. Taking small chores off her plate lets her rest comfortably. If pain feels severe or sudden, check in with a clinician.';
  }
  if (/\b(food|snack|eat|tea|drink|crav)\b/.test(lower)) {
    if (phase === 'menstrual') {
      return 'Warm, iron- and magnesium-friendly foods work great: ginger or peppermint tea, dark chocolate, warm soup, bananas, or roasted nuts—plus steady water or electrolytes.';
    }
    if (phase === 'luteal') {
      return 'Slow-release carbs and magnesium help steady pre-period energy: oats, dark chocolate, yogurt with berries, avocado toast, or herbal tea.';
    }
    return 'Simple hydration (water or herbal tea) paired with a balanced snack like fruit, nuts, or warm soup is always welcome and easy on digestion.';
  }
  if (/\b(heavy|clot|bleed|soak|pad)\b/.test(lower) || active?.flow === 'heavy' || active?.flow === 'clots') {
    return 'During heavier flow days, prioritize hydration with electrolytes, iron-rich meals, and plenty of rest. Offer to handle errands or standing chores. If bleeding soaks a pad or tampon every hour for 2+ hours, encourage medical advice.';
  }
  if (/\b(nausea|sick|stomach|bloat)\b/.test(lower)) {
    return 'Keep scents light and offer small plain bites (crackers, toast, warm ginger tea) and slow sips of water rather than a large meal.';
  }
  if (/\b(hot flash|sweat|perimenopause|sleep|insomnia)\b/.test(lower)) {
    return 'Cool comfort helps most: cold water nearby, breathable cotton layers, a quiet cool room before bed, and gentle wind-down time without screens.';
  }
  if (/\b(mood|anxious|sad|irritat|hover|say|support)\b/.test(lower)) {
    return 'Low-pressure presence works best: offer one concrete option (“Tea, heating pad, or quiet hour?”) rather than open-ended questions, and handle one household task quietly.';
  }
  if (phase === 'menstrual') {
    return 'During the menstrual phase, warmth (heating pad or warm tea), hydration, and lightening daily chores help most. Let her set the pace for rest or company.';
  }
  if (phase === 'luteal') {
    return 'In the luteal phase, energy often dips closer to the next period. Cozy evenings, comforting snacks, patience, and keeping plans flexible are great support.';
  }
  if (phase === 'fertile' || phase === 'ovulation') {
    return 'Energy is often brighter during the fertile window. Keep water handy, support light movement or time together, and log any symptoms or care actions anytime.';
  }
  return 'Focus on simple, practical comfort: keep water or warm tea nearby, ask before jumping into big plans, and check in lightly on cramps, sleep, or errands you can cover.';
}

export async function askCareAi(
  apiKey: string | undefined,
  question: string,
  snapshot: CareSnapshot,
  selectedLog?: CareSanitizedLog,
  model?: string,
  customProxyUrl?: string
): Promise<{ reply: string; mode: 'gemini' | 'offline' }> {
  const guardrail = assessAiInputGuardrail(question);
  if (guardrail.status === 'crisis' && guardrail.directReply) {
    return { reply: guardrail.directReply, mode: 'offline' };
  }

  if (!isGeminiAvailable(apiKey, customProxyUrl)) {
    return {
      reply: answerCareAiOffline(question, snapshot, selectedLog),
      mode: 'offline',
    };
  }

  const context = buildDeidentifiedCareContext(snapshot, selectedLog);
  const systemPrompt = [
    'You are Kuhu Care AI, guiding a trusted Care Circle helper (partner, family, or friend) on how to support someone warmly and practically.',
    'Keep answers under 110 words, concrete, kind, zero-jargon, and plain text without Markdown symbols.',
    'Never reveal or speculate on private notes, and never diagnose medical conditions; advise seeing a clinician for severe pain, fever, or soaking bleeding.',
  ].join(' ');

  try {
    const reply = await callGemini(
      apiKey,
      {
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [
          {
            parts: [
              {
                text: `De-identified cycle & care context:\n${context}\n\nHelper question:\n${question.trim()}`,
              },
            ],
          },
        ],
      },
      model,
      customProxyUrl
    );
    const cleaned = stripMarkdownForDisplay(reply);
    return {
      reply:
        guardrail.status === 'medical_red_flag' && guardrail.urgentNotice
          ? `${guardrail.urgentNotice}\n\n${cleaned}`
          : cleaned,
      mode: 'gemini',
    };
  } catch {
    return {
      reply: answerCareAiOffline(question, snapshot, selectedLog),
      mode: 'offline',
    };
  }
}

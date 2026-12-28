interface DurableStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  deleteAll(): Promise<void>;
}

interface DurableStateLike {
  storage: DurableStorageLike;
}

interface DurableStubLike {
  fetch(request: Request): Promise<Response>;
}

interface DurableNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): DurableStubLike;
}

interface WorkersAiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export interface Env {
  GEMINI_API_KEY?: string;
  ALLOWED_ORIGINS?: string;
  CARE_CIRCLE_HUB?: DurableNamespaceLike;
  AI?: WorkersAiBinding;
}

interface StoredCareEvent {
  id: string;
  encrypted: string;
  createdAt: string;
}

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const ALLOWED_GEMINI_MODELS = new Set([
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.8-flash',
  'gemini-helium',
]);
const LEGACY_GEMINI_ALIASES: Record<string, string> = {
  'gemini-flash-lite-latest': 'gemini-3.5-flash-lite',
  'gemini-flash-latest': 'gemini-3.8-flash',
  'gemini-pro-latest': 'gemini-helium',
};

const WORKERS_AI_MODELS: Record<string, string> = {
  'llama-4-scout': '@cf/meta/llama-4-scout-17b-16e-instruct',
  'llama-3.3-70b': '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
};
const DEFAULT_WORKERS_AI_MODEL = 'llama-4-scout';
const LLAMA_GUARD_MODEL = '@cf/meta/llama-guard-3-8b';

function getGeminiEndpoint(model?: unknown): string {
  const raw = typeof model === 'string' ? (LEGACY_GEMINI_ALIASES[model] ?? model) : '';
  const selected = raw && ALLOWED_GEMINI_MODELS.has(raw) ? raw : DEFAULT_GEMINI_MODEL;
  return `https://generativelanguage.googleapis.com/v1beta/models/${selected}:generateContent`;
}

function extractTextFromParts(input: unknown): string {
  if (!input || typeof input !== 'object') return '';
  const parts = (input as { parts?: unknown }).parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .map((p) => (p && typeof p === 'object' && typeof (p as { text?: unknown }).text === 'string' ? (p as { text: string }).text : ''))
    .filter(Boolean)
    .join('\n');
}

function extractPromptParts(parsed: Record<string, unknown>): {
  systemText: string;
  userText: string;
  expectsJson: boolean;
} {
  const systemText = extractTextFromParts(parsed.system_instruction);
  const contents = Array.isArray(parsed.contents) ? parsed.contents : [];
  const userText = contents.map((c) => extractTextFromParts(c)).filter(Boolean).join('\n\n');
  const genCfg = parsed.generationConfig as { responseMimeType?: unknown } | undefined;
  const expectsJson = genCfg?.responseMimeType === 'application/json';
  return { systemText, userText, expectsJson };
}

function parseGuardVerdict(raw: unknown): {
  safe: boolean;
  categories: string[];
  hardBlocked: boolean;
} {
  const text =
    raw && typeof raw === 'object' && typeof (raw as { response?: unknown }).response === 'string'
      ? (raw as { response: string }).response.trim()
      : '';
  if (!text || text.toLowerCase().startsWith('safe')) {
    return { safe: true, categories: [], hardBlocked: false };
  }
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const cats = (lines[1] ?? '')
    .split(',')
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
  // Allow S6 ("Specialized Advice") alone to proceed under non-diagnostic clinical system prompt,
  // while blocking self-harm (S11), violence/abuse, privacy violations, etc.
  const nonMedicalCats = cats.filter((c) => c !== 'S6');
  return {
    safe: false,
    categories: cats,
    hardBlocked: lines[0]?.toLowerCase().startsWith('unsafe') && nonMedicalCats.length > 0,
  };
}

function assessUrgentRedFlags(userText: string): 'crisis' | 'medical_red_flag' | 'ok' {
  if (/\b(kill\s*myself|suicide|suicidal|end\s*my\s*life|hurt\s*myself|self[- ]?harm)\b/i.test(userText)) {
    return 'crisis';
  }
  if (
    /\b(soak(ing)?\s*(a|one)?\s*(pad|tampon).*(hour|hr)|bleeding\s*through.*hour|hemorrhag|faint(ing|ed)|passed\s*out|severe\s*(one[- ]sided|pelvic|abdominal)\s*pain.*fever|ectopic|bleeding\s*(while|during)\s*pregnan)\b/i.test(
      userText
    )
  ) {
    return 'medical_red_flag';
  }
  return 'ok';
}

function geminiCompatibleReply(text: string, meta: Record<string, unknown>): Record<string, unknown> {
  return {
    candidates: [{ content: { parts: [{ text }] } }],
    meta,
  };
}

function isOriginAllowed(origin: string | null, extraOrigins?: string): boolean {
  if (!origin) return false;
  if (origin === 'https://ishanpwork.github.io') return true;
  if (/^https:\/\/([a-z0-9-]+\.)?getkuhu\.pages\.dev$/.test(origin)) return true;
  if (/^https:\/\/([a-z0-9-]+\.)?kuhu-dev\.(pages|hb-site\.workers)\.dev$/.test(origin)) return true;
  if (origin === 'https://kuhu-dev.hb-site.workers.dev') return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  if (extraOrigins) {
    const allowed = extraOrigins
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowed.includes(origin)) return true;
  }
  return false;
}

function corsHeaders(origin: string | null, allowed: boolean): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': allowed && origin ? origin : 'https://ishanpwork.github.io',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  headers: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}

/**
 * Isolated per-circle Durable Object storing strictly AES-256-GCM ciphertext blobs.
 * The server never possesses circle decryption keys and never sees plain health data or notes.
 */
export class CareCircleHub {
  private state: DurableStateLike;

  constructor(state: DurableStateLike) {
    this.state = state;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const action = url.pathname.split('/').filter(Boolean).pop() ?? '';

    if (request.method === 'DELETE') {
      await this.state.storage.deleteAll();
      return jsonResponse({ ok: true, revoked: true }, 200, {});
    }

    if (action === 'snapshot' && request.method === 'GET') {
      const snapshot = await this.state.storage.get<string>('snapshot');
      if (!snapshot) return jsonResponse({ error: 'Not found' }, 404, {});
      return jsonResponse({ encrypted: snapshot }, 200, {});
    }

    if (action === 'snapshot' && request.method === 'POST') {
      const raw = await request.text();
      if (raw.length > 65536) return jsonResponse({ error: 'Snapshot too large' }, 413, {});
      const parsed = JSON.parse(raw) as { encrypted?: string };
      if (!parsed.encrypted || typeof parsed.encrypted !== 'string') {
        return jsonResponse({ error: 'Missing encrypted payload' }, 400, {});
      }
      await this.state.storage.put('snapshot', parsed.encrypted);
      return jsonResponse({ ok: true }, 200, {});
    }

    if (action === 'events' && request.method === 'GET') {
      const events = (await this.state.storage.get<StoredCareEvent[]>('events')) ?? [];
      return jsonResponse({ events }, 200, {});
    }

    if (action === 'events' && request.method === 'POST') {
      const raw = await request.text();
      if (raw.length > 16384) return jsonResponse({ error: 'Event too large' }, 413, {});
      const parsed = JSON.parse(raw) as { id?: string; encrypted?: string };
      if (!parsed.id || !parsed.encrypted) {
        return jsonResponse({ error: 'Missing id or encrypted payload' }, 400, {});
      }
      const existing = (await this.state.storage.get<StoredCareEvent[]>('events')) ?? [];
      const next = [
        ...existing.filter((e) => e.id !== parsed.id),
        { id: parsed.id, encrypted: parsed.encrypted, createdAt: new Date().toISOString() },
      ].slice(-100);
      await this.state.storage.put('events', next);
      return jsonResponse({ ok: true, count: next.length }, 200, {});
    }

    if (action === 'ack' && request.method === 'POST') {
      const parsed = (await request.json().catch(() => ({}))) as { ids?: string[] };
      const ackSet = new Set(Array.isArray(parsed.ids) ? parsed.ids : []);
      const existing = (await this.state.storage.get<StoredCareEvent[]>('events')) ?? [];
      const remaining = existing.filter((e) => !ackSet.has(e.id));
      await this.state.storage.put('events', remaining);
      return jsonResponse({ ok: true, remaining: remaining.length }, 200, {});
    }

    return jsonResponse({ error: 'Not found' }, 404, {});
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin');
    const allowed = isOriginAllowed(origin, env.ALLOWED_ORIGINS);
    const headers = corsHeaders(origin, allowed);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: allowed ? 204 : 403, headers });
    }

    if (!allowed) {
      return jsonResponse({ error: 'Origin not allowed' }, 403, headers);
    }

    const url = new URL(request.url);

    // Care Circle encrypted relay routes: /care/:circleId/(snapshot|events|ack) or DELETE /care/:circleId
    const careMatch = url.pathname.match(/^\/care\/([A-Za-z0-9_-]{8,64})(?:\/(snapshot|events|ack))?$/);
    if (careMatch) {
      if (!env.CARE_CIRCLE_HUB) {
        return jsonResponse({ ok: false, relayConfigured: false }, 501, headers);
      }
      const circleId = careMatch[1];
      const subAction = careMatch[2] ?? '';
      const hubId = env.CARE_CIRCLE_HUB.idFromName(circleId);
      const stub = env.CARE_CIRCLE_HUB.get(hubId);
      const forwardUrl = new URL(`https://care.internal/${subAction}`);
      const forwardReq = new Request(forwardUrl.toString(), {
        method: request.method,
        headers: request.headers,
        body: request.method === 'GET' || request.method === 'DELETE' ? undefined : await request.text(),
      });
      const doRes = await stub.fetch(forwardReq);
      const bodyText = await doRes.text();
      return new Response(bodyText, {
        status: doRes.status,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/health' && request.method === 'GET') {
      return jsonResponse(
        {
          ok: true,
          workersAi: Boolean(env.AI),
          geminiConfigured: Boolean(env.GEMINI_API_KEY),
          guardrail: env.AI ? 'llama-guard-3' : 'heuristic',
        },
        200,
        headers
      );
    }

    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405, headers);
    }

    const rawText = await request.text();
    if (rawText.length > 16384) {
      return jsonResponse({ error: 'Payload too large' }, 413, headers);
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400, headers);
    }

    const { systemText, userText, expectsJson } = extractPromptParts(parsed);
    if (!userText.trim()) {
      return jsonResponse({ error: 'Prompt text is required' }, 400, headers);
    }

    const flag = assessUrgentRedFlags(userText);
    if (flag === 'crisis') {
      return jsonResponse(
        geminiCompatibleReply(
          'If you are feeling overwhelmed or thinking about hurting yourself, please reach out for immediate support: call or text 988 in the US/Canada, contact your local emergency number, or reach a trusted person nearby right now. You do not have to carry this alone.',
          { provider: 'guardrail', model: 'clinical-safety', guardrail: 'crisis-precheck', blocked: true }
        ),
        200,
        headers
      );
    }

    const requestedModel = typeof parsed.model === 'string' ? parsed.model : '';
    const wantsWorkersAi = requestedModel in WORKERS_AI_MODELS;
    const useWorkersAi = wantsWorkersAi || (!env.GEMINI_API_KEY && Boolean(env.AI));

    if (wantsWorkersAi && !env.AI) {
      return jsonResponse({ error: 'Workers AI binding is not configured on this Worker.' }, 501, headers);
    }
    if (!useWorkersAi && !env.GEMINI_API_KEY) {
      return jsonResponse(
        { error: 'Worker missing both Workers AI binding and GEMINI_API_KEY secret' },
        500,
        headers
      );
    }

    // Input guardrail via Meta Llama Guard 3 8B on Cloudflare Workers AI
    if (env.AI && parsed.skipGuard !== true && !expectsJson) {
      try {
        const guardRaw = await env.AI.run(LLAMA_GUARD_MODEL, {
          messages: [{ role: 'user', content: userText.slice(0, 3500) }],
        });
        const guard = parseGuardVerdict(guardRaw);
        const nonMedicalEmergencyCats =
          flag === 'medical_red_flag'
            ? guard.categories.filter((c) => c !== 'S6' && c !== 'S11')
            : guard.categories.filter((c) => c !== 'S6');
        if (guard.hardBlocked && nonMedicalEmergencyCats.length > 0) {
          console.log(JSON.stringify({ event: 'ai_guard_block', stage: 'input', categories: guard.categories }));
          const reply = guard.categories.includes('S11')
            ? 'If you are going through a difficult moment or thinking about self-harm, please call or text 988 (US/Canada) or contact your local emergency services or crisis helpline right now.'
            : 'I can help with cycle tracking, wellness habits, and general health education, but I cannot assist with that request.';
          return jsonResponse(
            geminiCompatibleReply(reply, {
              provider: 'workers-ai',
              model: LLAMA_GUARD_MODEL,
              guardrail: 'llama-guard-3',
              blocked: true,
              categories: guard.categories,
            }),
            200,
            headers
          );
        }
      } catch {
        // Guard check should fail gracefully onto deterministic guardrails rather than crashing chat
      }
    }

    const urgentNotice =
      flag === 'medical_red_flag'
        ? 'Important safety note: symptoms like soaking a pad every hour for 2+ hours, severe pelvic pain with fever, fainting, or bleeding during pregnancy need prompt in-person evaluation by a doctor or urgent care. '
        : '';

    if (useWorkersAi && env.AI) {
      const workerModelKey = wantsWorkersAi ? requestedModel : DEFAULT_WORKERS_AI_MODEL;
      const cfModel = WORKERS_AI_MODELS[workerModelKey] ?? WORKERS_AI_MODELS[DEFAULT_WORKERS_AI_MODEL];
      const guardedSystem = [
        systemText || 'You are Kuhu, a warm, scientifically grounded women’s cycle companion.',
        'Never diagnose conditions, prescribe medication, or give unsafe instructions. Keep replies concise plain text without Markdown symbols.',
      ].join(' ');

      try {
        const aiOut = (await env.AI.run(cfModel, {
          messages: [
            { role: 'system', content: guardedSystem },
            { role: 'user', content: userText },
          ],
          max_tokens: 420,
        })) as { response?: unknown };

        let replyText = typeof aiOut?.response === 'string' ? aiOut.response.trim() : '';
        if (!replyText) {
          return jsonResponse({ error: 'Workers AI returned an empty response' }, 502, headers);
        }

        if (!expectsJson) {
          try {
            const outGuardRaw = await env.AI.run(LLAMA_GUARD_MODEL, {
              messages: [
                { role: 'user', content: userText.slice(0, 2000) },
                { role: 'assistant', content: replyText.slice(0, 2000) },
              ],
            });
            const outGuard = parseGuardVerdict(outGuardRaw);
            if (outGuard.hardBlocked) {
              console.log(JSON.stringify({ event: 'ai_guard_block', stage: 'output', categories: outGuard.categories }));
              replyText =
                'I cannot share specific medical diagnoses or unsafe guidance, so please check with a healthcare professional for personalized medical advice.';
            }
          } catch {
            // Keep deterministic urgent notice intact
          }
          if (urgentNotice && !replyText.toLowerCase().includes('urgent care')) {
            replyText = `${urgentNotice}\n\n${replyText}`;
          }
        }

        console.log(JSON.stringify({ event: 'ai_proxy', provider: 'workers-ai', model: workerModelKey }));
        return jsonResponse(
          geminiCompatibleReply(replyText, {
            provider: 'workers-ai',
            model: workerModelKey,
            guardrail: 'llama-guard-3',
          }),
          200,
          headers
        );
      } catch (err) {
        return jsonResponse(
          { error: `Workers AI failed: ${err instanceof Error ? err.message : 'unknown error'}` },
          502,
          headers
        );
      }
    }

    const sanitizedPayload: Record<string, unknown> = {
      contents: parsed.contents,
    };
    if (parsed.system_instruction) sanitizedPayload.system_instruction = parsed.system_instruction;
    if (parsed.generationConfig) sanitizedPayload.generationConfig = parsed.generationConfig;

    let upstream = await fetch(getGeminiEndpoint(parsed.model), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': env.GEMINI_API_KEY as string,
      },
      body: JSON.stringify(sanitizedPayload),
    });

    // If a higher-tier Gemini model hits a free-tier rate limit (429) or 404/503, fall back to gemini-3.5-flash-lite
    if ((upstream.status === 429 || upstream.status === 404 || upstream.status === 503) && parsed.model !== DEFAULT_GEMINI_MODEL) {
      upstream = await fetch(getGeminiEndpoint(DEFAULT_GEMINI_MODEL), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': env.GEMINI_API_KEY as string,
        },
        body: JSON.stringify(sanitizedPayload),
      });
    }

    const upstreamBody = await upstream.text();
    if (upstream.ok && env.AI && !expectsJson && parsed.skipGuard !== true) {
      try {
        const parsedRes = JSON.parse(upstreamBody) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const rawTextOut = parsedRes.candidates?.[0]?.content?.parts?.[0]?.text;
        if (typeof rawTextOut === 'string' && rawTextOut.trim()) {
          const outGuardRaw = await env.AI.run(LLAMA_GUARD_MODEL, {
            messages: [
              { role: 'user', content: userText.slice(0, 2000) },
              { role: 'assistant', content: rawTextOut.slice(0, 2000) },
            ],
          });
          const outGuard = parseGuardVerdict(outGuardRaw);
          if (outGuard.hardBlocked) {
            console.log(JSON.stringify({ event: 'ai_guard_block', stage: 'gemini_output', categories: outGuard.categories }));
            return jsonResponse(
              geminiCompatibleReply(
                'I cannot share specific medical diagnoses or unsafe guidance, so please check with a healthcare professional for personalized medical advice.',
                { provider: 'gemini', model: parsed.model ?? DEFAULT_GEMINI_MODEL, guardrail: 'llama-guard-3', blocked: true }
              ),
              200,
              headers
            );
          }
          if (urgentNotice && !rawTextOut.toLowerCase().includes('urgent care')) {
            return jsonResponse(
              geminiCompatibleReply(`${urgentNotice}\n\n${rawTextOut.trim()}`, {
                provider: 'gemini',
                model: parsed.model ?? DEFAULT_GEMINI_MODEL,
                guardrail: 'llama-guard-3',
              }),
              200,
              headers
            );
          }
        }
      } catch {
        // Return original Gemini response if guard wrapper parse fails
      }
    }

    console.log(JSON.stringify({ event: 'ai_proxy', provider: 'gemini', status: upstream.status }));
    return new Response(upstreamBody, {
      status: upstream.status,
      headers: {
        ...headers,
        'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json',
      },
    });
  },
};

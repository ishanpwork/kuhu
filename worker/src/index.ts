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

export interface Env {
  GEMINI_API_KEY: string;
  ALLOWED_ORIGINS?: string;
  CARE_CIRCLE_HUB?: DurableNamespaceLike;
}

interface StoredCareEvent {
  id: string;
  encrypted: string;
  createdAt: string;
}

const DEFAULT_GEMINI_MODEL = 'gemini-flash-lite-latest';
const ALLOWED_GEMINI_MODELS = new Set([
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
  'gemini-pro-latest',
]);

function getGeminiEndpoint(model?: unknown): string {
  const selected =
    typeof model === 'string' && ALLOWED_GEMINI_MODELS.has(model)
      ? model
      : DEFAULT_GEMINI_MODEL;
  return `https://generativelanguage.googleapis.com/v1beta/models/${selected}:generateContent`;
}

function isOriginAllowed(origin: string | null, extraOrigins?: string): boolean {
  if (!origin) return false;
  if (origin === 'https://ishanpwork.github.io') return true;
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

    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405, headers);
    }

    if (!env.GEMINI_API_KEY) {
      return jsonResponse({ error: 'Worker missing GEMINI_API_KEY secret' }, 500, headers);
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

    const sanitizedPayload: Record<string, unknown> = {
      contents: parsed.contents,
    };
    if (parsed.system_instruction) sanitizedPayload.system_instruction = parsed.system_instruction;
    if (parsed.generationConfig) sanitizedPayload.generationConfig = parsed.generationConfig;

    const upstream = await fetch(getGeminiEndpoint(parsed.model), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': env.GEMINI_API_KEY,
      },
      body: JSON.stringify(sanitizedPayload),
    });

    const upstreamBody = await upstream.text();
    return new Response(upstreamBody, {
      status: upstream.status,
      headers: {
        ...headers,
        'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json',
      },
    });
  },
};

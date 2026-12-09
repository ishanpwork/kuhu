export interface Env {
  GEMINI_API_KEY: string;
  ALLOWED_ORIGINS?: string;
}

const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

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
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin');
    const allowed = isOriginAllowed(origin, env.ALLOWED_ORIGINS);
    const headers = corsHeaders(origin, allowed);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: allowed ? 204 : 403, headers });
    }

    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    if (!allowed) {
      return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
        status: 403,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    if (!env.GEMINI_API_KEY) {
      return new Response(JSON.stringify({ error: 'Worker missing GEMINI_API_KEY secret' }), {
        status: 500,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    const rawText = await request.text();
    if (rawText.length > 16384) {
      return new Response(JSON.stringify({ error: 'Payload too large' }), {
        status: 413,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
        status: 400,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    const sanitizedPayload: Record<string, unknown> = {
      contents: parsed.contents,
    };
    if (parsed.system_instruction) sanitizedPayload.system_instruction = parsed.system_instruction;
    if (parsed.generationConfig) sanitizedPayload.generationConfig = parsed.generationConfig;

    const upstream = await fetch(GEMINI_ENDPOINT, {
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

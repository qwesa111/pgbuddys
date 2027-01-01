const configuredOrigins = (Deno.env.get('PROPERTY_APP_ORIGINS') ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
const allowedOrigins = [...new Set([
  ...configuredOrigins,
  'https://pgbuddy.vkishnu141.workers.dev',
  'https://pgbuddys.vercel.app',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost',
  'https://localhost',
  'capacitor://localhost',
])];

export function isAllowedOrigin(origin: string | null): boolean {
  return origin === null || allowedOrigins.includes(origin);
}

export function corsHeaders(origin: string | null): Headers {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  });
  if (origin && allowedOrigins.includes(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
  }
  return headers;
}

export function preflight(request: Request): Response | null {
  if (request.method !== 'OPTIONS') return null;
  const origin = request.headers.get('origin');
  if (origin && !allowedOrigins.includes(origin)) {
    return new Response(null, { status: 403, headers: corsHeaders(null) });
  }
  return new Response(null, { status: 204, headers: corsHeaders(origin) });
}

export function jsonResponse(
  request: Request,
  body: unknown,
  status = 200,
): Response {
  const origin = request.headers.get('origin');
  if (origin && !allowedOrigins.includes(origin)) {
    return new Response(JSON.stringify({ error: { code: 'origin_not_allowed', message: 'Application origin is not allowed.' } }), {
      status: 403,
      headers: { ...Object.fromEntries(corsHeaders(null)), 'Content-Type': 'application/json' },
    });
  }
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...Object.fromEntries(corsHeaders(origin)), 'Content-Type': 'application/json' },
  });
}

export function errorResponse(
  request: Request,
  status: number,
  code: string,
  message: string,
): Response {
  return jsonResponse(request, { error: { code, message } }, status);
}

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body)
      ? body as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

const RATE = new Map();
const WINDOW = 10 * 60 * 1000;
const MAX = 30;
function response(body, status, origin) {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' });
  if (origin === 'https://varis.kr' || origin === 'https://www.varis.kr') headers.set('Access-Control-Allow-Origin', origin);
  return new Response(JSON.stringify(body), { status, headers });
}
function allowed(ip) { const now = Date.now(); const values = (RATE.get(ip) || []).filter((t) => now - t < WINDOW); values.push(now); RATE.set(ip, values); return values.length <= MAX; }
export async function onRequest(context) {
  const { request, env } = context;
  const origin = request.headers.get('Origin') || '';
  if (request.method === 'OPTIONS') return response({}, 204, origin);
  if (request.method !== 'POST') return response({ ok: false, code: 'method_not_allowed' }, 405, origin);
  if (!allowed(request.headers.get('CF-Connecting-IP') || 'unknown')) return response({ ok: false, code: 'rate_limited' }, 429, origin);
  let body;
  try { body = await request.json(); } catch (_) { return response({ ok: false, code: 'invalid_json' }, 400, origin); }
  const base = (env.CRM_API_URL || 'https://sign.varis.kr').replace(/\/$/, '');
  try {
    const upstream = await fetch(base + '/api/chat/answer', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    const data = await upstream.json().catch(() => ({ ok: false, code: 'invalid_upstream' }));
    return response(data, upstream.status, origin);
  } catch (_) { return response({ ok: false, code: 'chat_unavailable' }, 503, origin); }
}

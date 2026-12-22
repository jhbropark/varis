const RATE = new Map();
const WINDOW = 10 * 60 * 1000;
function allowed(ip, method) {
  const key = method + ':' + ip;
  const max = method === 'GET' ? 300 : 30;
  const now = Date.now();
  const values = (RATE.get(key) || []).filter((t) => now - t < WINDOW);
  values.push(now); RATE.set(key, values);
  return values.length <= max;
}
function response(body, status, origin) {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' });
  if (origin === 'https://varis.kr' || origin === 'https://www.varis.kr') headers.set('Access-Control-Allow-Origin', origin);
  return new Response(JSON.stringify(body), { status, headers });
}
export async function onRequest(context) {
  const { request, env } = context;
  const origin = request.headers.get('Origin') || '';
  if (request.method === 'OPTIONS') return response({}, 204, origin);
  if (request.method !== 'GET' && request.method !== 'POST') return response({ ok: false, code: 'method_not_allowed' }, 405, origin);
  if (!allowed(request.headers.get('CF-Connecting-IP') || 'unknown', request.method)) return response({ ok: false, code: 'rate_limited' }, 429, origin);
  const base = (env.CRM_API_URL || 'https://sign.varis.kr').replace(/\/$/, '');
  try {
    const init = { method: request.method, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, signal: AbortSignal.timeout(15000) };
    if (request.method === 'GET') init.body = undefined; else init.body = await request.text();
    const url = request.method === 'GET' ? base + '/api/chat/session' + new URL(request.url).search : base + '/api/chat/session';
    const upstream = await fetch(url, init);
    const data = await upstream.json().catch(() => ({ ok: false, code: 'invalid_upstream' }));
    return response(data, upstream.status, origin);
  } catch (_) { return response({ ok: false, code: 'chat_unavailable' }, 503, origin); }
}

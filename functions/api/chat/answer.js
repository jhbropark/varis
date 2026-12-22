import { checkRateLimit } from '../../_shared/rate-limit.js';

function response(body, status, origin) {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' });
  if (origin === 'https://varis.kr' || origin === 'https://www.varis.kr') headers.set('Access-Control-Allow-Origin', origin);
  return new Response(JSON.stringify(body), { status, headers });
}
export async function onRequest(context) {
  const { request, env } = context;
  const origin = request.headers.get('Origin') || '';
  if (request.method === 'OPTIONS') return response({}, 204, origin);
  if (request.method !== 'POST') return response({ ok: false, code: 'method_not_allowed' }, 405, origin);
  const limit = await checkRateLimit(env, 'chat-answer', request.headers.get('CF-Connecting-IP') || 'unknown', 30);
  if (limit.unavailable) return response({ ok: false, code: 'rate_limit_unavailable' }, 503, origin);
  if (!limit.allowed) return response({ ok: false, code: 'rate_limited', retry_after: limit.retryAfter }, 429, origin);
  let body;
  try { body = await request.json(); } catch (_) { return response({ ok: false, code: 'invalid_json' }, 400, origin); }
  const base = (env.CRM_API_URL || 'https://sign.varis.kr').replace(/\/$/, '');
  try {
    const upstream = await fetch(base + '/api/chat/answer', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    const data = await upstream.json().catch(() => ({ ok: false, code: 'invalid_upstream' }));
    return response(data, upstream.status, origin);
  } catch (_) { return response({ ok: false, code: 'chat_unavailable' }, 503, origin); }
}

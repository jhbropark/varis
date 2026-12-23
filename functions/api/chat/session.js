import { limitRequests, limitSubmissions } from '../../_shared/rate-limit.js';

const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  // 조회는 채팅창마다 몇 초 간격으로 들어온다. 공유 저장소에 쓰지 않고, 같은 공유기를 쓰는 여러 명도 막히지 않게 넉넉히 둔다.
  if (request.method === 'GET' && !SESSION_ID_RE.test(new URL(request.url).searchParams.get('session_id') || '')) return response({ ok: false, code: 'invalid_payload' }, 400, origin);
  const limit = request.method === 'GET' ? limitRequests('chat-session-get', ip, 3000) : await limitSubmissions(env, 'chat-session', ip, 40);
  if (!limit.allowed) return response({ ok: false, code: 'rate_limited', retry_after: limit.retryAfter }, 429, origin);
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

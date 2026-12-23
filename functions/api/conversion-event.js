import { limitSubmissions } from '../_shared/rate-limit.js';
import { validateConversionEvent } from '../_shared/conversion-evidence.js';

function json(body, status = 200, origin = '') {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  });
  if (origin === 'https://varis.kr' || origin === 'https://www.varis.kr') headers.set('Access-Control-Allow-Origin', origin);
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}

function safe(value, max = 200) {
  const text = value == null ? '' : String(value).trim();
  return text.length > max ? text.slice(0, max) : text;
}

export async function onRequest(context) {
  const { request, env } = context;
  const origin = request.headers.get('Origin') || '';
  if (request.method === 'OPTIONS') return json({}, 204, origin);
  if (request.method !== 'POST') return json({ ok: false, code: 'method_not_allowed' }, 405, origin);

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const limit = await limitSubmissions(env, 'conversion-event', ip, 120);
  if (!limit.allowed) return json({ ok: false, code: 'rate_limited', retry_after: limit.retryAfter }, 429, origin);

  let body;
  try { body = await request.json(); } catch (_) { return json({ ok: false, code: 'invalid_json' }, 400, origin); }
  const validation = validateConversionEvent(body);
  if (!validation.ok) return json({ ok: false, code: 'invalid_conversion_event', errors: validation.errors }, 422, origin);

  // Fail closed: without an explicitly configured authoritative sink, never claim that
  // the event entered the conversion ledger. GA4 remains a separate reference signal.
  const crmUrl = safe(env.CRM_INTAKE_URL || env.CRM_API_URL, 500);
  const sinkUrl = safe(env.CONVERSION_EVENT_SINK_URL || (crmUrl ? new URL('/api/crm/conversion-event', crmUrl).href : ''), 500);
  const sinkKey = env.CONVERSION_EVENT_SINK_KEY || env.CRM_INTAKE_KEY || env.CRM_HOMEPAGE_KEY || env.CRM_WORKER_KEY;
  if (!sinkUrl || !sinkKey) {
    return json({ ok: false, accepted: false, authoritative: false, code: 'event_sink_not_configured', event_id: validation.event.event_id }, 503, origin);
  }

  let upstream;
  try {
    upstream = await fetch(sinkUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: 'Bearer ' + sinkKey },
      body: JSON.stringify(validation.event),
      signal: AbortSignal.timeout(10000),
    });
  } catch (_) {
    return json({ ok: false, accepted: false, authoritative: false, code: 'event_sink_unreachable', event_id: validation.event.event_id }, 503, origin);
  }

  const result = await upstream.json().catch(() => ({}));
  if (!upstream.ok || result.accepted !== true || result.authoritative !== true) {
    return json({ ok: false, accepted: false, authoritative: false, code: 'event_sink_rejected', event_id: validation.event.event_id }, 502, origin);
  }
  return json({ ok: true, accepted: true, authoritative: true, event_id: validation.event.event_id, stage: validation.event.stage }, 200, origin);
}

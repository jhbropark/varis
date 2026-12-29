// Next-cohort email interest, separate from the consultation CRM and conversion ledger.
// Uses the existing Pages KV binding under a dedicated prefix; never sends email.
import { limitRequests, limitSubmissions } from '../_shared/rate-limit.js';

const COURSES = new Set(['varis-pro', 'varis-elite', 'varis-premium', 'undecided']);
const REAL_TTL = 180 * 24 * 60 * 60;
const QA_TTL = 24 * 60 * 60;
const HOSTS = new Set(['varis.kr', 'www.varis.kr']);

function respond(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  });
}
function clean(value, max) { return String(value ?? '').trim().slice(0, max); }
function isAllowedHost(host) { return HOSTS.has(host) || host === 'varis-main.pages.dev' || /^[a-z0-9-]+\.varis-main\.pages\.dev$/.test(host); }
function pathOnly(value) { try { return new URL(String(value || '/'), 'https://varis.kr').pathname || '/'; } catch { return '/'; } }
async function digest(value) {
  const bytes = new TextEncoder().encode(value);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') return respond({ ok: false, reason: 'method_not_allowed' }, 405);
  const url = new URL(request.url);
  if (!isAllowedHost(url.hostname) || request.headers.get('Origin') !== url.origin) {
    return respond({ ok: false, reason: 'origin_not_allowed' }, 403);
  }
  if (!env.ONEDAY_KV) return respond({ ok: false, reason: 'storage_unavailable' }, 503);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!limitRequests('cohort-interest', ip, 30).allowed) return respond({ ok: false, reason: 'rate_limited' }, 429);
  let body;
  try { body = await request.json(); } catch { return respond({ ok: false, reason: 'invalid_json' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return respond({ ok: false, reason: 'invalid_request' }, 400);
  // A filled honeypot gets no stored record and can never become a conversion.
  if (body.website) return respond({ ok: true, status: 'ignored', qa: true }, 202);
  const email = clean(body.email, 254).toLowerCase();
  const course = clean(body.course, 40);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !COURSES.has(course) || body.consent !== true) {
    return respond({ ok: false, reason: 'invalid_request' }, 400);
  }
  const qa = body.qa === true || /(^|\.)(example\.(com|net|org)|test|invalid|localhost)$/i.test(email.split('@')[1]);
  const limited = await limitSubmissions(env, 'cohort-interest', ip, 12);
  if (!limited.allowed) return respond({ ok: false, reason: 'rate_limited' }, 429);
  const key = `cohort-interest:${qa ? 'qa' : 'real'}:${await digest(email + '|' + course)}`;
  try {
    const prior = await env.ONEDAY_KV.get(key, { type: 'json' });
    if (prior && prior.id) return respond({ ok: true, status: 'saved', record_id: prior.id, duplicate: true, qa });
    const id = `interest_${crypto.randomUUID()}`;
    const record = {
      id, email, course, purpose: 'next_cohort_date_notice',
      consent: { agreed: true, scope: 'next_cohort_date_notice_only', version: '2026-12-interest-v1', at: new Date().toISOString(), policy_url: 'https://varis.kr/privacy' },
      source: 'varis.kr', landing: pathOnly(body.landing), qa,
    };
    await env.ONEDAY_KV.put(key, JSON.stringify(record), { expirationTtl: qa ? QA_TTL : REAL_TTL });
    return respond({ ok: true, status: 'saved', record_id: id, duplicate: false, qa });
  } catch {
    return respond({ ok: false, reason: 'storage_unavailable' }, 503);
  }
}

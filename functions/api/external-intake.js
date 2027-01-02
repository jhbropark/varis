import {resolveKitRef,markKitConsult} from '../_shared/kit-ledger.js';
// Cross-site project inquiry gateway. Keeps CRM credentials server-side and returns
// a lead_id only after the central CRM confirms acceptance.
const attempts = new Map();
const ALLOWED_ORIGINS = new Set([
  'https://parkjunhyuk.xyz',
  'https://www.parkjunhyuk.xyz',
  'https://namecode.kr',
  'https://www.namecode.kr',
  'https://bbbb.beauty',
  'https://www.bbbb.beauty',
]);

function response(body, status, origin = '') {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  });
  if (ALLOWED_ORIGINS.has(origin)) headers.set('Access-Control-Allow-Origin', origin);
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}

function safe(value, max) {
  if (value == null) return '';
  const text = String(value).trim();
  return text.length > max ? text.slice(0, max) : text;
}

function pathOnly(value) {
  try { return new URL(String(value || ''), 'https://varis.kr').pathname || '/'; } catch { return '/'; }
}

function validEmail(value) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254; }

async function sendCrm(payload, env) {
  const base = (env.CRM_API_URL || 'https://sign.varis.kr').replace(/\/$/, '');
  const key = env.CRM_INTAKE_KEY || env.CRM_HOMEPAGE_KEY;
  if (!key) return { ok: false, configured: false, data: {} };
  try {
    const upstream = await fetch(base + '/api/crm/intake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    let data = {};
    try { data = await upstream.json(); } catch {}
    return { ok: upstream.ok && data.ok === true && data.crm_synced === true, configured: true, data };
  } catch { return { ok: false, configured: true, data: {} }; }
}

export async function onRequest(context) {
  const { request, env } = context;
  const origin = request.headers.get('Origin') || '';
  if (request.method === 'OPTIONS') return response({}, 204, origin);
  if (request.method !== 'POST') return response({ ok: false, reason: 'method_not_allowed' }, 405, origin);
  if (!ALLOWED_ORIGINS.has(origin)) return response({ ok: false, reason: 'origin_not_allowed' }, 403, origin);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const now = Date.now();
  const prior = attempts.get(ip);
  if (!prior || now - prior.start >= 600000) attempts.set(ip, { start: now, count: 1 });
  else { prior.count += 1; if (prior.count > 10) return response({ ok: false, reason: 'rate_limited' }, 429, origin); }

  let body;
  try { body = await request.json(); } catch { return response({ ok: false, reason: 'invalid_json' }, 400, origin); }
  if (!body || typeof body !== 'object' || body.website || body.honeypot) return response({ ok: true, status: 'accepted', honeypot: true }, 202, origin);

  const siteId = safe(body.site_id, 80);
  const siteConfig = {
    'parkjunhyuk.xyz': { policy: 'https://parkjunhyuk.xyz/privacy', label: 'PARK project inquiry' },
    'namecode.kr': { policy: 'https://namecode.kr/privacy', label: 'NAMECODE project inquiry' },
    'bbbb.beauty': { policy: 'https://bbbb.beauty/ko/privacy', label: 'bbbb.beauty project inquiry' },
  }[siteId];
  const email = safe(body.email, 254).toLowerCase();
  const name = safe(body.name, 100);
  const message = safe(body.message, 500);
  if (!siteConfig || !name || !validEmail(email) || !message || body.consent !== true) {
    return response({ ok: false, reason: 'invalid_request' }, 400, origin);
  }

  const eventId = safe(body.event_id, 128) || crypto.randomUUID();
  const flowId = safe(body.flow_id, 128) || crypto.randomUUID();
  const requestId = safe(body.request_id, 128) || `${siteId}-${flowId}`;
  const landingPage = pathOnly(body.landing_url);
  const attribution = {
    utm_source: safe(body.utm_source, 100) || undefined,
    utm_medium: safe(body.utm_medium, 100) || undefined,
    utm_campaign: safe(body.utm_campaign, 100) || undefined,
    utm_content: /(?:^|\|)kit:/i.test(safe(body.utm_content,100)) ? undefined : safe(body.utm_content, 100) || undefined,
    event_id: eventId,
    flow_id: flowId,
    tracker_version: safe(body.tracker_version, 80) || 'cross-site-tracker-v1',
    landing_page: landingPage,
  };
  const kit = {'parkjunhyuk.xyz':'park','namecode.kr':'namecode','bbbb.beauty':'bbbb'}[siteId];
  const source = body.qa || !body.kit_ref || new URL(origin).hostname.replace(/^www\./,'')!==siteId ? null : await resolveKitRef(env,kit,body.kit_ref,email);
  if(source) attribution[attribution.utm_content ? 'utm_term' : 'utm_content']='kit:'+source.id;
  const crm = await sendCrm({
    request_id: requestId,
    source: 'varis-homepage',
    purpose: 'consultation',
    contact_type: 'email',
    contact: email,
    email,
    name,
    course_id: 'varis-undecided',
    course_label: siteConfig.label,
    message,
    goal: safe(body.goal, 300),
    start: siteId,
    attendance: 'unknown',
    consent: { agreed: true, scope: 'consultation', version: '2026-12-cross-site-v1', at: new Date().toISOString(), policy_url: siteConfig.policy },
    attribution,
    qa: body.qa === true,
  }, env);
  if (!crm.ok) return response({ ok: false, reason: crm.configured ? 'crm_unavailable' : 'crm_not_configured', event_id: eventId, flow_id: flowId }, 503, origin);
  const leadId = crm.data.lead_id || crm.data.id;
  if (!leadId) return response({ ok: false, reason: 'crm_missing_lead_id', event_id: eventId, flow_id: flowId }, 502, origin);
  if(source && !crm.data.duplicate && !crm.data.is_qa && !crm.data.qa)await markKitConsult(env,source,leadId);
  return response({ ok: true, status: crm.data.duplicate ? 'duplicate' : 'accepted', lead_id: leadId, event_id: eventId, flow_id: flowId, tracker_version: attribution.tracker_version, crm_synced: true, duplicate: !!crm.data.duplicate }, 200, origin);
}


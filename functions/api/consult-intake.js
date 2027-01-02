// Cloudflare Pages Function: CRM-first public VARIS consultation gateway.
// CRM credentials stay server-side. A CRM failure is never reported as success.
import { limitRequests, limitSubmissions } from '../_shared/rate-limit.js';
import { isQaSubmission } from '../_shared/qa.js';
import { resolveKitRef, markKitConsult } from '../_shared/kit-ledger.js';

// The ledger is optional. A slow or unavailable store must not block the consultation.
async function optionalLedger(operation) {
  let timer;
  try {
    return await Promise.race([
      operation(),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), 1200); }),
    ]);
  } catch { return null; }
  finally { clearTimeout(timer); }
}

// 입력 오류로 다시 보내는 것까지 막지 않도록 전체 요청과 실제 접수를 따로 센다.
// 접수 한도는 설명회처럼 한 공유기에서 여러 명이 신청하는 경우를 고려한 값이다.
const REQUEST_MAX = 60;
const SUBMIT_MAX = 20;

function json(body, status = 200, origin = '') {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  });
  if (origin === 'https://varis.kr' || origin === 'https://www.varis.kr') {
    headers.set('Access-Control-Allow-Origin', origin);
  }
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

function courseId(label) {
  const map = {
    'AI 3D 제작 VOD 5개 과정 — 42차시 (₩69,000)': 'varis-vod',
    'VARIS AI — AI 영상 도구 29개': 'varis-ai',
    '전문가 과정 — 6개월 이머시브 AI Graphics · 테크': 'varis-pro',
    'Elite Small Group — 6개월 소수정예 그룹': 'varis-elite',
    'Premium 1:1 — 6개월 밀착 멘토링': 'varis-premium',
    '온라인 코칭 — 단회 · 4회 · 월간': 'varis-coaching',
    '아직 고민 중 — 상담 후 결정': 'varis-undecided',
  };
  return map[label] || 'varis-undecided';
}

async function sendFormspree(payload, env) {
  const id = env.FORMSPREE_ID || 'mvznljpl';
  try {
    const response = await fetch('https://formspree.io/f/' + id, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function sendCrm(payload, env) {
  const base = (env.CRM_API_URL || 'https://sign.varis.kr').replace(/\/$/, '');
  const key = env.CRM_INTAKE_KEY || env.CRM_HOMEPAGE_KEY;
  if (!key) return { ok: false, configured: false };
  try {
    const response = await fetch(base + '/api/crm/intake', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + key,
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    let data = {};
    try { data = await response.json(); } catch {}
    return { ok: response.ok && data.ok === true && data.crm_synced === true, configured: true, data };
  } catch {
    return { ok: false, configured: true };
  }
}

export async function onRequest(context) {
  const { request, env } = context;
  const origin = request.headers.get('Origin') || '';
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';

  if (request.method === 'OPTIONS') return json({}, 204, origin);
  if (request.method !== 'POST') return json({ ok: false, reason: 'method_not_allowed' }, 405, origin);
  const requests = limitRequests('consult-intake', ip, REQUEST_MAX);
  if (!requests.allowed) return json({ ok: false, reason: 'rate_limited', retry_after: requests.retryAfter }, 429, origin);

  let body;
  try { body = await request.json(); } catch { return json({ ok: false, reason: 'invalid_json' }, 400, origin); }
  if (body.website || body.url || body.honeypot) return json({ ok: true, id: 'honeypot' }, 200, origin);

  const requestId = safe(body.request_id || body.lead_id, 128) || 'varis-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const eventId = safe(body.event_id, 128);
  const flowId = safe(body.flow_id, 128);
  const trackerVersion = safe(body.tracker_version, 80) || 'varis-tracker-v2';
  const name = safe(body.name, 100);
  const phone = safe(body.phone, 30);
  const email = safe(body.email, 254).toLowerCase();
  const course = safe(body.course, 200);
  const level = safe(body.level, 100);
  const goal = safe(body.goal, 300);
  const message = safe(body.message, 500);
  const landingUrl = pathOnly(body.landing_url);
  const referrer = '';
  const utm = {
    utm_source: safe(body.utm_source, 100) || undefined,
    utm_medium: safe(body.utm_medium, 100) || undefined,
    utm_campaign: safe(body.utm_campaign, 100) || undefined,
    utm_content: safe(body.utm_content, 100) || undefined,
  };
  const first = body.attribution && typeof body.attribution.first_touch === 'object' ? body.attribution.first_touch : {};
  const attribution = {
    page_url: landingUrl,
    referrer,
    current: {
      source: safe(body.attribution && body.attribution.current && body.attribution.current.source, 100) || safe(body.utm_source, 100),
      medium: safe(body.attribution && body.attribution.current && body.attribution.current.medium, 100) || safe(body.utm_medium, 100),
      campaign: safe(body.attribution && body.attribution.current && body.attribution.current.campaign, 150) || safe(body.utm_campaign, 150),
      content: safe(body.attribution && body.attribution.current && body.attribution.current.content, 150) || safe(body.utm_content, 150),
      landing: pathOnly(body.attribution && body.attribution.current && body.attribution.current.landing) || landingUrl,
      referrer: '',
    },
    first_touch: {
      source: safe(first.source, 100), medium: safe(first.medium, 100), campaign: safe(first.campaign, 150),
      content: safe(first.content, 150), landing: pathOnly(first.landing), referrer: '',
    },
  };

  if (!name || !phone || !course) return json({ ok: false, reason: 'missing_required' }, 400, origin);
  if (!/^\+?[0-9 ()-]{7,25}$/.test(phone)) return json({ ok: false, reason: 'invalid_phone' }, 400, origin);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ ok: false, reason: 'invalid_email' }, 400, origin);
  if (body.consent !== 'yes' && body.consent !== true) return json({ ok: false, reason: 'consent_required' }, 400, origin);

  const limit = await limitSubmissions(env, 'consult-intake', ip, SUBMIT_MAX);
  if (!limit.allowed) return json({ ok: false, reason: 'rate_limited', retry_after: limit.retryAfter }, 429, origin);

  const qa = isQaSubmission({ flag: body.qa, name, email, phone });
  let source = null;
  if (!qa && typeof body.kit_ref === 'string' && /^[0-9a-f]{32}$/.test(body.kit_ref)) {
    const match = await optionalLedger(() => resolveKitRef(env, 'varis', body.kit_ref, email));
    if (match && match.kit === 'varis' && /^[0-9a-f]{32}$/.test(match.id) && match.id !== body.kit_ref) source = match;
  }
  // Only the CRM receives the verified marker. URL parameters cannot mint one.
  const campaignContent = /^kit:/i.test(attribution.current.content) ? '' : safe(attribution.current.content, 100);
  const crmAttribution = {
    utm_source: attribution.current.source || '',
    utm_medium: attribution.current.medium || '',
    utm_campaign: attribution.current.campaign || '',
    utm_content: source && !campaignContent ? 'kit:' + source.id : campaignContent,
    ...(source && campaignContent ? {utm_term:'kit:' + source.id} : {}),
    event_id: eventId || '',
    flow_id: flowId || '',
    tracker_version: trackerVersion,
    landing_page: landingUrl,
    first_touch_source: attribution.first_touch.source || '',
    first_touch_medium: attribution.first_touch.medium || '',
    first_touch_campaign: attribution.first_touch.campaign || '',
    first_touch_content: attribution.first_touch.content || '',
  };
  const crmPayload = {
    request_id: requestId,
    source: 'varis-homepage',
    purpose: 'consultation',
    contact_type: email ? 'email' : 'phone',
    contact: email || phone,
    ...(email ? { email } : {}),
    phone,
    name,
    course_id: courseId(course),
    course_label: course,
    message,
    goal: [level, goal].filter(Boolean).join(' · '),
    start: 'homepage',
    attendance: 'unknown',
    consent: {
      agreed: true,
      scope: 'consultation',
      version: '2026-12-homepage-v1',
      at: new Date().toISOString(),
      policy_url: 'https://varis.kr/privacy',
    },
    attribution: crmAttribution,
    qa,
  };

  const crm = await sendCrm(crmPayload, env);
  // A duplicate acknowledges an earlier lead, not a new consultation for this kit.
  if (source && crm.ok && !qa && !crm.data.qa && !crm.data.is_qa && !crm.data.duplicate && safe(crm.data.lead_id, 128)) {
    await optionalLedger(() => markKitConsult(env, source, crm.data.lead_id));
  }
  const formspreePayload = {
    _subject: '[VARIS 홈페이지] 새 상담 신청',
    lead_id: requestId,
    event_id: eventId,
    flow_id: flowId,
    tracker_version: trackerVersion,
    is_qa: qa ? 'true' : 'false',
    이름: name,
    연락처: phone,
    이메일: email,
    관심과정: course,
    현재수준: level,
    목표분야: goal,
    문의내용: message,
    crm_synced: crm.ok ? 'true' : 'false',
    ...utm,
    유입페이지: landingUrl,
    추천링크: referrer,
    attribution_json: JSON.stringify(attribution),
    first_touch_source: attribution.first_touch.source,
    first_touch_medium: attribution.first_touch.medium,
    first_touch_campaign: attribution.first_touch.campaign,
    first_touch_content: attribution.first_touch.content,
  };
  // 점검 접수는 보관함에 사본을 남기지 않는다. 실제 상담과 섞여 접수 건수를 흐린다.
  const formspreeArchived = qa ? false : await sendFormspree(formspreePayload, env);

  if (!crm.ok) {
    return json({ ok: false, reason: crm.configured ? 'crm_unavailable' : 'crm_not_configured', lead_id: requestId, event_id: eventId, is_qa: qa, qa, formspree_archived: formspreeArchived }, 503, origin);
  }
  return json({ ok: true, id: crm.data.lead_id || requestId, lead_id: crm.data.lead_id || requestId, event_id: eventId, is_qa: qa, crm_synced: true, qa, formspree_archived: formspreeArchived, duplicate: !!crm.data.duplicate }, 200, origin);
}

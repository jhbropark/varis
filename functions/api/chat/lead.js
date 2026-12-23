// Cloudflare Pages Function: VARIS 상담 채팅 리드 접수.
// CRM 저장 성공만 접수 성공으로 반환하며, QA 요청은 qa=true로 분리한다.
import { limitRequests, limitSubmissions } from '../../_shared/rate-limit.js';
import { isQaSubmission } from '../../_shared/qa.js';

// 입력 오류로 다시 보내는 것까지 막지 않도록 전체 요청과 실제 접수를 따로 센다.
// 접수 한도는 설명회처럼 한 공유기에서 여러 명이 신청하는 경우를 고려한 값이다.
const REQUEST_MAX = 60;
const SUBMIT_MAX = 20;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^0\d{8,10}$/;
const SENSITIVE_RE = /비밀번호|패스워드|password|주민등록|주민번호|카드\s?번호|계좌\s?번호|\bcvc\b/i;
const CHAT_VERSION = '2026-12-chat-v2';
const CONSULTATION_STAGE = 'consultation_requested';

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
function safe(value, max) {
  if (value == null) return '';
  const text = String(value).trim();
  return text.length > max ? text.slice(0, max) : text;
}
function pickTouch(value) {
  const o = value && typeof value === 'object' ? value : {};
  return {
    source: safe(o.source, 100), medium: safe(o.medium, 100), campaign: safe(o.campaign, 150),
    content: safe(o.content, 150), term: safe(o.term, 150), landing: safe(o.landing, 300), referrer: safe(o.referrer, 300),
  };
}
function cleanAttribution(value) {
  const o = value && typeof value === 'object' ? value : {};
  return {
    page_url: safe(o.page_url, 500),
    referrer: safe(o.referrer, 500),
    current: pickTouch(o.current),
    first_touch: o.first_touch && typeof o.first_touch === 'object' ? pickTouch(o.first_touch) : null,
  };
}
// 위젯의 '아직 모르겠어요' 는 과정명이 아니라 none 으로 온다. 거절하면 과정을 못 정한 방문자가 상담을 신청할 수 없다.
const COURSE_ALIASES = { none: '아직 모르겠어요' };
function courseId(label) {
  const map = {
    'AI 3D 제작 VOD 5개 과정 — 42차시 (₩69,000)': 'varis-vod',
    'VARIS AI — AI 영상 도구 29개': 'varis-ai',
    '전문가 과정 — 6개월 이머시브 AI Graphics · 테크': 'varis-pro',
    'Elite Small Group — 6개월 소수정예 그룹': 'varis-elite',
    'Premium 1:1 — 6개월 밀착 멘토링': 'varis-premium',
    '온라인 코칭 — 단회 · 4회 · 월간': 'varis-coaching',
    '아직 고민 중 — 상담 후 결정': 'varis-undecided',
    '아직 모르겠어요': 'varis-undecided',
  };
  return map[label] || '';
}
async function sendCrm(payload, env) {
  const base = (env.CRM_API_URL || 'https://sign.varis.kr').replace(/\/$/, '');
  const key = env.CRM_INTAKE_KEY || env.CRM_HOMEPAGE_KEY;
  if (!key) return { ok: false, configured: false };
  try {
    const response = await fetch(base + '/api/crm/intake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json().catch(() => ({}));
    return { ok: response.ok && data.ok === true && data.crm_synced === true, configured: true, data };
  } catch (_) { return { ok: false, configured: true, data: {} }; }
}
async function sendFormspree(payload, env) {
  const id = env.FORMSPREE_ID || 'mvznljpl';
  try {
    const response = await fetch('https://formspree.io/f/' + id, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(5000),
    });
    return response.ok;
  } catch (_) { return false; }
}
export async function onRequest(context) {
  const { request, env } = context;
  const origin = request.headers.get('Origin') || '';
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (request.method === 'OPTIONS') return json({}, 204, origin);
  if (request.method !== 'POST') return json({ ok: false, reason: 'method_not_allowed' }, 405, origin);
  const requests = limitRequests('chat-lead', ip, REQUEST_MAX);
  if (!requests.allowed) return json({ ok: false, reason: 'rate_limited', retry_after: requests.retryAfter }, 429, origin);

  let body;
  try { body = await request.json(); } catch (_) { return json({ ok: false, reason: 'invalid_json' }, 400, origin); }
  if (body.website || body.url || body.honeypot) return json({ ok: true, received: true, duplicate: false, honeypot: true }, 200, origin);

  const requestId = safe(body.request_id || body.lead_id, 128) || 'chat-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const chatSessionId = safe(body.chat_session_id || body.session_id, 120);
  const chatVersion = safe(body.chat_version, 40) || CHAT_VERSION;
  const name = safe(body.name, 30);
  const contactRaw = safe(body.contact, 120);
  const digits = contactRaw.replace(/[\s-]/g, '');
  const contactType = EMAIL_RE.test(contactRaw) ? 'email' : PHONE_RE.test(digits) ? 'phone' : '';
  const contact = contactType === 'email' ? contactRaw.toLowerCase() : digits;
  const courseInput = safe(body.course, 200);
  const course = COURSE_ALIASES[courseInput] || courseInput;
  const message = safe(body.message, 500);
  const qa = isQaSubmission({ flag: body.qa, name, email: contactType === 'email' ? contact : '', phone: contactType === 'phone' ? contact : '' });
  const attribution = cleanAttribution(body.attribution);

  if (name.length < 2) return json({ ok: false, field: 'name', reason: 'invalid_name' }, 400, origin);
  if (!contactType) return json({ ok: false, field: 'contact', reason: 'invalid_contact' }, 400, origin);
  if (!courseId(course)) return json({ ok: false, field: 'course', reason: 'invalid_course' }, 400, origin);
  if (message.length > 500) return json({ ok: false, field: 'message', reason: 'message_too_long' }, 400, origin);
  if (SENSITIVE_RE.test(name + ' ' + message)) return json({ ok: false, field: 'sensitive', reason: 'sensitive_input' }, 400, origin);
  if (body.consent !== 'yes' && body.consent !== true) return json({ ok: false, field: 'consent', reason: 'consent_required' }, 400, origin);

  const limit = await limitSubmissions(env, 'chat-lead', ip, SUBMIT_MAX);
  if (!limit.allowed) return json({ ok: false, reason: 'rate_limited', retry_after: limit.retryAfter }, 429, origin);

  const current = attribution.current || {};
  const firstTouch = attribution.first_touch || {};
  const crmAttribution = {
    utm_source: current.source || '',
    utm_medium: current.medium || '',
    utm_campaign: current.campaign || '',
    utm_content: current.content || '',
    utm_term: current.term || '',
    first_touch_source: firstTouch.source || '',
    first_touch_medium: firstTouch.medium || '',
    first_touch_campaign: firstTouch.campaign || '',
    first_touch_content: firstTouch.content || '',
    first_touch_term: firstTouch.term || '',
  };
  const crmPayload = {
    request_id: requestId,
    source: 'varis-chat',
    purpose: 'consultation',
    contact_type: contactType,
    contact,
    ...(contactType === 'email' ? { email: contact } : { phone: contact }),
    name,
    course_id: courseId(course),
    course_label: course,
    message,
    goal: '',
    start: 'chat-widget',
    attendance: 'unknown',
    ...(chatSessionId ? { chat_session_id: chatSessionId } : {}),
    consent: { agreed: true, scope: 'consultation', version: '2026-12-chat-v1', at: new Date().toISOString(), policy_url: 'https://varis.kr/privacy' },
    attribution: crmAttribution,
    qa,
  };
  const crm = await sendCrm(crmPayload, env);
  if (!crm.ok) {
    if (!qa) {
      const fallback = sendFormspree({ _subject: '[VARIS 채팅] 새 상담 신청', lead_id: requestId, 이름: name, 연락처: contact, 관심과정: course, 문의내용: message, ...crmAttribution, 유입페이지: attribution.page_url, 추천링크: attribution.referrer, crm_synced: 'false' }, env);
      if (context.waitUntil) context.waitUntil(fallback);
      else await fallback;
    }
    return json({ ok: false, reason: crm.configured ? 'crm_unavailable' : 'crm_not_configured', received: false, stored: false, chat_version: chatVersion, stage: CONSULTATION_STAGE, record_status: 'crm_unavailable' }, 503, origin);
  }
  return json({ ok: true, received: true, stored: true, id: crm.data.lead_id || requestId, qa, duplicate: !!crm.data.duplicate, crm_synced: true, chat_version: chatVersion, stage: CONSULTATION_STAGE, record_status: 'crm_synced' }, 200, origin);
}

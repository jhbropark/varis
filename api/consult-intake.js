// Public VARIS consultation gateway: CRM first, Formspree archive second.
// CRM credentials stay server-side. A CRM failure is never reported as success.
function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.end(JSON.stringify(body));
}

const RATE = new Map();
function allowed(req) {
  const ip = (req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (RATE.get(ip) || []).filter((time) => now - time < 60000);
  recent.push(now);
  RATE.set(ip, recent);
  if (RATE.size > 500) RATE.clear();
  return recent.length <= 8;
}

function safe(value, max) {
  if (value == null) return '';
  const text = String(value).trim();
  return text.length > max ? text.slice(0, max) : text;
}

function pathOnly(value) {
  try { return new URL(String(value || ''), 'https://varis.kr').pathname || '/'; } catch { return '/'; }
}

function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  return JSON.parse(req.body || '{}');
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

async function sendFormspree(payload) {
  const id = process.env.FORMSPREE_ID || 'mvznljpl';
  try {
    const response = await fetch('https://formspree.io/f/' + id, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function sendCrm(payload) {
  const base = (process.env.CRM_API_URL || 'https://sign.varis.kr').replace(/\/$/, '');
  const key = process.env.CRM_INTAKE_KEY;
  if (!key) return { ok: false, configured: false };
  try {
    const response = await fetch(base + '/api/crm/intake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    });
    let data = {};
    try { data = await response.json(); } catch {}
    return { ok: response.ok && data.ok === true && data.crm_synced === true, configured: true, data };
  } catch {
    return { ok: false, configured: true };
  }
}

export default async function handler(req, res) {
  const origin = req.headers.origin || '';
  if (origin === 'https://varis.kr' || origin === 'https://www.varis.kr') {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return json(res, 204, {});
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { ok: false, reason: 'method_not_allowed' });
  }
  if (!allowed(req)) return json(res, 429, { ok: false, reason: 'rate_limited' });

  let body;
  try { body = parseBody(req); } catch { return json(res, 400, { ok: false, reason: 'invalid_json' }); }
  if (body.website || body.url || body.honeypot) return json(res, 200, { ok: true, id: 'honeypot' });

  const requestId = safe(body.request_id || body.lead_id, 128) || 'varis-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const eventId = safe(body.event_id, 128);
  const flowId = safe(body.flow_id, 128);
  const trackerVersion = safe(body.tracker_version, 80) || 'varis-tracker-v2';
  const isQa = body.is_qa === true || body.is_qa === 'true' || body.qa === true || body.qa === 'true';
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

  if (!name || !phone || !course) return json(res, 400, { ok: false, reason: 'missing_required' });
  if (!/^\+?[0-9 ()-]{7,25}$/.test(phone)) return json(res, 400, { ok: false, reason: 'invalid_phone' });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(res, 400, { ok: false, reason: 'invalid_email' });
  if (body.consent !== 'yes' && body.consent !== true) return json(res, 400, { ok: false, reason: 'consent_required' });

  const contactType = email ? 'email' : 'phone';
  const crmPayload = {
    request_id: requestId,
    source: 'varis-homepage',
    purpose: 'consultation',
    contact_type: contactType,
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
    attribution: { ...utm, event_id: eventId || '', flow_id: flowId || '', tracker_version: trackerVersion, landing_page: landingUrl },
    qa: isQa,
    test_delivery: isQa,
  };

  const crm = await sendCrm(crmPayload);
  const formspreePayload = {
    _subject: '[VARIS 홈페이지] 새 상담 신청',
    lead_id: requestId,
    event_id: eventId,
    flow_id: flowId,
    tracker_version: trackerVersion,
    is_qa: isQa ? 'true' : 'false',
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
  };
  const formspreeArchived = await sendFormspree(formspreePayload);

  if (!crm.ok) {
    return json(res, 503, {
      ok: false,
      reason: crm.configured ? 'crm_unavailable' : 'crm_not_configured',
      lead_id: requestId,
      event_id: eventId,
      is_qa: isQa,
      formspree_archived: formspreeArchived,
    });
  }
  return json(res, 200, {
    ok: true,
    id: crm.data.lead_id || requestId,
    lead_id: crm.data.lead_id || requestId,
    event_id: eventId,
    is_qa: isQa,
    crm_synced: true,
    formspree_archived: formspreeArchived,
    duplicate: !!crm.data.duplicate,
  });
}

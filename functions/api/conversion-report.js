import { isVerifiedConversionRecord } from '../_shared/conversion-evidence.js';

function json(body, status = 200, origin = '') {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Report-Key',
    Vary: 'Origin',
  });
  if (origin === 'https://varis.kr' || origin === 'https://www.varis.kr') headers.set('Access-Control-Allow-Origin', origin);
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}

function providedKey(request) {
  const auth = request.headers.get('Authorization') || '';
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
  return (request.headers.get('X-Report-Key') || '').trim();
}

export async function onRequest(context) {
  const { request, env } = context;
  const origin = request.headers.get('Origin') || '';
  if (request.method === 'OPTIONS') return json({}, 204, origin);
  if (request.method !== 'GET') return json({ ok: false, code: 'method_not_allowed' }, 405, origin);

  const expectedKey = env.CONVERSION_REPORT_KEY || env.REPORT_KEY || env.ADMIN_SECRET || env.CRM_INTAKE_KEY || env.CRM_HOMEPAGE_KEY || env.CRM_WORKER_KEY;
  if (!expectedKey || providedKey(request) !== expectedKey) return json({ ok: false, code: 'report_auth_required' }, 401, origin);

  const crmUrl = env.CRM_INTAKE_URL || env.CRM_API_URL;
  const reportUrl = env.CONVERSION_REPORT_URL || (crmUrl ? new URL('/api/crm/conversion-report', crmUrl).href : '');
  if (!reportUrl) return json({ ok: false, code: 'conversion_report_not_configured', authoritative: false }, 503, origin);

  let upstream;
  try {
    upstream = await fetch(reportUrl, { headers: { Accept: 'application/json', Authorization: 'Bearer ' + expectedKey }, signal: AbortSignal.timeout(10000) });
  } catch (_) {
    return json({ ok: false, code: 'conversion_report_unreachable', authoritative: false }, 503, origin);
  }
  const data = await upstream.json().catch(() => ({}));
  if (!upstream.ok || data.authoritative !== true || !Array.isArray(data.records)) {
    return json({ ok: false, code: 'conversion_report_not_authoritative', authoritative: false }, 502, origin);
  }

  const records = data.records.filter(isVerifiedConversionRecord);
  return json({ ok: true, authoritative: true, generated_at: data.generated_at || null, source: data.source || 'official', records }, 200, origin);
}

// Server only. https://developers.brevo.com/reference/get-email-event-report
// The caller budgets requests across reports (general limit: 5/min, 2/sec).
const PAGE_SIZE = 100;
const MAX_PAGES = 2;
const DAY = 86400000;
const KST = 9 * 3600000;
const isoDay = ms => new Date(ms).toISOString().slice(0, 10);
const identifier = s => typeof s === 'string' && s.length > 0 && s.length <= 512 && !/[\s\x00-\x1f\x7f]/.test(s);

function hasTag(value, tag) {
  if (value === tag) return true;
  // Brevo documents a plain tag. Also accept an exact member of a serialized list.
  if (typeof value === 'string' && value.startsWith('[')) {
    try { value = JSON.parse(value); } catch { return false; }
  }
  return Array.isArray(value) && value.includes(tag);
}

/**
 * Single-recipient kit sends only. Use a unique per-intake tag, never a campaign
 * tag, and only when messageId is lost. complete describes the scan, not delivery.
 * Flags indicate independent observations; a retry can deliver after a soft bounce.
 */
export async function readKitEvents(env, {messageId, tag, day} = {}) {
  const known = identifier(messageId) ? messageId : null;
  const fail = reason => ({complete:false, messageId:known, delivered:false, hard:false, soft:false, reason});
  const key = typeof env?.BREVO_API_KEY === 'string' && env.BREVO_API_KEY.trim();
  if (!key) return fail('missing_brevo_api_key');
  if (!known && messageId != null && messageId !== '') return fail('invalid_message_id');
  if (!known && !identifier(tag)) return fail('missing_identifier');

  const now = Date.now();
  const start = typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)
    ? Date.parse(day + 'T00:00:00+09:00') : NaN;
  if (!Number.isFinite(start) || isoDay(start + KST) !== day || start > now) return fail('invalid_day');
  // Include the previous UTC date for KST midnight and all subsequent retries.
  // Never silently truncate a request to Brevo's 90-calendar-day window.
  const startDate = isoDay(start);
  const endDate = isoDay(now + KST);
  if (Date.parse(endDate) - Date.parse(startDate) >= 90 * DAY) return fail('date_range');
  const url = new URL('https://api.brevo.com/v3/smtp/statistics/events');
  const params = url.searchParams;
  params.set('startDate', startDate);
  params.set('endDate', endDate);
  params.set('limit', String(PAGE_SIZE));
  params.set('sort', 'asc');
  if (known) params.set('messageId', known);
  else params.set('tags', JSON.stringify([tag]));

  let matched = null, recipient = null;
  let delivered = false, hard = false, soft = false;
  for (let page = 0; page < MAX_PAGES; page++) {
    params.set('offset', String(page * PAGE_SIZE));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    let events;
    try {
      const res = await fetch(url.href, {
        method:'GET', redirect:'error', signal:controller.signal,
        headers:{'api-key':key, Accept:'application/json', 'Cache-Control':'no-store'}
      });
      if (res.status === 429) return fail('rate_limited');
      if (!res.ok) return fail('provider_http_' + res.status);
      if (res.status !== 200) return fail('invalid_response');
      events = (await res.json())?.events;
    } catch (err) {
      if (controller.signal.aborted || err?.name === 'AbortError') return fail('timeout');
      return fail(err instanceof SyntaxError ? 'invalid_response' : 'network_error');
    } finally {
      clearTimeout(timer);
    }
    if (!Array.isArray(events) || events.length > PAGE_SIZE) return fail('invalid_response');
    for (const row of events) {
      if (!identifier(row?.messageId)) return fail('invalid_response');
      if (known) {
        if (row.messageId !== known) continue;
      } else {
        if (row.tag == null || row.tag === '') return fail('unverified_tag');
        if (!hasTag(row.tag, tag)) continue;
      }
      if (typeof row.date !== 'string' || typeof row.email !== 'string' || !row.email.trim() || !identifier(row.event)) return fail('invalid_response');
      const time = Date.parse(row.date);
      if (!Number.isFinite(time)) return fail('invalid_response');
      if (time < start || time > now) continue;
      if (matched && row.messageId !== matched) return fail('ambiguous_tag');
      matched = row.messageId;
      const address = row.email.trim().toLowerCase();
      if (recipient && recipient !== address) return fail('ambiguous_recipient');
      recipient = address;
      delivered ||= row.event === 'delivered';
      hard ||= row.event === 'hardBounces';
      soft ||= row.event === 'softBounces';
    }
    if (events.length < PAGE_SIZE) {
      const reason = delivered || hard || soft ? 'observed' : matched ? 'pending' : 'no_events';
      return {complete:true, messageId:matched || known, delivered, hard, soft, reason};
    }
  }
  return fail('page_limit');
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { EVENT_DEFINITIONS, EVIDENCE_VERSION, isVerifiedConversionRecord, validateConversionEvent } from '../functions/_shared/conversion-evidence.js';
import { onRequest as conversionEvent } from '../functions/api/conversion-event.js';
import { onRequest as conversionReport } from '../functions/api/conversion-report.js';

const baseEvent = (over = {}) => ({
  schema_version: EVIDENCE_VERSION,
  event_id: 'evt-20261223-0001',
  journey_id: 'journey-20261223-01',
  event_name: 'consultation_consent',
  occurred_at: '2026-12-23T12:00:00+09:00',
  source: 'varis_chat',
  evidence: {
    source: 'crm',
    record_id: 'crm-lead-0001',
    authoritative: true,
    verified_at: '2026-12-23T12:00:02+09:00',
  },
  metadata: { chat_version: '2026-12-chat-v2' },
  ...over,
});

function post(body, ip = '203.0.113.90') {
  return new Request('https://varis.kr/api/conversion-event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://varis.kr', 'CF-Connecting-IP': ip },
    body: JSON.stringify(body),
  });
}

test('event definitions cover every success stage', () => {
  assert.deepEqual(Object.keys(EVENT_DEFINITIONS), [
    'course_fit_complete', 'g1_interest_submit_success', 'g1_checkin_success', 'g1_completion_success',
    'consultation_consent', 'support_submit', 'qualified', 'enrollment', 'payment_success',
  ]);
});

test('authoritative CRM evidence is promotable', () => {
  const result = validateConversionEvent(baseEvent());
  assert.equal(result.ok, true);
  assert.equal(result.promotable, true);
  assert.equal(result.event.stage, 'consultation_consent');
  assert.equal(isVerifiedConversionRecord(baseEvent()), true);
});

test('click-like or non-authoritative evidence cannot be promoted', () => {
  const result = validateConversionEvent(baseEvent({ evidence: { source: 'crm', record_id: 'crm-lead-0001', authoritative: false, verified_at: '2026-12-23T12:00:02+09:00' } }));
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('evidence_authoritative_required'));
  assert.equal(isVerifiedConversionRecord({ ...baseEvent(), evidence: { ...baseEvent().evidence, authoritative: false } }), false);
});

test('PII keys are rejected before any sink call', () => {
  const result = validateConversionEvent(baseEvent({ metadata: { email: 'hidden@example.com' } }));
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('pii_fields_forbidden'));
});

test('missing sink fails closed and never claims authoritative storage', async () => {
  const response = await conversionEvent({ request: post(baseEvent()), env: {} });
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.accepted, false);
  assert.equal(body.authoritative, false);
  assert.equal(body.code, 'event_sink_not_configured');
});

test('report endpoint requires authentication and fail-closes when unconfigured', async () => {
  const noAuth = await conversionReport({ request: new Request('https://varis.kr/api/conversion-report'), env: {} });
  assert.equal(noAuth.status, 401);
  const missing = await conversionReport({ request: new Request('https://varis.kr/api/conversion-report', { headers: { Authorization: 'Bearer report-key' } }), env: { REPORT_KEY: 'report-key' } });
  assert.equal(missing.status, 503);
  const missingBody = await missing.json();
  assert.equal(missingBody.authoritative, false);
});

test('report endpoint only returns verified records from an authoritative source', async () => {
  const originalFetch = globalThis.fetch;
  const valid = baseEvent();
  const invalid = { ...baseEvent({ event_id: 'evt-20261223-0002' }), evidence: { ...baseEvent().evidence, authoritative: false } };
  globalThis.fetch = async () => new Response(JSON.stringify({ authoritative: true, generated_at: '2026-12-23T12:05:00+09:00', source: 'official-crm', records: [valid, invalid] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  try {
    const response = await conversionReport({ request: new Request('https://varis.kr/api/conversion-report', { headers: { Authorization: 'Bearer report-key' } }), env: { REPORT_KEY: 'report-key', CONVERSION_REPORT_URL: 'https://official.example/report' } });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.authoritative, true);
    assert.equal(body.records.length, 1);
    assert.equal(body.records[0].event_id, valid.event_id);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('configured sink must explicitly accept as authoritative', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ accepted: true, authoritative: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const response = await conversionEvent({ request: post(baseEvent(), '203.0.113.91'), env: { CONVERSION_EVENT_SINK_URL: 'https://official.example/events', CONVERSION_EVENT_SINK_KEY: 'server-only' } });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.authoritative, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.event_id, 'evt-20261223-0001');
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('evidence source must match the event stage', () => {
  const result = validateConversionEvent(baseEvent({ event_name: 'payment_success', evidence: { source: 'crm', record_id: 'crm-lead-0001', authoritative: true, verified_at: '2026-12-23T12:00:02+09:00' } }));
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('evidence_source_mismatch'));
});

test('future event timestamps are rejected', () => {
  const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const result = validateConversionEvent(baseEvent({ occurred_at: future }));
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('occurred_at_in_future'));
});

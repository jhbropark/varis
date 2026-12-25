import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequest as chatLead } from '../functions/api/chat/lead.js';

const widget = readFileSync(new URL('../chat-widget.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../chat-widget.css', import.meta.url), 'utf8');
const lead = readFileSync(new URL('../functions/api/chat/lead.js', import.meta.url), 'utf8');

const requiredIds = ['vchat', 'vchatLaunch', 'vchatPanel', 'vchatTitle', 'vchatLog', 'vchatQuick', 'vchatInput', 'vchatSend'];
const requiredStates = ['closed', 'open', 'idle', 'answer_pending', 'answer_ready', 'answer_error', 'diagnostic_start', 'diagnostic_question', 'diagnostic_complete', 'lead_name', 'lead_contact', 'lead_course', 'lead_message', 'lead_consent', 'submit_attempt', 'submitted', 'submit_unavailable', 'submit_error', 'cancelled'];
const requiredEvents = ['chat_open', 'chat_close', 'chat_state_change', 'chat_message_send', 'chat_answer_result', 'chat_course_click', 'chat_diagnostic_start', 'chat_diagnostic_step', 'chat_diagnostic_complete', 'chat_recommendation_shown', 'chat_handoff_start', 'chat_lead_start', 'chat_lead_consent_view', 'chat_lead_submit_attempt', 'chat_lead_result', 'generate_lead'];

test('Chat UI has a stable funnel surface and mobile stylesheet', () => {
  for (const id of requiredIds) assert.match(html, new RegExp('id=["\\\']' + id + '["\\\']'));
  assert.match(html, /chat-widget\.js\?v=20261226/);
  assert.match(css, /max-width:\s*560px/);
  assert.match(css, /vchat-panel/);
});

test('Chat uses canonical state and event vocabularies', () => {
  assert.match(widget, /CHAT_VERSION\s*=\s*['"]2026-12-chat-v2/);
  for (const state of requiredStates) assert.match(widget, new RegExp("['\"]" + state + "['\"]"));
  for (const event of requiredEvents) assert.match(widget, new RegExp(event.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')));
  assert.match(widget, /data-chat-state/);
  assert.match(widget, /chat_state_change/);
  assert.match(widget, /진단 결과/);
  assert.match(widget, /diagnosticSummary/);
  assert.match(widget, /Object\.keys\(state\.diagnostic/);
});

test('Analytics payload blocks direct personal data and QA mode', () => {
  assert.match(widget, /name\|contact\|email\|phone\|message/);
  assert.match(widget, /if \(!TRACK_EVENTS\[name\] \|\| QA \|\| !window\.varisAnalyticsAllowed\) return/);
  assert.doesNotMatch(widget, /track\(['"][^'"]+['"],\s*\{[^}]*\b(name|email|phone|message):/);
});

test('Lead submit carries explicit stage and receipt status', () => {
  assert.match(widget, /chat_version:\s*CHAT_VERSION/);
  assert.match(widget, /flow_state:\s*FLOW\.SUBMIT_ATTEMPT/);
  assert.match(widget, /funnel_stage:\s*['"]consultation_requested['"]/);
  assert.match(widget, /record_status:\s*receipt\.record_status/);
  assert.match(lead, /record_status:\s*['"]crm_synced['"]/);
  assert.match(lead, /record_status:\s*['"]crm_unavailable['"]/);
  assert.match(lead, /stage:\s*CONSULTATION_STAGE/);
});

test('Course cards emit a click event instead of silently navigating', () => {
  assert.match(widget, /a\.addEventListener\(['"]click['"]/);
  assert.match(widget, /track\(['"]chat_course_click['"]/);
});


test('CRM success response exposes an authoritative stage and record status', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true, crm_synced: true, lead_id: 'chat-test-lead' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  try {
    const request = new Request('https://varis.kr/api/chat/lead', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://varis.kr', 'CF-Connecting-IP': '203.0.113.77' },
      body: JSON.stringify({ request_id: 'chat-static-test', chat_session_id: crypto.randomUUID(), name: '홍길동', contact: '010-1234-5678', course: '아직 고민 중 — 상담 후 결정', consent: 'yes', qa: true })
    });
    const response = await chatLead({ request, env: { CRM_INTAKE_KEY: 'test-key' } });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.stage, 'consultation_requested');
    assert.equal(body.record_status, 'crm_synced');
    assert.equal(body.chat_version, '2026-12-chat-v2');
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('Chat lead success attempts authoritative conversion recording without blocking the UI', () => {
  assert.match(widget, /conversionEndpoint:\s*['"]\/api\/conversion-event['"]/);
  assert.match(widget, /function recordConversionEvent\(eventName, receipt\)/);
  assert.match(widget, /recordConversionEvent\(['"]consultation_consent['"], receipt\)/);
  assert.match(widget, /status: 'not_recorded'/);
});

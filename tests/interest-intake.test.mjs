import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequest } from '../functions/api/interest-intake.js';

let ip = 20;
function request(body, origin = 'https://varis.kr') {
  return new Request(origin + '/api/interest-intake', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': `198.51.100.${++ip}` },
    body: JSON.stringify(body),
  });
}
function kv() {
  const records = new Map(); const writes = [];
  return {
    records, writes,
    async get(key) { return records.has(key) ? JSON.parse(records.get(key)) : null; },
    async put(key, value, opts) { records.set(key, value); writes.push({ key, value: JSON.parse(value), opts }); },
  };
}
const valid = { email: 'Person@Example.ORG', course: 'varis-pro', consent: true, landing: '/?utm_source=test' };

test('관심 등록은 상담 CRM과 분리해 저장하고 PII를 응답에 담지 않는다', async () => {
  const store = kv(); const original = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('consultation CRM must not be called'); };
  try {
    const response = await onRequest({ request: request({ ...valid, email: 'person@naver.com' }), env: { ONEDAY_KV: store } });
    const body = await response.json();
    assert.equal(response.status, 200); assert.equal(body.status, 'saved');
    assert.equal(body.qa, false); assert.equal(body.duplicate, false);
    assert.match(body.record_id, /^interest_/);
    assert.ok(!JSON.stringify(body).includes('person@naver.com'));
    assert.equal(store.writes.length, 1);
    assert.equal(store.writes[0].value.purpose, 'next_cohort_date_notice');
    assert.equal(store.writes[0].value.consent.scope, 'next_cohort_date_notice_only');
    assert.equal(store.writes[0].opts.expirationTtl, 180 * 24 * 60 * 60);
  } finally { globalThis.fetch = original; }
});

test('같은 이메일·과정은 중복 집계하지 않는다', async () => {
  const store = kv(), env = { ONEDAY_KV: store };
  const one = await (await onRequest({ request: request({ ...valid, email: 'person@naver.com' }), env })).json();
  const two = await (await onRequest({ request: request({ ...valid, email: 'PERSON@NAVER.COM' }), env })).json();
  assert.equal(one.record_id, two.record_id);
  assert.equal(two.duplicate, true);
  assert.equal(store.writes.length, 1);
});

test('QA는 하루 만료·별도 키로 저장되며 실제 등록과 섞이지 않는다', async () => {
  const store = kv(), env = { ONEDAY_KV: store };
  const qa = await (await onRequest({ request: request({ ...valid, qa: true }), env })).json();
  assert.equal(qa.qa, true);
  assert.match(store.writes[0].key, /^cohort-interest:qa:/);
  assert.equal(store.writes[0].opts.expirationTtl, 86400);
  const real = await (await onRequest({ request: request({ ...valid }), env })).json();
  assert.equal(real.qa, true, '예약 도메인은 URL 플래그 없이도 QA로 판별');
});

test('동의·출처·저장 바인딩이 없으면 실패하고 아무것도 저장하지 않는다', async () => {
  const store = kv();
  const missing = await onRequest({ request: request({ ...valid, consent: false }), env: { ONEDAY_KV: store } });
  assert.equal(missing.status, 400); assert.equal(store.writes.length, 0);
  const cross = await onRequest({ request: new Request('https://varis.kr/api/interest-intake', { method: 'POST', headers: { Origin: 'https://evil.example' }, body: JSON.stringify(valid) }), env: { ONEDAY_KV: store } });
  assert.equal(cross.status, 403);
  const absent = await onRequest({ request: request(valid), env: {} });
  assert.equal(absent.status, 503);
});

test('UI는 상담 CRM 확인 이후에만 generate_lead, 관심 등록은 별도 이벤트', () => {
  const source = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(source, /id="applyForm" action="\/api\/consult-intake"/);
  assert.match(source, /id="interestForm" action="\/api\/interest-intake"/);
  assert.match(source, /data\.crm_synced!==true \|\| !data\.lead_id/);
  assert.match(source, /if\(!qa&&!data\.duplicate\)window\.varisTrack\('generate_lead'/);
  assert.match(source, /window\.varisTrack\('interest_registration_saved'/);
  assert.doesNotMatch(source, /msg\.classList\.contains\('ok'\)[^\n]*generate_lead/);
});

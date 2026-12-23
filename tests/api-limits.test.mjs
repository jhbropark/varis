// 실행: node --test tests/
// D1 은 실제 SQLite(node:sqlite)로 흉내 내 SQL 까지 그대로 검증한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import { clientKey, limitRequests, limitSubmissions, WINDOW_MS } from '../functions/_shared/rate-limit.js';
import { isQaSubmission } from '../functions/_shared/qa.js';
import { onRequest as consult } from '../functions/api/consult-intake.js';
import { onRequest as chatSession } from '../functions/api/chat/session.js';
import { onRequest as chatLead } from '../functions/api/chat/lead.js';

let seq = 0;
const nextIp = () => '203.0.113.' + (++seq);

function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const calls = [];
  const statement = (sql, args = []) => ({
    bind: (...next) => statement(sql, next),
    async first() { calls.push(sql); return db.prepare(sql).get(...args) ?? null; },
    async run() { calls.push(sql); return db.prepare(sql).run(...args); },
  });
  return { calls, db, prepare: (sql) => statement(sql) };
}

// 다른 isolate 를 흉내 낸다. 모듈을 새로 불러오면 메모리 카운터도 새로 시작한다.
const freshIsolate = () => import('../functions/_shared/rate-limit.js?isolate=' + (++seq));

function post(url, body, ip) {
  return new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://varis.kr', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) });
}

async function withFetch(handler, run) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const call = { url: String(url), body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined };
    calls.push(call);
    return handler(call);
  };
  try { return { result: await run(), calls }; } finally { globalThis.fetch = original; }
}

const okJson = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const crmOk = () => okJson({ ok: true, crm_synced: true, lead_id: 'lead-1' });
const consultBody = (over = {}) => ({ request_id: 'varis-test-' + (++seq), name: '홍길동', phone: '010-1234-5678', email: 'person@naver.com', course: '아직 고민 중 — 상담 후 결정', consent: 'yes', ...over });

test('IPv6 는 /64 로 묶고 IPv4 는 그대로 쓴다', () => {
  assert.equal(clientKey('203.0.113.9'), '203.0.113.9');
  assert.equal(clientKey('2001:db8:1:2:aaaa::1'), clientKey('2001:0db8:0001:0002:bbbb:cccc:dddd:eeee'));
  assert.notEqual(clientKey('2001:db8:1:2::1'), clientKey('2001:db8:1:3::1'));
  assert.equal(clientKey('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(clientKey(''), 'unknown');
});

test('limitRequests 는 한도까지 허용하고 다음 구간에서 풀린다', () => {
  const ip = nextIp(); const now = WINDOW_MS * 1000;
  for (let i = 0; i < 3; i++) assert.equal(limitRequests('t', ip, 3, now + i).allowed, true);
  const blocked = limitRequests('t', ip, 3, now + 1000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfter, (WINDOW_MS - 1000) / 1000);
  assert.equal(limitRequests('t', ip, 3, now + WINDOW_MS).allowed, true);
});

test('D1 카운터는 isolate 가 달라도 합쳐서 세고 동시 요청을 놓치지 않는다', async () => {
  const env = { RATE_DB: fakeD1() }; const ip = nextIp(); const now = WINDOW_MS * 2000;
  const isolates = await Promise.all(Array.from({ length: 6 }, freshIsolate));
  const results = await Promise.all(Array.from({ length: 30 }, (_, i) => isolates[i % 6].limitSubmissions(env, 't', ip, 10, now)));
  assert.equal(results.filter((r) => r.allowed).length, 10);
  assert.ok(results.every((r) => r.scope === 'shared'));
  const row = env.RATE_DB.db.prepare('SELECT key, hits FROM rate_limits').all();
  assert.equal(row.length, 1);
  assert.ok(!row[0].key.includes(ip), 'IP 원문을 저장하지 않는다');
  assert.equal(row[0].hits, 11, '한도를 넘긴 뒤에는 더 쓰지 않는다');
  assert.equal((await isolates[0].limitSubmissions(env, 't', ip, 10, now + WINDOW_MS)).allowed, true);
});

test('D1 이 없거나 실패하거나 응답이 없으면 isolate 판단으로 접수를 받는다', async () => {
  const boom = { prepare: () => ({ bind() { return this; }, first: async () => { throw new Error('D1_ERROR: overloaded'); }, run: async () => { throw new Error('D1_ERROR'); } }) };
  const hang = { prepare: () => ({ bind() { return this; }, first: () => new Promise(() => {}), run: () => new Promise(() => {}) }) };
  for (const env of [undefined, {}, { RATE_DB: boom }, { RATE_DB: hang }]) {
    const { limitSubmissions: limit } = await freshIsolate(); const ip = nextIp();
    const first = await limit(env, 't', ip, 1);
    assert.deepEqual([first.allowed, first.scope], [true, 'isolate']);
    assert.equal((await limit(env, 't', ip, 1)).allowed, false, 'isolate 1차 제한은 계속 적용된다');
  }
});

test('QA 판별', () => {
  assert.equal(isQaSubmission({ flag: true, name: '홍길동', phone: '010-1234-5678' }), true);
  assert.equal(isQaSubmission({ flag: '1' }), true);
  assert.equal(isQaSubmission({ name: '[QA] 상담 경로 점검', phone: '010-0000-0000' }), true);
  assert.equal(isQaSubmission({ name: ' [qa]점검' }), true);
  assert.equal(isQaSubmission({ name: '홍길동', email: 'a@example.com' }), true);
  assert.equal(isQaSubmission({ name: '홍길동', email: 'a@mail.example.com' }), true);
  // 실제 상담일 수 있는 접수는 QA 로 빼지 않는다
  assert.equal(isQaSubmission({ name: '홍길동', email: 'a@example.com', phone: '010-1234-5678' }), false);
  assert.equal(isQaSubmission({ name: 'QA엔지니어 김', email: 'qa@naver.com' }), false);
  assert.equal(isQaSubmission({ name: '홍길동', email: 'a@myexample.com' }), false);
  assert.equal(isQaSubmission({ flag: 'false', name: '홍길동', phone: '010-1234-5678' }), false);
  assert.equal(isQaSubmission(), false);
});

test('상담 접수: 실제 접수는 CRM 과 보관함에, QA 는 CRM 에만 qa=true 로 남긴다', async () => {
  const env = { CRM_INTAKE_KEY: 'k', RATE_DB: fakeD1() };
  const send = (over) => withFetch(crmOk, async () => (await consult({ request: post('https://varis.kr/api/consult-intake', consultBody(over), nextIp()), env })).json());
  const real = await send({});
  assert.deepEqual([real.result.ok, real.result.qa], [true, false]);
  assert.equal(real.calls[0].body.qa, false);
  assert.equal(real.calls.filter((c) => c.url.includes('formspree.io')).length, 1);
  for (const over of [{ qa: true }, { name: '[QA] 상담 경로 점검' }]) {
    const qa = await send(over);
    assert.deepEqual([qa.result.ok, qa.result.qa], [true, true]);
    assert.equal(qa.calls.length, 1);
    assert.equal(qa.calls[0].body.qa, true);
  }
});

test('상담 접수: 입력 오류는 접수 한도를 쓰지 않고, 한도를 넘으면 CRM 을 부르지 않는다', async () => {
  const env = { CRM_INTAKE_KEY: 'k', RATE_DB: fakeD1() }; const ip = nextIp();
  const hit = (over) => consult({ request: post('https://varis.kr/api/consult-intake', consultBody(over), ip), env });
  const { calls } = await withFetch(crmOk, async () => {
    for (let i = 0; i < 25; i++) assert.equal((await hit({ phone: 'x' })).status, 400);
    for (let i = 0; i < 20; i++) assert.equal((await hit({ qa: true })).status, 200);
    const blocked = await hit({ qa: true }); const body = await blocked.json();
    assert.equal(blocked.status, 429); assert.equal(body.reason, 'rate_limited'); assert.ok(body.retry_after > 0);
  });
  assert.equal(calls.length, 20);
});

test('상담 접수: 제한 저장소가 죽어도 접수된다', async () => {
  const env = { CRM_INTAKE_KEY: 'k', RATE_DB: { prepare() { throw new Error('D1 down'); } } };
  const { result } = await withFetch(crmOk, () => consult({ request: post('https://varis.kr/api/consult-intake', consultBody(), nextIp()), env }));
  assert.equal(result.status, 200);
});

test('채팅 조회(GET)는 저장소에 쓰지 않고, 10분 연속 확인도 막지 않는다', async () => {
  const touched = [];
  const spy = (name) => new Proxy({}, { get: (_, key) => { touched.push(name + '.' + String(key)); return undefined; } });
  const env = { CRM_CHAT_KEY: 'k', CHAT_INTAKE_KEY: 'k', CRM_INTAKE_KEY: 'k', RATE_DB: spy('RATE_DB'), CHAT_SESSIONS: spy('CHAT_SESSIONS') };
  const ip = nextIp(); const id = crypto.randomUUID();
  const get = (sessionId) => chatSession({ request: new Request('https://varis.kr/api/chat/session?session_id=' + sessionId, { headers: { 'CF-Connecting-IP': ip } }), env });
  await withFetch(() => okJson({ ok: true, messages: [] }), async () => {
    assert.equal((await get('not-a-uuid')).status, 400);
    for (let i = 0; i < 240; i++) assert.notEqual((await get(id)).status, 429);
  });
  assert.deepEqual(touched, []);
});

test('채팅 상담 신청: 화면에서 고를 수 있는 과정은 모두 접수된다', async () => {
  const env = { CRM_INTAKE_KEY: 'k', RATE_DB: fakeD1() };
  const options = [...readFileSync(new URL('../index.html', import.meta.url), 'utf8').match(/<select id="f-course"[\s\S]*?<\/select>/)[0].matchAll(/<option>([^<]+)<\/option>/g)].map((m) => m[1]);
  assert.ok(options.length >= 7);
  // none 은 예전 위젯 파일을 캐시한 브라우저가 보내는 값이다.
  for (const course of [...options, '아직 모르겠어요', 'none']) {
    const { result, calls } = await withFetch(crmOk, () => chatLead({ request: post('https://varis.kr/api/chat/lead', { request_id: crypto.randomUUID(), chat_session_id: crypto.randomUUID(), qa: true, name: '홍길동', contact: '010-1234-5678', course, consent: 'yes' }, nextIp()), env }));
    assert.equal(result.status, 200, course);
    assert.match(calls[0].body.course_id, /^varis-/);
    assert.notEqual(calls[0].body.course_label, 'none');
  }
});

test('채팅 상담 신청: QA 표시와 이름을 모두 인식한다', async () => {
  const env = { CRM_CHAT_KEY: 'k', CHAT_INTAKE_KEY: 'k', CRM_INTAKE_KEY: 'k', RATE_DB: fakeD1() };
  const lead = (over) => withFetch(crmOk, () => chatLead({ request: post('https://varis.kr/api/chat/lead', { request_id: crypto.randomUUID(), chat_session_id: crypto.randomUUID(), name: '홍길동', contact: '010-1234-5678', course: 'none', consent: 'yes', ...over }, nextIp()), env }));
  for (const [over, expected] of [[{}, false], [{ qa: true }, true], [{ name: '[QA] 채팅 점검' }, true]]) {
    const { result, calls } = await lead(over);
    assert.equal(result.status, 200, JSON.stringify(await result.clone().json()));
    const crm = calls.find((c) => /\/api\/(crm|chat)\//.test(c.url));
    assert.equal(crm.body.qa, expected);
  }
});
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readKitEvents} from '../functions/_shared/kit-events.js';

const env = {BREVO_API_KEY:' mock-only '};
const messageId = '<m+A@example.test>';
const tag = 'kit-a8f50543-abb6-4afa-9cb3-a3d368c5fdad';
const day = '2027-01-01';
const byId = {messageId, day};
const byTag = {tag, day};
const row = (event, extra = {}) => ({
  event, messageId, tag, date:'2026-12-31T15:00:00Z', email:'test@example.test', ...extra
});
const expected = (reason, flags = {}) => ({
  complete:['observed','pending','no_events'].includes(reason), messageId,
  delivered:false, hard:false, soft:false, reason, ...flags
});
const full = Array(100).fill(row('delivered'));

// Never fall through to a live network call, including on unexpected pagination.
function mock(t, ...pages) {
  t.mock.method(Date, 'now', () => Date.parse('2027-01-03T01:00:00Z'));
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push({url:new URL(url), opts});
    if (!pages.length) throw Error('unexpected fetch');
    const page = pages.shift();
    if (page instanceof Error) throw page;
    return page instanceof Response ? page : Response.json({events:page});
  });
  return calls;
}

test('GET with encoded original ID, not a broader tag query; duplicate and unrelated events excluded', async t => {
  const calls = mock(t, [row('delivered'), row('delivered'),
    row('hardBounces', {messageId:'<m+a@example.test>'}), row('softBounces', {messageId:messageId + 'x'})]);
  assert.deepEqual(await readKitEvents(env, {...byId, tag}), expected('observed', {delivered:true}));
  assert.equal(calls.length, 1);
  const [{url, opts}] = calls;
  assert.equal(url.origin + url.pathname, 'https://api.brevo.com/v3/smtp/statistics/events');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    startDate:'2026-12-31', endDate:'2027-01-03', limit:'100', offset:'0', sort:'asc', messageId
  });
  assert.equal(opts.method, 'GET');
  assert.equal(opts.redirect, 'error');
  assert.equal(opts.headers['api-key'], 'mock-only');
  assert.equal(opts.body, undefined);
});

test('only explicit delivery counts; opens, proxy, clicks and other states stay pending', async t => {
  const events = ['requests','opened','loadedByProxy','clicks','deferred','spam','blocked',
    'invalid','error','unsubscribed','bounces','not_delivered'].map(event => row(event, {reason:'delivered'}));
  mock(t, events, [], [row('delivered', {messageId:'unrelated'})]);
  assert.deepEqual(await readKitEvents(env, byId), expected('pending'));
  assert.deepEqual(await readKitEvents(env, byId), expected('no_events'));
  assert.deepEqual(await readKitEvents(env, {...byId, tag}), expected('no_events'));
});

test('hard and soft bounce flags are independent, including a later retry after midnight', async t => {
  mock(t, [row('hardBounces'), row('hardBounces')], [row('softBounces')],
    [row('softBounces'), row('delivered', {date:'2027-01-02T16:00:00Z'})]);
  assert.deepEqual(await readKitEvents(env, byId), expected('observed', {hard:true}));
  assert.deepEqual(await readKitEvents(env, byId), expected('observed', {soft:true}));
  assert.deepEqual(await readKitEvents(env, byId), expected('observed', {soft:true, delivered:true}));
});

test('KST midnight included, earlier or future evidence ignored', async t => {
  mock(t, [row('delivered', {date:'2026-12-31T14:59:59Z'}), row('requests'),
    row('hardBounces', {date:'2027-01-03T01:00:01Z'})]);
  assert.deepEqual(await readKitEvents(env, byId), expected('pending'));
});

test('exact unique tag recovers only one ID; encoded array, plain and serialized response tags', async t => {
  const calls = mock(t, [row('requests'), row('delivered', {tag:JSON.stringify(['other', tag])}),
    row('hardBounces', {tag:tag + 'x', messageId:'other'})], [row('requests')], [], [row('opened', {tag:'unrelated'})]);
  assert.deepEqual(await readKitEvents(env, byTag), expected('observed', {delivered:true}));
  assert.deepEqual(await readKitEvents(env, byTag), expected('pending'));
  assert.deepEqual(await readKitEvents(env, byTag), expected('no_events', {messageId:null}));
  assert.deepEqual(await readKitEvents(env, byTag), expected('no_events', {messageId:null}));
  for (const {url} of calls) {
    assert.equal(url.searchParams.has('messageId'), false);
    assert.equal(url.searchParams.get('tags'), JSON.stringify([tag]));
  }
});

test('collisions across pages, unverifiable tags and multiple recipients fail closed', async t => {
  mock(t, full, [row('opened', {messageId:'other'})], [row('delivered', {tag:null})],
    [row('delivered'), row('softBounces', {email:'other@example.test'})]);
  assert.deepEqual(await readKitEvents(env, byTag), expected('ambiguous_tag', {messageId:null}));
  assert.deepEqual(await readKitEvents(env, byTag), expected('unverified_tag', {messageId:null}));
  assert.deepEqual(await readKitEvents(env, byId), expected('ambiguous_recipient'));
});

test('offset pagination; full last page or interruption never releases partial evidence', async t => {
  const calls = mock(t, full, [row('softBounces')], full, full, full, new Response(null, {status:429}));
  assert.deepEqual(await readKitEvents(env, byId), expected('observed', {delivered:true, soft:true}));
  assert.deepEqual(await readKitEvents(env, byTag), expected('page_limit', {messageId:null}));
  assert.deepEqual(await readKitEvents(env, byId), expected('rate_limited'));
  assert.deepEqual(calls.map(c => c.url.searchParams.get('offset')), ['0','100','0','100','0','100']);
});

test('network, HTTP and malformed response failures stay distinct and do not expose provider text', async t => {
  const cases = [
    [new Error('private'), 'network_error'], [new DOMException('private', 'AbortError'), 'timeout'],
    [new Response('private', {status:401}), 'provider_http_401'],
    [new Response('private', {status:503}), 'provider_http_503'],
    [new Response('{'), 'invalid_response'], [Response.json({}), 'invalid_response'],
    [[null], 'invalid_response'], [[row('delivered', {date:'bad'})], 'invalid_response'],
    [[row('delivered', {email:null})], 'invalid_response'], [[row('delivered', {messageId:''})], 'invalid_response']
  ];
  const calls = mock(t, ...cases.map(([response]) => response));
  for (const [, reason] of cases) assert.deepEqual(await readKitEvents(env, byId), expected(reason));
  assert.equal(calls.length, cases.length);
});

test('unconfigured requests, invalid selectors or unsupported dates make no network requests', async t => {
  const calls = mock(t);
  assert.deepEqual(await readKitEvents({}, byId), expected('missing_brevo_api_key'));
  assert.deepEqual(await readKitEvents(env, {day}), expected('missing_identifier', {messageId:null}));
  assert.deepEqual(await readKitEvents(env, {...byTag, messageId:'bad id'}), expected('invalid_message_id', {messageId:null}));
  for (const bad of ['2026-02-29','2027-01-04','2027-1-1',null]) {
    assert.deepEqual(await readKitEvents(env, {day:bad, messageId}), expected('invalid_day'));
  }
  assert.deepEqual(await readKitEvents(env, {day:'2026-01-01', messageId}), expected('date_range'));
  assert.equal(calls.length, 0);
});

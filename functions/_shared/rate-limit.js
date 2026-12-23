// 요청 제한.
//
// limitRequests    isolate 메모리만 쓴다. 폴링처럼 잦은 요청과 1차 거름용이다.
// limitSubmissions D1(RATE_DB)으로 센다. isolate 나 지역이 달라도 같은 값을 보고,
//                  한 문장 upsert 라 동시에 들어온 요청도 빠짐없이 더해진다.
//
// D1 이 없거나 느리거나 실패하면 isolate 메모리 판단만 쓴다. 제한 장치의 장애가
// 상담 접수를 막으면 안 되기 때문이다. Workers KV 는 쓰지 않는다. 무료 플랜의 쓰기
// 한도(하루 1,000건)를 원데이 신청 저장과 나눠 쓰고, 동시 요청을 정확히 세지 못한다.
export const WINDOW_MS = 10 * 60 * 1000;
const STORE_TIMEOUT_MS = 1500;
const LOCAL_MAX_KEYS = 5000;
const PURGE_RATE = 0.02;
const local = new Map();

const CREATE_SQL = 'CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, hits INTEGER NOT NULL) WITHOUT ROWID';
// 한도를 넘긴 뒤에는 WHERE 가 거짓이 되어 더 쓰지 않는다. 이때 RETURNING 은 행을 주지 않는다.
const HIT_SQL = 'INSERT INTO rate_limits (key, window_start, hits) VALUES (?1, ?2, 1) '
  + 'ON CONFLICT(key) DO UPDATE SET hits = CASE WHEN rate_limits.window_start = excluded.window_start THEN rate_limits.hits + 1 ELSE 1 END, window_start = excluded.window_start '
  + 'WHERE rate_limits.window_start <> excluded.window_start OR rate_limits.hits <= ?3 RETURNING hits';
const PURGE_SQL = 'DELETE FROM rate_limits WHERE window_start < ?1';

// IPv6 는 한 사용자가 /64 안에서 주소를 바꿀 수 있어 앞 4묶음만 쓴다.
export function clientKey(ip) {
  const value = String(ip || 'unknown').trim().toLowerCase().slice(0, 64);
  if (!value.includes(':')) return value || 'unknown';
  const [head, tail] = value.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const gap = value.includes('::') ? Math.max(0, 8 - left.length - right.length) : 0;
  const groups = left.concat(new Array(gap).fill('0'), right);
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '') || '0').join(':') + '::/64';
}

function windowOf(now) {
  const start = Math.floor(now / WINDOW_MS) * WINDOW_MS;
  return { start, retryAfter: Math.max(1, Math.ceil((start + WINDOW_MS - now) / 1000)) };
}

function hitLocal(key, start) {
  const entry = local.get(key);
  if (!entry && local.size >= LOCAL_MAX_KEYS) {
    for (const [k, v] of local) if (v.start !== start) local.delete(k);
    if (local.size >= LOCAL_MAX_KEYS) local.delete(local.keys().next().value);
  }
  const hits = entry && entry.start === start ? entry.hits + 1 : 1;
  local.set(key, { start, hits });
  return hits;
}

// 저장소에 IP 원문을 남기지 않는다.
async function storeKey(bucket, client) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(bucket + '|' + client));
  return bucket + ':' + Array.from(new Uint8Array(digest).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('rate_store_timeout')), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function hitStore(db, key, start, max) {
  const run = () => db.prepare(HIT_SQL).bind(key, start, max).first();
  let row;
  try {
    row = await run();
  } catch (error) {
    if (!/no such table/i.test(String((error && error.message) || error))) throw error;
    await db.prepare(CREATE_SQL).run();
    row = await run();
  }
  if (Math.random() < PURGE_RATE) await db.prepare(PURGE_SQL).bind(start - WINDOW_MS).run().catch(() => {});
  return row ? Number(row.hits) : max + 1;
}

export function limitRequests(bucket, ip, max, now = Date.now()) {
  const { start, retryAfter } = windowOf(now);
  return { allowed: hitLocal(bucket + '|' + clientKey(ip), start) <= max, retryAfter };
}

export async function limitSubmissions(env, bucket, ip, max, now = Date.now()) {
  const { start, retryAfter } = windowOf(now);
  const client = clientKey(ip);
  if (hitLocal('submit:' + bucket + '|' + client, start) > max) return { allowed: false, retryAfter, scope: 'isolate' };
  const db = env && env.RATE_DB;
  if (!db || typeof db.prepare !== 'function') return { allowed: true, retryAfter, scope: 'isolate' };
  try {
    const hits = await withTimeout(storeKey(bucket, client).then((key) => hitStore(db, key, start, max)), STORE_TIMEOUT_MS);
    return { allowed: hits <= max, retryAfter, scope: 'shared' };
  } catch (_) {
    return { allowed: true, retryAfter, scope: 'isolate' };
  }
}
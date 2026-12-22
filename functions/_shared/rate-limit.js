const WINDOW_MS = 10 * 60 * 1000;

function normalizedIp(ip) {
  return String(ip || 'unknown').slice(0, 128);
}

export async function checkRateLimit(env, bucket, ip, max) {
  const kv = env && env.CHAT_SESSIONS;
  if (!kv || typeof kv.get !== 'function' || typeof kv.put !== 'function') {
    return { allowed: false, unavailable: true };
  }

  const key = `__ratelimit:v1:${bucket}:${normalizedIp(ip)}`;
  const now = Date.now();
  try {
    const raw = await kv.get(key);
    const previous = raw ? JSON.parse(raw) : [];
    const timestamps = Array.isArray(previous)
      ? previous.filter((value) => Number.isFinite(value) && now - value < WINDOW_MS)
      : [];
    timestamps.push(now);
    await kv.put(key, JSON.stringify(timestamps), { expirationTtl: Math.ceil(WINDOW_MS / 1000) });

    const oldest = timestamps[0] || now;
    const retryAfter = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
    return { allowed: timestamps.length <= max, unavailable: false, retryAfter };
  } catch (_) {
    return { allowed: false, unavailable: true };
  }
}

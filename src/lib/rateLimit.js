// Best-effort limiter kept in server memory. Each serverless instance counts on
// its own, so this slows abuse and caps cost; it is not a hard global quota.
const buckets = new Map();
const MAX_BUCKETS = 5000;

export function allowRequest(key, { limit, windowMs }, now = Date.now()) {
  const bucket = buckets.get(key);
  if (bucket && bucket.until > now) {
    if (bucket.count >= limit) return false;
    bucket.count += 1;
    return true;
  }
  if (buckets.size >= MAX_BUCKETS) {
    for (const [id, entry] of buckets) if (entry.until <= now) buckets.delete(id);
    if (buckets.size >= MAX_BUCKETS) return false;
  }
  buckets.set(key, { until: now + windowMs, count: 1 });
  return true;
}

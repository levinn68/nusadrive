interface Bucket {
  timestamps: number[];
  lastSeen: number;
}

const MAX_BUCKETS = 1000;
const buckets = new Map<string, Bucket>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

function pruneBuckets(now: number, maxAgeMs: number): void {
  if (buckets.size <= MAX_BUCKETS) return;
  for (const [key, bucket] of buckets.entries()) {
    if (now - bucket.lastSeen > maxAgeMs) {
      buckets.delete(key);
    }
  }
  // If still over limit, drop oldest entries
  while (buckets.size > MAX_BUCKETS) {
    const firstKey = buckets.keys().next().value;
    if (!firstKey) break;
    buckets.delete(firstKey);
  }
}

/**
 * Bounded in-memory sliding-window rate limiter per client key.
 */
export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();
  pruneBuckets(now, windowMs);

  const cutoff = now - windowMs;
  const bucket = buckets.get(key) ?? { timestamps: [], lastSeen: now };
  bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
  bucket.lastSeen = now;

  if (bucket.timestamps.length >= maxRequests) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(key, bucket);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  bucket.timestamps.push(now);
  buckets.set(key, bucket);
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - bucket.timestamps.length),
    retryAfterSeconds: 0,
  };
}

export function getClientKey(request: Request, scope: string): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  return `${scope}:${forwarded || realIp || "local"}`;
}

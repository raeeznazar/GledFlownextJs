/**
 * In-memory fixed-window rate limiter, keyed by an arbitrary string (e.g. a user id).
 *
 * Per-process only: state resets on restart and is not shared across instances.
 * Swap for a shared store (e.g. Redis) before running more than one instance.
 */
export function createRateLimiter(options: { maxAttempts: number; windowMs: number }) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  function activeBucket(key: string, now: number) {
    const bucket = buckets.get(key);
    if (bucket && now >= bucket.resetAt) {
      buckets.delete(key);
      return undefined;
    }
    return bucket;
  }

  return {
    isLimited(key: string) {
      const bucket = activeBucket(key, Date.now());
      return (bucket?.count ?? 0) >= options.maxAttempts;
    },
    recordFailure(key: string) {
      const now = Date.now();
      const bucket = activeBucket(key, now);
      if (!bucket) {
        buckets.set(key, { count: 1, resetAt: now + options.windowMs });
        return;
      }
      bucket.count += 1;
    },
    reset(key: string) {
      buckets.delete(key);
    },
  };
}

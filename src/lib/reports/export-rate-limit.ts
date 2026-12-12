import { createRateLimiter } from '../auth/rate-limit';
import { readReportConfig } from '../common/config';

import { exportRateLimited } from './errors';

type TLimiter = ReturnType<typeof createRateLimiter>;

// Built lazily so the tunables are read from config once, at first use (per process).
let limiter: TLimiter | null = null;

/** RPT-02 renders are CPU heavy: count every download attempt per user and refuse a flood. */
export function assertExportAllowed(userId: string): void {
  if (!limiter) {
    const { exportMaxPerWindow, exportWindowMs } = readReportConfig();
    limiter = createRateLimiter({ maxAttempts: exportMaxPerWindow, windowMs: exportWindowMs });
  }
  if (limiter.isLimited(userId)) {
    throw exportRateLimited();
  }
  limiter.recordFailure(userId); // the helper's only counter: it records one attempt
}

/** Test hook: forget every counter and re-read the config on the next call. */
export function resetExportRateLimit(): void {
  limiter = null;
}

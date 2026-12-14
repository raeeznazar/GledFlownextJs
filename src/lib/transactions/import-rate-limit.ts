import { createRateLimiter } from '../auth/rate-limit';
import { readTransactionConfig } from '../common/config';
import { ApiError } from '../common/errors';

import { ErrorCode } from './constants';

type TLimiter = ReturnType<typeof createRateLimiter>;

// Built lazily so the tunables are read from config once, at first use (per process).
let limiter: TLimiter | null = null;

/** Parsing a workbook is CPU and memory heavy: count every upload (dry runs too) per user. */
export function assertImportAllowed(userId: string): void {
  if (!limiter) {
    const { importMaxPerWindow, importWindowMs } = readTransactionConfig();
    limiter = createRateLimiter({ maxAttempts: importMaxPerWindow, windowMs: importWindowMs });
  }
  if (limiter.isLimited(userId)) {
    throw new ApiError(429, ErrorCode.ImportRateLimited, 'Too many imports. Try again shortly.');
  }
  limiter.recordFailure(userId); // the helper's only counter: it records one attempt
}

/** Test hook: forget every counter and re-read the config on the next call. */
export function resetImportRateLimit(): void {
  limiter = null;
}

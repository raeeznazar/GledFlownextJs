import { CATALOG_READ_MAX_REQUESTS, CATALOG_READ_WINDOW_MS } from "@/lib/auth/constants";
import { createRateLimiter } from "@/lib/auth/rate-limit";

// Counts every PRM-01 / ROL-01 / ROL-02 call, keyed by the acting user.
export const catalogReadRateLimiter = createRateLimiter({
  maxAttempts: CATALOG_READ_MAX_REQUESTS,
  windowMs: CATALOG_READ_WINDOW_MS,
});

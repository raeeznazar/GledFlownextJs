import { USER_ADMIN_MAX_ATTEMPTS, USER_ADMIN_WINDOW_MS } from "@/lib/auth/constants";
import { createRateLimiter } from "@/lib/auth/rate-limit";

// Counts every credential-setting call (create user / reset password), keyed by the acting admin.
export const credentialSetRateLimiter = createRateLimiter({
  maxAttempts: USER_ADMIN_MAX_ATTEMPTS,
  windowMs: USER_ADMIN_WINDOW_MS,
});

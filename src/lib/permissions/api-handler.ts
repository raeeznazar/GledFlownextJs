import { unstable_rethrow } from "next/navigation";
import type { NextRequest, NextResponse } from "next/server";

import {
  INTERNAL_SERVER_ERROR_CODE,
  INTERNAL_SERVER_ERROR_MESSAGE,
  RATE_LIMITED_CODE,
  RATE_LIMITED_MESSAGE,
  USER_MANAGE_PERMISSION,
} from "@/lib/auth/constants";
import { requirePermission } from "@/lib/auth/require-permission";
import { logger } from "@/lib/logger";
import { catalogReadRateLimiter } from "@/lib/permissions/catalog-rate-limit";
import { newRequestId, apiFail } from "@/lib/permissions/api-response";

/**
 * Shared shell for the /api catalog and role reads: request id, `user:manage` guard,
 * rate limit, and a generic 500 that never exposes internal errors.
 */
export async function withApiHandler(
  req: NextRequest,
  label: string,
  handler: (requestId: string) => Promise<NextResponse>
): Promise<NextResponse> {
  const requestId = newRequestId();
  try {
    const auth = await requirePermission(req, USER_MANAGE_PERMISSION);
    if (!auth.ok) return apiFail(auth.message, auth.status, auth.code, requestId);

    if (catalogReadRateLimiter.isLimited(auth.user.id)) {
      return apiFail(RATE_LIMITED_MESSAGE, 429, RATE_LIMITED_CODE, requestId);
    }
    catalogReadRateLimiter.recordFailure(auth.user.id);

    return await handler(requestId);
  } catch (error) {
    // Next's own signals (e.g. "bail out of prerendering" at build time) are not failures.
    unstable_rethrow(error);
    logger.error(`${label} failed`, error);
    return apiFail(INTERNAL_SERVER_ERROR_MESSAGE, 500, INTERNAL_SERVER_ERROR_CODE, requestId);
  }
}

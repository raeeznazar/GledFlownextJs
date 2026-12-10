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
import { newRequestId, v1Fail } from "@/lib/permissions/v1-response";

/**
 * Shared shell for the /api/v1 catalog and role reads: request id, `user:manage` guard,
 * rate limit, and a generic 500 that never exposes internal errors.
 */
export async function withV1Handler(
  req: NextRequest,
  label: string,
  handler: (requestId: string) => Promise<NextResponse>
): Promise<NextResponse> {
  const requestId = newRequestId();
  try {
    const auth = await requirePermission(req, USER_MANAGE_PERMISSION);
    if (!auth.ok) return v1Fail(auth.message, auth.status, auth.code, requestId);

    if (catalogReadRateLimiter.isLimited(auth.user.id)) {
      return v1Fail(RATE_LIMITED_MESSAGE, 429, RATE_LIMITED_CODE, requestId);
    }
    catalogReadRateLimiter.recordFailure(auth.user.id);

    return await handler(requestId);
  } catch (error) {
    logger.error(`${label} failed`, error);
    return v1Fail(INTERNAL_SERVER_ERROR_MESSAGE, 500, INTERNAL_SERVER_ERROR_CODE, requestId);
  }
}

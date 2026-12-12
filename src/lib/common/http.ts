/**
 * Response envelope for the domain APIs: `{ success, data, meta: { requestId, ... } }`.
 * The older auth/users/roles routes use `@/lib/api-response` (`message` envelope) instead.
 */
import { unstable_rethrow } from 'next/navigation';
import { NextResponse, type NextRequest } from 'next/server';
import { randomUUID } from 'node:crypto';

import { loadCurrentUser } from '@/lib/auth/current-user';
import { authenticateRequest } from '@/lib/auth/require-auth';
import { logger } from '@/lib/logger';

import type { IAuditContext } from './audit.service';
import { FALLBACK_TIMEZONE } from './constants';
import { ApiError, CommonErrorCode, badRequest } from './errors';
import { sanitizeForwardedIp, sanitizePlatform } from './request-meta';

export interface IActor {
  readonly userId: string;
  readonly permissions: readonly string[];
  readonly timeZone: string;
}

export interface IRouteContext {
  readonly req: NextRequest;
  readonly requestId: string;
  readonly actor: IActor;
  readonly audit: IAuditContext;
}

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,64}$/;
const INTERNAL_MESSAGE = 'Something went wrong. Please try again.';

const newRequestId = (): string => `req_${randomUUID().replace(/-/g, '').slice(0, 12)}`;

const requestIdOf = (req: NextRequest): string => {
  const supplied = req.headers.get('x-request-id');
  return supplied && REQUEST_ID_PATTERN.test(supplied) ? supplied : newRequestId();
};

export function success(
  data: unknown,
  requestId: string,
  options: {
    status?: number;
    meta?: Record<string, unknown>;
    headers?: Record<string, string>;
  } = {},
): NextResponse {
  const body = { success: true, data, meta: { requestId, ...options.meta } };
  return NextResponse.json(body, {
    status: options.status ?? 200,
    headers: { 'X-Request-Id': requestId, ...options.headers },
  });
}

export function failure(error: unknown, requestId: string): NextResponse {
  if (error instanceof ApiError) {
    const body = {
      success: false,
      error: { code: error.code, message: error.message, details: error.details ?? [] },
      meta: { requestId },
    };
    return NextResponse.json(body, {
      status: error.status,
      headers: { 'X-Request-Id': requestId },
    });
  }
  // Raw database/runtime errors are logged with the request id and never returned.
  logger.error(`Unhandled transaction API error [${requestId}]`, error);
  const body = {
    success: false,
    error: { code: CommonErrorCode.InternalError, message: INTERNAL_MESSAGE, details: [] },
    meta: { requestId },
  };
  return NextResponse.json(body, { status: 500, headers: { 'X-Request-Id': requestId } });
}

export async function readJsonBody(req: NextRequest): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw badRequest('The request body must be valid JSON.');
  }
}

/**
 * Shared route shell: request id, authentication, "any of" permission check, actor/audit
 * context, and uniform error mapping. Authorization is permission-based, never role-based.
 */
export async function handleRoute(
  req: NextRequest,
  anyOfPermissions: readonly string[],
  handler: (context: IRouteContext) => Promise<NextResponse>,
): Promise<NextResponse> {
  const requestId = requestIdOf(req);
  try {
    const auth = await authenticateRequest(req);
    if (!auth.ok) {
      throw new ApiError(401, auth.code, auth.message);
    }
    const current = await loadCurrentUser(auth.userId, auth.sessionId);
    if (!current.ok) {
      throw new ApiError(current.status, current.code, current.message);
    }
    // An empty list means "any authenticated user" (e.g. GET /lookups).
    const isAllowed =
      anyOfPermissions.length === 0 ||
      anyOfPermissions.some(permission => current.permissions.includes(permission));
    if (!isAllowed) {
      // Required keys are logged server-side only; never disclosed to the client.
      logger.info(`Permission denied [${requestId}]`, {
        userId: current.user.id,
        required: anyOfPermissions.join(' | '),
      });
      throw new ApiError(
        403,
        CommonErrorCode.PermissionDenied,
        'You do not have permission to do this.',
      );
    }
    const actor: IActor = {
      userId: current.user.id,
      permissions: current.permissions,
      timeZone: current.business?.timezone ?? FALLBACK_TIMEZONE,
    };
    const audit: IAuditContext = {
      actorId: current.user.id,
      requestId,
      ip: sanitizeForwardedIp(req.headers.get('x-forwarded-for')),
      platform: sanitizePlatform(req.headers.get('x-client-platform')),
      userAgent: req.headers.get('user-agent'),
    };
    return await handler({ req, requestId, actor, audit });
  } catch (error: unknown) {
    // Next's own signals (e.g. "bail out of prerendering" at build time) are not failures.
    unstable_rethrow(error);
    return failure(error, requestId);
  }
}

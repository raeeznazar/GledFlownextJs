import { randomUUID } from "node:crypto";

import argon2 from "argon2";
import { or } from "@prisma/orm-postgres/orm-client";
import { NextRequest } from "next/server";
import { z } from "zod";

import { fail } from "@/lib/api-response";
import { logger } from "@/lib/logger";
import {
  INACTIVE_ACCOUNT_MESSAGE,
  INTERNAL_SERVER_ERROR_MESSAGE,
  INVALID_CREDENTIALS_MESSAGE,
  LOGIN_MAX_ATTEMPTS,
  LOGIN_SUCCESS_MESSAGE,
  LOGIN_WINDOW_MS,
  MISSING_ROLE_MESSAGE,
  RATE_LIMITED_CODE,
  RATE_LIMITED_MESSAGE,
  REFRESH_TOKEN_TTL_DAYS,
  REFRESH_TOKEN_TTL_DAYS_REMEMBER_ME,
} from "@/lib/auth/constants";
import { escapeForIlikeExactMatch } from "@/lib/auth/identifier";
import { resolveEffectivePermissionKeys } from "@/lib/auth/permissions";
import { createRateLimiter } from "@/lib/auth/rate-limit";
import { createAuthenticatedSessionResponse, getClientMetadata } from "@/lib/auth/session-response";
import { generateRefreshToken } from "@/lib/auth/session-token";
import { db } from "@/prisma/db";

const loginSchema = z.object({
  identifier: z.string().min(1, "Enter your email or username"),
  password: z.string().min(1, "Enter your password"),
  rememberMe: z.boolean().optional().default(false),
});

const loginRateLimiter = createRateLimiter({
  maxAttempts: LOGIN_MAX_ATTEMPTS,
  windowMs: LOGIN_WINDOW_MS,
});

export async function POST(req: NextRequest) {
  try {
    return await handleLogin(req);
  } catch (error) {
    // Never leak raw DB/runtime errors (connection failures, etc.) to the client.
    logger.error("Unhandled error in POST /api/auth/login", error);
    return fail(INTERNAL_SERVER_ERROR_MESSAGE, 500);
  }
}

async function handleLogin(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return fail("Validation failed", 422, parsed.error.flatten().fieldErrors);
  }

  const { identifier, password, rememberMe } = parsed.data;
  const { ipAddress, userAgent } = getClientMetadata(req);
  const rateLimitKey = `${ipAddress ?? "unknown"}:${identifier.trim().toLowerCase()}`;

  if (loginRateLimiter.isLimited(rateLimitKey)) {
    return fail(RATE_LIMITED_MESSAGE, 429, undefined, RATE_LIMITED_CODE);
  }

  const pattern = escapeForIlikeExactMatch(identifier);

  const user = await db.orm.public.User.where((u) => or(u.email.ilike(pattern), u.username.ilike(pattern)))
    .include("role", (role) => role.include("rolePermissions", (rp) => rp.include("permission")))
    .include("permissionOverrides", (po) => po.include("permission"))
    .first();

  if (!user) {
    loginRateLimiter.recordFailure(rateLimitKey);
    return fail(INVALID_CREDENTIALS_MESSAGE, 401);
  }

  const passwordValid = await argon2.verify(user.passwordHash, password);
  if (!passwordValid) {
    loginRateLimiter.recordFailure(rateLimitKey);
    return fail(INVALID_CREDENTIALS_MESSAGE, 401);
  }

  if (user.status !== "active") {
    loginRateLimiter.recordFailure(rateLimitKey);
    return fail(INACTIVE_ACCOUNT_MESSAGE, 403);
  }

  if (!user.role) {
    return fail(MISSING_ROLE_MESSAGE, 500);
  }

  loginRateLimiter.reset(rateLimitKey);

  const permissions = resolveEffectivePermissionKeys(
    user.role.rolePermissions,
    user.permissionOverrides,
    user.role.experience
  );

  const { secret: refreshSecret, tokenHash } = generateRefreshToken();
  const refreshTtlDays = rememberMe ? REFRESH_TOKEN_TTL_DAYS_REMEMBER_ME : REFRESH_TOKEN_TTL_DAYS;
  const refreshExpiresAt = new Date(Date.now() + refreshTtlDays * 24 * 60 * 60 * 1000);
  const loggedInAt = new Date();

  const session = await db.transaction(async (tx) => {
    const createdSession = await tx.orm.public.Session.create({
      userId: user.id,
      tokenHash,
      familyId: randomUUID(),
      expiresAt: refreshExpiresAt,
    });

    await tx.orm.public.User.where({ id: user.id }).update({ lastActiveAt: loggedInAt });

    await tx.orm.public.AuditLog.create({
      userId: user.id,
      action: "auth.login",
      ipAddress,
      userAgent,
    });

    return createdSession;
  });

  const business = await db.orm.public.BusinessSettings.first();

  return createAuthenticatedSessionResponse({
    user,
    role: user.role,
    permissions,
    business,
    sessionId: session.id,
    activeAt: loggedInAt,
    refreshSecret,
    refreshExpiresAt,
    message: LOGIN_SUCCESS_MESSAGE,
  });
}

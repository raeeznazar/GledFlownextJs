import { and } from "@prisma/orm-postgres/orm-client";
import { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api-response";
import {
  AUTH_TOKEN_INVALID_CODE,
  AUTH_TOKEN_INVALID_MESSAGE,
  CHANGE_PASSWORD_MAX_ATTEMPTS,
  CHANGE_PASSWORD_SUCCESS_MESSAGE,
  CHANGE_PASSWORD_WINDOW_MS,
  RATE_LIMITED_CODE,
  RATE_LIMITED_MESSAGE,
  VALIDATION_FAILED_CODE,
  VALIDATION_FAILED_MESSAGE,
} from "@/lib/auth/constants";
import { hashPassword, isPasswordPolicyValid, verifyPassword } from "@/lib/auth/password";
import { createRateLimiter } from "@/lib/auth/rate-limit";
import { authenticateRequest } from "@/lib/auth/require-auth";
import { getClientMetadata } from "@/lib/auth/session-response";
import { db } from "@/prisma/db";

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password"),
  newPassword: z.string().min(1, "Enter a new password"),
});

const changePasswordRateLimiter = createRateLimiter({
  maxAttempts: CHANGE_PASSWORD_MAX_ATTEMPTS,
  windowMs: CHANGE_PASSWORD_WINDOW_MS,
});

type TxResult =
  | { ok: true; passwordChangedAt: Date }
  | { ok: false; status: 401; message: string }
  | { ok: false; status: 422; errors: Record<string, string[]> };

// Changes the authenticated user's own password, revoking every other session.
export async function POST(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return fail(auth.message, auth.status, undefined, auth.code);
  }

  const body = await req.json().catch(() => null);
  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, parsed.error.flatten().fieldErrors, VALIDATION_FAILED_CODE);
  }

  const { currentPassword, newPassword } = parsed.data;
  const rateLimitKey = auth.userId;

  if (changePasswordRateLimiter.isLimited(rateLimitKey)) {
    return fail(RATE_LIMITED_MESSAGE, 429, undefined, RATE_LIMITED_CODE);
  }

  if (!isPasswordPolicyValid(newPassword)) {
    changePasswordRateLimiter.recordFailure(rateLimitKey);
    return fail(VALIDATION_FAILED_MESSAGE, 422, { newPassword: ["TOO_WEAK"] }, VALIDATION_FAILED_CODE);
  }

  if (newPassword === currentPassword) {
    changePasswordRateLimiter.recordFailure(rateLimitKey);
    return fail(VALIDATION_FAILED_MESSAGE, 422, { newPassword: ["SAME_AS_CURRENT"] }, VALIDATION_FAILED_CODE);
  }

  const { ipAddress, userAgent } = getClientMetadata(req);
  const newPasswordHash = await hashPassword(newPassword);

  const result = await db.transaction(async (tx): Promise<TxResult> => {
    const now = new Date();

    const session = await tx.orm.public.Session.where({ id: auth.sessionId }).forUpdate().first();
    if (!session || session.userId !== auth.userId || session.revokedAt || session.expiresAt <= now) {
      return { ok: false, status: 401, message: AUTH_TOKEN_INVALID_MESSAGE };
    }

    const user = await tx.orm.public.User.where({ id: auth.userId }).forUpdate().first();
    if (!user || user.status !== "active") {
      return { ok: false, status: 401, message: AUTH_TOKEN_INVALID_MESSAGE };
    }

    const currentPasswordValid = await verifyPassword(user.passwordHash, currentPassword);
    if (!currentPasswordValid) {
      return { ok: false, status: 422, errors: { currentPassword: ["INCORRECT"] } };
    }

    await tx.orm.public.User.where({ id: user.id }).update({
      passwordHash: newPasswordHash,
      mustChangePassword: false,
    });

    await tx.orm.public.Session.where((s) =>
      and(s.userId.eq(user.id), s.id.neq(auth.sessionId), s.revokedAt.isNull()),
    ).updateAll({ revokedAt: now });

    await tx.orm.public.AuditLog.create({
      userId: user.id,
      action: "auth.password_change",
      entityType: "session",
      entityId: auth.sessionId,
      ipAddress,
      userAgent,
    });

    return { ok: true, passwordChangedAt: now };
  });

  if (!result.ok) {
    if (result.status === 422) {
      changePasswordRateLimiter.recordFailure(rateLimitKey);
      return fail(VALIDATION_FAILED_MESSAGE, 422, result.errors, VALIDATION_FAILED_CODE);
    }
    return fail(result.message, result.status, undefined, AUTH_TOKEN_INVALID_CODE);
  }

  changePasswordRateLimiter.reset(rateLimitKey);

  return ok({ passwordChangedAt: result.passwordChangedAt.toISOString() }, CHANGE_PASSWORD_SUCCESS_MESSAGE);
}

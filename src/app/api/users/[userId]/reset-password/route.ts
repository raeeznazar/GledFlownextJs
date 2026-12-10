import { and } from "@prisma/orm-postgres/orm-client";
import { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api-response";
import {
  RATE_LIMITED_CODE,
  RATE_LIMITED_MESSAGE,
  RESOURCE_NOT_FOUND_CODE,
  RESOURCE_NOT_FOUND_MESSAGE,
  USER_PASSWORD_RESET_MESSAGE,
  USER_USE_CHANGE_PASSWORD_CODE,
  USER_USE_CHANGE_PASSWORD_MESSAGE,
  VALIDATION_FAILED_CODE,
  USER_MANAGE_PERMISSION,
  VALIDATION_FAILED_MESSAGE,
} from "@/lib/auth/constants";
import { hashPassword, isPasswordPolicyValid } from "@/lib/auth/password";
import { requirePermission } from "@/lib/auth/require-permission";
import { getClientMetadata } from "@/lib/auth/session-response";
import { credentialSetRateLimiter } from "@/lib/users/admin-rate-limit";
import { userIdSchema, type UserRouteParams } from "@/lib/users/schemas";
import { db } from "@/prisma/db";

const resetPasswordSchema = z.object({
  temporaryPassword: z.string().min(1, "REQUIRED"),
});

// USR-07 — Admin sets a temporary password for another user; forces a change at next login.
export async function POST(req: NextRequest, { params }: { params: UserRouteParams }) {
  const auth = await requirePermission(req, USER_MANAGE_PERMISSION);
  if (!auth.ok) {
    return fail(auth.message, auth.status, undefined, auth.code);
  }

  if (credentialSetRateLimiter.isLimited(auth.user.id)) {
    return fail(RATE_LIMITED_MESSAGE, 429, undefined, RATE_LIMITED_CODE);
  }
  credentialSetRateLimiter.recordFailure(auth.user.id);

  const { userId } = await params;
  const idParsed = userIdSchema.safeParse(userId);
  if (!idParsed.success) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, { userId: ["INVALID_FORMAT"] }, VALIDATION_FAILED_CODE);
  }

  const body = await req.json().catch(() => null);
  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, parsed.error.flatten().fieldErrors, VALIDATION_FAILED_CODE);
  }

  const target = await db.orm.public.User.where({ id: userId }).first();
  if (!target) {
    return fail(RESOURCE_NOT_FOUND_MESSAGE, 404, undefined, RESOURCE_NOT_FOUND_CODE);
  }

  if (userId === auth.user.id) {
    return fail(USER_USE_CHANGE_PASSWORD_MESSAGE, 409, undefined, USER_USE_CHANGE_PASSWORD_CODE);
  }

  if (!isPasswordPolicyValid(parsed.data.temporaryPassword)) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, { temporaryPassword: ["TOO_WEAK"] }, VALIDATION_FAILED_CODE);
  }

  const passwordHash = await hashPassword(parsed.data.temporaryPassword);
  const { ipAddress, userAgent } = getClientMetadata(req);

  await db.transaction(async (tx) => {
    const now = new Date();

    await tx.orm.public.User.where({ id: userId }).update({
      passwordHash,
      mustChangePassword: true,
    });

    await tx.orm.public.Session.where((s) => and(s.userId.eq(userId), s.revokedAt.isNull())).updateAll({
      revokedAt: now,
    });

    await tx.orm.public.AuditLog.create({
      userId: auth.user.id,
      action: "user.reset_password",
      entityType: "user",
      entityId: userId,
      ipAddress,
      userAgent,
    });
  });

  return ok({ mustChangePassword: true }, USER_PASSWORD_RESET_MESSAGE);
}

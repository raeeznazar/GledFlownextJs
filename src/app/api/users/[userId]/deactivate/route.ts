import { and } from "@prisma/orm-postgres/orm-client";
import { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api-response";
import {
  RESOURCE_NOT_FOUND_CODE,
  RESOURCE_NOT_FOUND_MESSAGE,
  USER_ALREADY_INACTIVE_CODE,
  USER_ALREADY_INACTIVE_MESSAGE,
  USER_CANNOT_DEACTIVATE_SELF_CODE,
  USER_CANNOT_DEACTIVATE_SELF_MESSAGE,
  USER_DEACTIVATED_MESSAGE,
  USER_LAST_ADMIN_CODE,
  USER_LAST_ADMIN_MESSAGE,
  VALIDATION_FAILED_CODE,
  USER_MANAGE_PERMISSION,
  VALIDATION_FAILED_MESSAGE,
} from "@/lib/auth/constants";
import { requirePermission } from "@/lib/auth/require-permission";
import { getClientMetadata } from "@/lib/auth/session-response";
import { isLastActiveHolderOfPermission } from "@/lib/users/admin-guard";
import { loadUserDetailResponse } from "@/lib/users/user-detail";
import { userIdSchema, type UserRouteParams } from "@/lib/users/schemas";
import { db } from "@/prisma/db";

const deactivateSchema = z.object({
  reason: z.string().trim().max(500, "TOO_LONG").optional(),
});

// USR-05 — Deactivate a staff account (never deletes it); revokes all sessions.
export async function POST(req: NextRequest, { params }: { params: UserRouteParams }) {
  const auth = await requirePermission(req, USER_MANAGE_PERMISSION);
  if (!auth.ok) {
    return fail(auth.message, auth.status, undefined, auth.code);
  }

  const { userId } = await params;
  const idParsed = userIdSchema.safeParse(userId);
  if (!idParsed.success) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, { userId: ["INVALID_FORMAT"] }, VALIDATION_FAILED_CODE);
  }

  const body = await req.json().catch(() => ({}));
  const parsed = deactivateSchema.safeParse(body ?? {});
  if (!parsed.success) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, parsed.error.flatten().fieldErrors, VALIDATION_FAILED_CODE);
  }

  const target = await db.orm.public.User.where({ id: userId }).first();
  if (!target) {
    return fail(RESOURCE_NOT_FOUND_MESSAGE, 404, undefined, RESOURCE_NOT_FOUND_CODE);
  }

  if (userId === auth.user.id) {
    return fail(USER_CANNOT_DEACTIVATE_SELF_MESSAGE, 409, undefined, USER_CANNOT_DEACTIVATE_SELF_CODE);
  }
  if (target.status === "inactive") {
    return fail(USER_ALREADY_INACTIVE_MESSAGE, 409, undefined, USER_ALREADY_INACTIVE_CODE);
  }

  const isLastAdmin = await isLastActiveHolderOfPermission(db.orm, USER_MANAGE_PERMISSION, userId);
  if (isLastAdmin) {
    return fail(USER_LAST_ADMIN_MESSAGE, 409, undefined, USER_LAST_ADMIN_CODE);
  }

  const reason = parsed.data.reason ?? null;
  const { ipAddress, userAgent } = getClientMetadata(req);

  await db.transaction(async (tx) => {
    const now = new Date();

    await tx.orm.public.User.where({ id: userId }).update({
      status: "inactive",
      deactivatedAt: now,
      deactivatedById: auth.user.id,
      deactivationReason: reason,
    });

    await tx.orm.public.Session.where((s) => and(s.userId.eq(userId), s.revokedAt.isNull())).updateAll({
      revokedAt: now,
    });

    await tx.orm.public.AuditLog.create({
      userId: auth.user.id,
      action: "user.deactivate",
      entityType: "user",
      entityId: userId,
      metadata: { reason },
      ipAddress,
      userAgent,
    });
  });

  const userDetail = await loadUserDetailResponse(userId);
  if (!userDetail) {
    return fail(RESOURCE_NOT_FOUND_MESSAGE, 404, undefined, RESOURCE_NOT_FOUND_CODE);
  }

  return ok(userDetail, USER_DEACTIVATED_MESSAGE);
}

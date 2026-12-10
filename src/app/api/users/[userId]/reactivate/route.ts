import { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api-response";
import {
  RESOURCE_NOT_FOUND_CODE,
  RESOURCE_NOT_FOUND_MESSAGE,
  ROLE_INACTIVE_CODE,
  ROLE_INACTIVE_MESSAGE,
  USER_ALREADY_ACTIVE_CODE,
  USER_ALREADY_ACTIVE_MESSAGE,
  USER_REACTIVATED_MESSAGE,
  VALIDATION_FAILED_CODE,
  USER_MANAGE_PERMISSION,
  VALIDATION_FAILED_MESSAGE,
} from "@/lib/auth/constants";
import { requirePermission } from "@/lib/auth/require-permission";
import { getClientMetadata } from "@/lib/auth/session-response";
import { loadUserDetailResponse } from "@/lib/users/user-detail";
import { userIdSchema, type UserRouteParams } from "@/lib/users/schemas";
import { db } from "@/prisma/db";

// USR-06 — Reactivate a previously deactivated staff account. Does not restore sessions.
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

  const target = await db.orm.public.User.where({ id: userId }).include("role").first();
  if (!target) {
    return fail(RESOURCE_NOT_FOUND_MESSAGE, 404, undefined, RESOURCE_NOT_FOUND_CODE);
  }
  if (target.status === "active") {
    return fail(USER_ALREADY_ACTIVE_MESSAGE, 409, undefined, USER_ALREADY_ACTIVE_CODE);
  }
  if (!target.role || target.role.status !== "active") {
    return fail(ROLE_INACTIVE_MESSAGE, 422, undefined, ROLE_INACTIVE_CODE);
  }

  const { ipAddress, userAgent } = getClientMetadata(req);

  await db.transaction(async (tx) => {
    await tx.orm.public.User.where({ id: userId }).update({
      status: "active",
      deactivatedAt: null,
      deactivatedById: null,
      deactivationReason: null,
    });

    await tx.orm.public.AuditLog.create({
      userId: auth.user.id,
      action: "user.reactivate",
      entityType: "user",
      entityId: userId,
      ipAddress,
      userAgent,
    });
  });

  const userDetail = await loadUserDetailResponse(userId);
  if (!userDetail) {
    return fail(RESOURCE_NOT_FOUND_MESSAGE, 404, undefined, RESOURCE_NOT_FOUND_CODE);
  }

  return ok(userDetail, USER_REACTIVATED_MESSAGE);
}

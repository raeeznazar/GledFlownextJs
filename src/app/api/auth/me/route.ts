import { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api-response";
import {
  AUTH_TOKEN_INVALID_CODE,
  AUTH_TOKEN_INVALID_MESSAGE,
  CURRENT_USER_SUCCESS_MESSAGE,
  PROFILE_UPDATE_SUCCESS_MESSAGE,
  VALIDATION_FAILED_CODE,
  VALIDATION_FAILED_MESSAGE,
} from "@/lib/auth/constants";
import { loadCurrentUser } from "@/lib/auth/current-user";
import { mapCurrentUserToResponse } from "@/lib/auth/me-response";
import { authenticateRequest } from "@/lib/auth/require-auth";
import { getClientMetadata } from "@/lib/auth/session-response";
import { db } from "@/prisma/db";

// name's max length mirrors the users.name column (varchar(160)); phone has no
// project-wide format policy yet (see final report), so only light trimming applies.
const updateProfileSchema = z.strictObject({
  name: z.string().trim().min(1, "Name is required").max(160, "Name is too long").optional(),
  phone: z.string().trim().min(7, "Enter a valid phone number").nullable().optional(),
});

// Returns the authenticated user's profile, role, effective permissions, and business context.
export async function GET(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return fail(auth.message, auth.status, undefined, auth.code);
  }

  const current = await loadCurrentUser(auth.userId, auth.sessionId);
  if (!current.ok) {
    return fail(current.message, current.status, undefined, current.code);
  }

  const data = mapCurrentUserToResponse(current);
  const response = ok(data, CURRENT_USER_SUCCESS_MESSAGE);
  response.headers.set("X-Permissions-Version", String(current.user.permissionsVersion));

  return response;
}

// Updates the authenticated user's own name and/or phone number.
export async function PATCH(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return fail(auth.message, auth.status, undefined, auth.code);
  }

  const body = await req.json().catch(() => null);
  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    const flat = parsed.error.flatten();
    const errors: Record<string, string[]> = { ...flat.fieldErrors };
    if (flat.formErrors.length > 0) {
      errors.body = flat.formErrors;
    }
    return fail(VALIDATION_FAILED_MESSAGE, 422, errors, VALIDATION_FAILED_CODE);
  }

  const fields = Object.keys(parsed.data) as Array<keyof typeof parsed.data>;
  if (fields.length === 0) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, { body: ["AT_LEAST_ONE_FIELD_REQUIRED"] }, VALIDATION_FAILED_CODE);
  }

  const { ipAddress, userAgent } = getClientMetadata(req);

  const result = await db.transaction(async (tx) => {
    const now = new Date();

    // Mirrors the session + active-user check every other authenticated, mutating
    // route in this project uses (see session-guard.ts / current-user.ts): a missing
    // session, a revoked one, or an inactive/missing user all collapse to the same
    // 401 AUTH_TOKEN_INVALID, not a separate 403/404.
    const session = await tx.orm.public.Session.where({ id: auth.sessionId }).first();
    if (!session || session.userId !== auth.userId || session.revokedAt || session.expiresAt <= now) {
      return { ok: false as const };
    }

    const user = await tx.orm.public.User.where({ id: auth.userId }).forUpdate().first();
    if (!user || user.status !== "active") {
      return { ok: false as const };
    }

    const updated = await tx.orm.public.User.where({ id: user.id }).update(parsed.data);
    if (!updated) {
      return { ok: false as const };
    }

    await tx.orm.public.AuditLog.create({
      userId: auth.userId,
      action: "auth.profile_update",
      entityType: "user",
      entityId: user.id,
      metadata: { fields },
      ipAddress,
      userAgent,
    });

    return { ok: true as const, user: updated };
  });

  if (!result.ok) {
    return fail(AUTH_TOKEN_INVALID_MESSAGE, 401, undefined, AUTH_TOKEN_INVALID_CODE);
  }

  const { user } = result;
  return ok(
    {
      id: user.id,
      name: user.name,
      email: user.email,
      username: user.username,
      phone: user.phone,
      status: user.status,
    },
    PROFILE_UPDATE_SUCCESS_MESSAGE,
  );
}

import { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api-response";
import {
  RESOURCE_NOT_FOUND_CODE,
  RESOURCE_NOT_FOUND_MESSAGE,
  USER_CANNOT_CHANGE_OWN_ROLE_CODE,
  USER_CANNOT_CHANGE_OWN_ROLE_MESSAGE,
  USER_CANNOT_DELETE_SELF_CODE,
  USER_CANNOT_DELETE_SELF_MESSAGE,
  USER_DELETED_MESSAGE,
  USER_IN_USE_CODE,
  USER_IN_USE_MESSAGE,
  USER_EMAIL_TAKEN_CODE,
  USER_EMAIL_TAKEN_MESSAGE,
  USER_FETCHED_MESSAGE,
  USER_LAST_ADMIN_CODE,
  USER_LAST_ADMIN_MESSAGE,
  USER_MANAGE_PERMISSION,
  USER_UPDATED_MESSAGE,
  USER_USERNAME_TAKEN_CODE,
  USER_USERNAME_TAKEN_MESSAGE,
  VALIDATION_FAILED_CODE,
  VALIDATION_FAILED_MESSAGE,
} from "@/lib/auth/constants";
import { escapeForIlikeExactMatch } from "@/lib/auth/identifier";
import { resolveEffectivePermissionKeys } from "@/lib/auth/permissions";
import { isForeignKeyViolation } from "@/lib/common/db-helpers";
import { ApiError } from "@/lib/common/errors";
import { requirePermission } from "@/lib/auth/require-permission";
import { getClientMetadata } from "@/lib/auth/session-response";
import { isLastActiveHolderOfPermission, lockPermissionHolders } from "@/lib/users/admin-guard";
import { normalizePhoneToE164 } from "@/lib/users/phone";
import {
  emailFieldSchema,
  hasLoginIdentifier,
  LOGIN_IDENTIFIER_REQUIRED_ERRORS,
  USER_NAME_MAX_LENGTH,
  userIdSchema,
  usernameFieldSchema,
  type UserRouteParams,
} from "@/lib/users/schemas";
import { detectUniqueViolation } from "@/lib/users/unique-violation";
import { loadUserDetailResponse } from "@/lib/users/user-detail";
import { db } from "@/prisma/db";

function fetchRoleWithPermissions(roleId: string) {
  return db.orm.public.Role.where({ id: roleId })
    .include("rolePermissions", (rp) => rp.include("permission"))
    .first();
}

// USR-03 — Staff detail (also feeds the deactivate confirmation screen).
export async function GET(req: NextRequest, { params }: { params: UserRouteParams }) {
  const auth = await requirePermission(req, USER_MANAGE_PERMISSION);
  if (!auth.ok) {
    return fail(auth.message, auth.status, undefined, auth.code);
  }

  const { userId } = await params;
  const idParsed = userIdSchema.safeParse(userId);
  if (!idParsed.success) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, { userId: ["INVALID_FORMAT"] }, VALIDATION_FAILED_CODE);
  }

  const userDetail = await loadUserDetailResponse(userId);
  if (!userDetail) {
    return fail(RESOURCE_NOT_FOUND_MESSAGE, 404, undefined, RESOURCE_NOT_FOUND_CODE);
  }

  return ok(userDetail, USER_FETCHED_MESSAGE);
}

const updateUserSchema = z.strictObject({
  name: z.string().trim().min(2, "TOO_SHORT").max(USER_NAME_MAX_LENGTH, "TOO_LONG").optional(),
  email: emailFieldSchema.nullable().optional(),
  username: usernameFieldSchema.nullable().optional(),
  phone: z.string().trim().nullable().optional(),
  roleId: z.uuid("INVALID_FORMAT").optional(),
});

interface ProfileUpdate {
  name?: string;
  email?: string | null;
  username?: string | null;
  phone?: string | null;
}

// USR-04 — Admin edits staff name, contact, login credentials, or role.
export async function PATCH(req: NextRequest, { params }: { params: UserRouteParams }) {
  const auth = await requirePermission(req, USER_MANAGE_PERMISSION);
  if (!auth.ok) {
    return fail(auth.message, auth.status, undefined, auth.code);
  }

  const { userId } = await params;
  const idParsed = userIdSchema.safeParse(userId);
  if (!idParsed.success) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, { userId: ["INVALID_FORMAT"] }, VALIDATION_FAILED_CODE);
  }

  const body = await req.json().catch(() => null);
  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, parsed.error.flatten().fieldErrors, VALIDATION_FAILED_CODE);
  }
  const changes = parsed.data;
  if (Object.keys(changes).length === 0) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, { body: ["AT_LEAST_ONE_FIELD_REQUIRED"] }, VALIDATION_FAILED_CODE);
  }

  const target = await db.orm.public.User.where({ id: userId }).first();
  if (!target) {
    return fail(RESOURCE_NOT_FOUND_MESSAGE, 404, undefined, RESOURCE_NOT_FOUND_CODE);
  }

  const fieldErrors: Record<string, string[]> = {};

  const nextEmail = "email" in changes ? (changes.email ?? null) : target.email;
  const nextUsername = "username" in changes ? (changes.username ?? null) : target.username;
  if (!hasLoginIdentifier(nextEmail, nextUsername)) {
    Object.assign(fieldErrors, LOGIN_IDENTIFIER_REQUIRED_ERRORS);
  }

  let normalizedPhone: string | null = null;
  if ("phone" in changes && changes.phone) {
    normalizedPhone = normalizePhoneToE164(changes.phone);
    if (!normalizedPhone) fieldErrors.phone = ["INVALID_FORMAT"];
  }

  if (Object.keys(fieldErrors).length > 0) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, fieldErrors, VALIDATION_FAILED_CODE);
  }

  if (changes.email) {
    const requestedEmail = changes.email;
    const existing = await db.orm.public.User.where((u) =>
      u.email.ilike(escapeForIlikeExactMatch(requestedEmail))
    ).first();
    if (existing && existing.id !== userId) {
      return fail(USER_EMAIL_TAKEN_MESSAGE, 409, undefined, USER_EMAIL_TAKEN_CODE);
    }
  }
  if (changes.username) {
    const requestedUsername = changes.username;
    const existing = await db.orm.public.User.where((u) =>
      u.username.ilike(escapeForIlikeExactMatch(requestedUsername))
    ).first();
    if (existing && existing.id !== userId) {
      return fail(USER_USERNAME_TAKEN_MESSAGE, 409, undefined, USER_USERNAME_TAKEN_CODE);
    }
  }

  const roleChanging = Boolean(changes.roleId) && changes.roleId !== target.roleId;
  let newRole: Awaited<ReturnType<typeof fetchRoleWithPermissions>> = null;

  if (roleChanging && changes.roleId) {
    if (userId === auth.user.id) {
      return fail(USER_CANNOT_CHANGE_OWN_ROLE_MESSAGE, 409, undefined, USER_CANNOT_CHANGE_OWN_ROLE_CODE);
    }

    const role = await fetchRoleWithPermissions(changes.roleId);
    if (!role) {
      return fail(VALIDATION_FAILED_MESSAGE, 422, { roleId: ["NOT_FOUND"] }, VALIDATION_FAILED_CODE);
    }
    if (role.status !== "active") {
      return fail(VALIDATION_FAILED_MESSAGE, 422, { roleId: ["INACTIVE"] }, VALIDATION_FAILED_CODE);
    }

    const newRoleDefaults = resolveEffectivePermissionKeys(role.rolePermissions, [], role.experience);
    if (!newRoleDefaults.includes(USER_MANAGE_PERMISSION)) {
      const isLastAdmin = await isLastActiveHolderOfPermission(db.orm, USER_MANAGE_PERMISSION, userId);
      if (isLastAdmin) {
        return fail(USER_LAST_ADMIN_MESSAGE, 409, undefined, USER_LAST_ADMIN_CODE);
      }
    }

    newRole = role;
  }

  const changedFields: string[] = [];
  const profileUpdate: ProfileUpdate = {};
  if (changes.name !== undefined) {
    profileUpdate.name = changes.name;
    changedFields.push("name");
  }
  if ("email" in changes) {
    profileUpdate.email = changes.email ?? null;
    changedFields.push("email");
  }
  if ("username" in changes) {
    profileUpdate.username = changes.username ?? null;
    changedFields.push("username");
  }
  if ("phone" in changes) {
    profileUpdate.phone = changes.phone ? normalizedPhone : null;
    changedFields.push("phone");
  }

  const { ipAddress, userAgent } = getClientMetadata(req);

  try {
    await db.transaction(async (tx) => {
      if (changedFields.length > 0) {
        await tx.orm.public.User.where({ id: userId }).update(profileUpdate);
        await tx.orm.public.AuditLog.create({
          userId: auth.user.id,
          action: "user.profile_update",
          entityType: "user",
          entityId: userId,
          metadata: { fields: changedFields },
          ipAddress,
          userAgent,
        });
      }

      if (newRole) {
        const locked = await tx.orm.public.User.where({ id: userId }).forUpdate().first();
        if (!locked) return;

        await tx.orm.public.UserPermissionOverride.where({ userId }).deleteAll();
        await tx.orm.public.User.where({ id: userId }).update({
          roleId: newRole.id,
          permissionsVersion: locked.permissionsVersion + 1,
        });
        await tx.orm.public.AuditLog.create({
          userId: auth.user.id,
          action: "user.role_change",
          entityType: "user",
          entityId: userId,
          metadata: { oldRoleId: target.roleId, newRoleId: newRole.id },
          ipAddress,
          userAgent,
        });
      }
    });
  } catch (error) {
    const violation = detectUniqueViolation(error);
    if (violation === "email") return fail(USER_EMAIL_TAKEN_MESSAGE, 409, undefined, USER_EMAIL_TAKEN_CODE);
    if (violation === "username") return fail(USER_USERNAME_TAKEN_MESSAGE, 409, undefined, USER_USERNAME_TAKEN_CODE);
    throw error;
  }

  const userDetail = await loadUserDetailResponse(userId);
  if (!userDetail) {
    return fail(RESOURCE_NOT_FOUND_MESSAGE, 404, undefined, RESOURCE_NOT_FOUND_CODE);
  }

  return ok(userDetail, USER_UPDATED_MESSAGE);
}

/** Thrown inside the delete transaction to abort it with a specific 409 response. */
class UserDeleteRefused extends ApiError {}

// USR-08 — Permanent delete (admin). Refused for yourself, the last administrator, and any
// account that has recorded activity (transactions, day closings): deactivate those instead.
export async function DELETE(req: NextRequest, { params }: { params: UserRouteParams }) {
  const auth = await requirePermission(req, USER_MANAGE_PERMISSION);
  if (!auth.ok) {
    return fail(auth.message, auth.status, undefined, auth.code);
  }

  const { userId } = await params;
  const idParsed = userIdSchema.safeParse(userId);
  if (!idParsed.success) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, { userId: ["INVALID_FORMAT"] }, VALIDATION_FAILED_CODE);
  }

  const target = await db.orm.public.User.where({ id: userId }).first();
  if (!target) {
    return fail(RESOURCE_NOT_FOUND_MESSAGE, 404, undefined, RESOURCE_NOT_FOUND_CODE);
  }
  if (userId === auth.user.id) {
    return fail(USER_CANNOT_DELETE_SELF_MESSAGE, 409, undefined, USER_CANNOT_DELETE_SELF_CODE);
  }

  const { ipAddress, userAgent } = getClientMetadata(req);
  try {
    await db.transaction(async (tx) => {
      // The last-admin check must run under the lock: two admins deleting each other
      // concurrently would otherwise both pass it and leave nobody with user:manage.
      await lockPermissionHolders(tx, USER_MANAGE_PERMISSION);
      if (await isLastActiveHolderOfPermission(tx.orm, USER_MANAGE_PERMISSION, userId)) {
        throw new UserDeleteRefused(409, USER_LAST_ADMIN_CODE, USER_LAST_ADMIN_MESSAGE);
      }
      const recorded =
        (await tx.orm.public.Transaction.where({ recordedById: userId }).first()) ??
        (await tx.orm.public.Transaction.where({ updatedById: userId }).first()) ??
        (await tx.orm.public.Transaction.where({ cancelledById: userId }).first()) ??
        (await tx.orm.public.DayClosing.where({ closedById: userId }).first());
      if (recorded) {
        throw new UserDeleteRefused(409, USER_IN_USE_CODE, USER_IN_USE_MESSAGE);
      }
      // Sessions, permission overrides, devices and notifications go with the user (cascade);
      // audit rows about the user keep their text and lose only the user link.
      await tx.orm.public.User.where({ id: userId }).delete();
      await tx.orm.public.AuditLog.create({
        userId: auth.user.id,
        action: "user.deleted",
        entityType: "user",
        entityId: userId,
        metadata: { name: target.name },
        ipAddress,
        userAgent,
      });
    });
  } catch (error) {
    // A record created after the check (FK RESTRICT) is the same conflict.
    if (error instanceof UserDeleteRefused) {
      return fail(error.message, 409, undefined, error.code);
    }
    if (isForeignKeyViolation(error)) {
      return fail(USER_IN_USE_MESSAGE, 409, undefined, USER_IN_USE_CODE);
    }
    throw error;
  }

  return ok({ id: userId, name: target.name }, USER_DELETED_MESSAGE);
}

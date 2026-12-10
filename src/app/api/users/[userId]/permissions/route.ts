import { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api-response";
import {
  PERMISSIONS_VERSION_CONFLICT_CODE,
  PERMISSIONS_VERSION_CONFLICT_MESSAGE,
  PERMISSION_NOT_ALLOWED_FOR_EXPERIENCE_MESSAGE,
  PERMISSION_UNKNOWN_MESSAGE,
  RESOURCE_NOT_FOUND_CODE,
  RESOURCE_NOT_FOUND_MESSAGE,
  USER_LAST_ADMIN_CODE,
  USER_LAST_ADMIN_MESSAGE,
  USER_PERMISSIONS_FETCHED_MESSAGE,
  USER_PERMISSIONS_UPDATED_MESSAGE,
  VALIDATION_FAILED_CODE,
  USER_MANAGE_PERMISSION,
  VALIDATION_FAILED_MESSAGE,
} from "@/lib/auth/constants";
import { resolveEffectivePermissionKeys } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/require-permission";
import { getClientMetadata } from "@/lib/auth/session-response";
import { isLastActiveHolderOfPermission } from "@/lib/users/admin-guard";
import { computeOverrides, loadPermissionCatalog, resolveDesiredPermissions } from "@/lib/users/permission-catalog";
import { permissionKeysSchema, userIdSchema, type UserRouteParams } from "@/lib/users/schemas";
import { db } from "@/prisma/db";


function fetchUserWithPermissionContext(userId: string) {
  return db.orm.public.User.where({ id: userId })
    .include("role", (role) => role.include("rolePermissions", (rp) => rp.include("permission")))
    .include("permissionOverrides", (po) => po.include("permission"))
    .first();
}

function mapPermissionsResponse(params: {
  role: { id: string; name: string; experience: "operations" | "intelligence" };
  roleDefaultKeys: string[];
  effectiveKeys: string[];
  permissionsVersion: number;
}) {
  const { role, roleDefaultKeys, effectiveKeys, permissionsVersion } = params;
  const overrides = computeOverrides(roleDefaultKeys, effectiveKeys);

  return {
    role: { id: role.id, name: role.name, experience: role.experience },
    effective: effectiveKeys,
    overrides,
    permissionsVersion,
  };
}

// USR-08 — Effective permissions + where each comes from (role vs. override).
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

  const user = await fetchUserWithPermissionContext(userId);
  if (!user || !user.role) {
    return fail(RESOURCE_NOT_FOUND_MESSAGE, 404, undefined, RESOURCE_NOT_FOUND_CODE);
  }

  const roleDefaultKeys = resolveEffectivePermissionKeys(user.role.rolePermissions, [], user.role.experience);
  const effectiveKeys = resolveEffectivePermissionKeys(user.role.rolePermissions, user.permissionOverrides, user.role.experience);

  const permissionsView = mapPermissionsResponse({
    role: user.role,
    roleDefaultKeys,
    effectiveKeys,
    permissionsVersion: user.permissionsVersion,
  });

  return ok(permissionsView, USER_PERMISSIONS_FETCHED_MESSAGE);
}

const replacePermissionsSchema = z.object({
  permissions: permissionKeysSchema.refine((keys) => new Set(keys).size === keys.length, {
    message: "DUPLICATE_PERMISSION",
  }),
  permissionsVersion: z.number().int(),
});

// USR-09 — Replace the user's complete effective permission set (Permission Management screen).
export async function PUT(req: NextRequest, { params }: { params: UserRouteParams }) {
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
  const parsed = replacePermissionsSchema.safeParse(body);
  if (!parsed.success) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, parsed.error.flatten().fieldErrors, VALIDATION_FAILED_CODE);
  }

  const user = await fetchUserWithPermissionContext(userId);
  if (!user || !user.role) {
    return fail(RESOURCE_NOT_FOUND_MESSAGE, 404, undefined, RESOURCE_NOT_FOUND_CODE);
  }

  if (parsed.data.permissionsVersion !== user.permissionsVersion) {
    return fail(PERMISSIONS_VERSION_CONFLICT_MESSAGE, 409, undefined, PERMISSIONS_VERSION_CONFLICT_CODE);
  }

  const catalog = await loadPermissionCatalog(db.orm);
  const resolved = resolveDesiredPermissions(parsed.data.permissions, catalog, user.role.experience);
  if (!resolved.ok) {
    const message =
      resolved.error.code === "PERMISSION_UNKNOWN" ? PERMISSION_UNKNOWN_MESSAGE : PERMISSION_NOT_ALLOWED_FOR_EXPERIENCE_MESSAGE;
    return fail(message, 422, { permissions: resolved.error.keys }, resolved.error.code);
  }

  const effectiveKeys = resolved.keys;

  if (!effectiveKeys.includes(USER_MANAGE_PERMISSION)) {
    const isLastAdmin = await isLastActiveHolderOfPermission(db.orm, USER_MANAGE_PERMISSION, userId);
    if (isLastAdmin) {
      return fail(USER_LAST_ADMIN_MESSAGE, 409, undefined, USER_LAST_ADMIN_CODE);
    }
  }

  const roleDefaultKeys = resolveEffectivePermissionKeys(user.role.rolePermissions, [], user.role.experience);
  const overrides = computeOverrides(roleDefaultKeys, effectiveKeys);
  const beforeEffectiveKeys = resolveEffectivePermissionKeys(user.role.rolePermissions, user.permissionOverrides, user.role.experience);
  const { ipAddress, userAgent } = getClientMetadata(req);

  const overrideRows = [
    ...overrides.granted.map((key) => ({ permissionId: catalog.byKey.get(key)?.id, effect: "granted" as const })),
    ...overrides.revoked.map((key) => ({ permissionId: catalog.byKey.get(key)?.id, effect: "revoked" as const })),
  ];

  try {
    await db.transaction(async (tx) => {
      const locked = await tx.orm.public.User.where({ id: userId }).forUpdate().first();
      if (!locked || locked.permissionsVersion !== parsed.data.permissionsVersion) {
        throw new PermissionsVersionConflictError();
      }

      await tx.orm.public.UserPermissionOverride.where({ userId }).deleteAll();

      // Sequential on purpose: statements on one transaction connection cannot run concurrently.
      for (const { permissionId, effect } of overrideRows) {
        if (!permissionId) continue;
        await tx.orm.public.UserPermissionOverride.create({ userId, permissionId, effect });
      }

      const newVersion = locked.permissionsVersion + 1;
      await tx.orm.public.User.where({ id: userId }).update({ permissionsVersion: newVersion });

      await tx.orm.public.AuditLog.create({
        userId: auth.user.id,
        action: "user.permissions_update",
        entityType: "user",
        entityId: userId,
        metadata: {
          before: beforeEffectiveKeys,
          after: effectiveKeys,
          permissionsVersion: { from: locked.permissionsVersion, to: newVersion },
        },
        ipAddress,
        userAgent,
      });
    });
  } catch (error) {
    if (error instanceof PermissionsVersionConflictError) {
      return fail(PERMISSIONS_VERSION_CONFLICT_MESSAGE, 409, undefined, PERMISSIONS_VERSION_CONFLICT_CODE);
    }
    throw error;
  }

  const refreshed = await fetchUserWithPermissionContext(userId);
  if (!refreshed || !refreshed.role) {
    return fail(RESOURCE_NOT_FOUND_MESSAGE, 404, undefined, RESOURCE_NOT_FOUND_CODE);
  }

  const permissionsView = mapPermissionsResponse({
    role: refreshed.role,
    roleDefaultKeys,
    effectiveKeys: resolveEffectivePermissionKeys(refreshed.role.rolePermissions, refreshed.permissionOverrides, refreshed.role.experience),
    permissionsVersion: refreshed.permissionsVersion,
  });

  return ok(permissionsView, USER_PERMISSIONS_UPDATED_MESSAGE);
}

class PermissionsVersionConflictError extends Error {}

import { or, orderByField } from "@prisma/orm-postgres/orm-client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { created, fail } from "@/lib/api-response";
import {
  BAD_REQUEST_CODE,
  PERMISSION_NOT_ALLOWED_FOR_EXPERIENCE_MESSAGE,
  PERMISSION_UNKNOWN_MESSAGE,
  RATE_LIMITED_CODE,
  RATE_LIMITED_MESSAGE,
  USER_CREATED_MESSAGE,
  USER_EMAIL_TAKEN_CODE,
  USER_EMAIL_TAKEN_MESSAGE,
  USER_LIST_DEFAULT_LIMIT,
  USER_LIST_MAX_LIMIT,
  USER_MANAGE_PERMISSION,
  USER_USERNAME_TAKEN_CODE,
  USER_USERNAME_TAKEN_MESSAGE,
  USERS_FETCHED_MESSAGE,
  VALIDATION_FAILED_CODE,
  VALIDATION_FAILED_MESSAGE,
} from "@/lib/auth/constants";
import { escapeForIlikeExactMatch } from "@/lib/auth/identifier";
import { hashPassword, isPasswordPolicyValid } from "@/lib/auth/password";
import { resolveEffectivePermissionKeys } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/require-permission";
import { getClientMetadata } from "@/lib/auth/session-response";
import { credentialSetRateLimiter } from "@/lib/users/admin-rate-limit";
import { computeOverrides, loadPermissionCatalog, resolveDesiredPermissions } from "@/lib/users/permission-catalog";
import { normalizePhoneToE164 } from "@/lib/users/phone";
import {
  emailFieldSchema,
  hasLoginIdentifier,
  LOGIN_IDENTIFIER_REQUIRED_ERRORS,
  permissionKeysSchema,
  USER_NAME_MAX_LENGTH,
  usernameFieldSchema,
} from "@/lib/users/schemas";
import { detectUniqueViolation } from "@/lib/users/unique-violation";
import { mapUserDetail, mapUserSummary } from "@/lib/users/user-response";
import { db } from "@/prisma/db";

const SORTABLE_FIELDS = ["name", "lastActiveAt", "createdAt"] as const;

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(USER_LIST_MAX_LIMIT).optional().default(USER_LIST_DEFAULT_LIMIT),
  search: z.string().trim().min(2).max(100).optional(),
  roleId: z.uuid().optional(),
  status: z.enum(["active", "inactive", "all"]).optional().default("all"),
  sortBy: z.enum(SORTABLE_FIELDS).optional().default("name"),
  sortOrder: z.enum(["asc", "desc"]).optional().default("asc"),
});

// USR-01 — Staff Management screen: search, filter, sort, paginate.
export async function GET(req: NextRequest) {
  const auth = await requirePermission(req, USER_MANAGE_PERMISSION);
  if (!auth.ok) {
    return fail(auth.message, auth.status, undefined, auth.code);
  }

  const { searchParams } = new URL(req.url);
  const parsed = listQuerySchema.safeParse(Object.fromEntries(searchParams));
  if (!parsed.success) {
    return fail(VALIDATION_FAILED_MESSAGE, 400, parsed.error.flatten().fieldErrors, BAD_REQUEST_CODE);
  }

  const { page, limit, search, roleId, status, sortBy, sortOrder } = parsed.data;

  let filtered = db.orm.public.User;
  if (status !== "all") {
    filtered = filtered.where({ status });
  }
  if (roleId) {
    filtered = filtered.where({ roleId });
  }
  if (search) {
    const pattern = `%${escapeForIlikeExactMatch(search)}%`;
    filtered = filtered.where((u) =>
      or(u.name.ilike(pattern), u.email.ilike(pattern), u.username.ilike(pattern), u.phone.ilike(pattern))
    );
  }

  const { count: total } = await filtered.aggregate((a) => ({ count: a.count() }));
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const rows = await filtered
    .include("role")
    .orderBy(orderByField(db.orm.public.User, sortBy, sortOrder, SORTABLE_FIELDS))
    .limit(limit)
    .offset((page - 1) * limit)
    .all();

  const users = rows.map((row) => mapUserSummary(row, row.role));

  return NextResponse.json(
    {
      success: true,
      message: USERS_FETCHED_MESSAGE,
      data: users,
      meta: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        sortBy,
        sortOrder,
      },
    },
    { status: 200 }
  );
}

const createUserSchema = z.object({
  name: z.string().trim().min(2, "NAME_TOO_SHORT").max(USER_NAME_MAX_LENGTH, "NAME_TOO_LONG"),
  email: emailFieldSchema.nullable().optional(),
  username: usernameFieldSchema.nullable().optional(),
  phone: z.string().trim().nullable().optional(),
  roleId: z.uuid("INVALID_FORMAT"),
  permissions: permissionKeysSchema.optional(),
  temporaryPassword: z.string().min(1, "REQUIRED"),
});

// USR-02 — Create a staff account with a role and optional permission overrides.
export async function POST(req: NextRequest) {
  const auth = await requirePermission(req, USER_MANAGE_PERMISSION);
  if (!auth.ok) {
    return fail(auth.message, auth.status, undefined, auth.code);
  }

  if (credentialSetRateLimiter.isLimited(auth.user.id)) {
    return fail(RATE_LIMITED_MESSAGE, 429, undefined, RATE_LIMITED_CODE);
  }
  credentialSetRateLimiter.recordFailure(auth.user.id);

  const body = await req.json().catch(() => null);
  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, parsed.error.flatten().fieldErrors, VALIDATION_FAILED_CODE);
  }

  const { name, roleId, permissions: desiredPermissions, temporaryPassword } = parsed.data;
  const email = parsed.data.email ?? null;
  const username = parsed.data.username ?? null;

  const fieldErrors: Record<string, string[]> = {};

  if (!hasLoginIdentifier(email, username)) {
    Object.assign(fieldErrors, LOGIN_IDENTIFIER_REQUIRED_ERRORS);
  }

  let normalizedPhone: string | null = null;
  if (parsed.data.phone) {
    normalizedPhone = normalizePhoneToE164(parsed.data.phone);
    if (!normalizedPhone) {
      fieldErrors.phone = ["INVALID_FORMAT"];
    }
  }

  if (!isPasswordPolicyValid(temporaryPassword)) {
    fieldErrors.temporaryPassword = ["TOO_WEAK"];
  }

  if (Object.keys(fieldErrors).length > 0) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, fieldErrors, VALIDATION_FAILED_CODE);
  }

  const role = await db.orm.public.Role.where({ id: roleId })
    .include("rolePermissions", (rp) => rp.include("permission"))
    .first();
  if (!role) {
    return fail(VALIDATION_FAILED_MESSAGE, 422, { roleId: ["NOT_FOUND"] }, VALIDATION_FAILED_CODE);
  }
  if (role.status !== "active") {
    return fail(VALIDATION_FAILED_MESSAGE, 422, { roleId: ["INACTIVE"] }, VALIDATION_FAILED_CODE);
  }

  if (email) {
    const existing = await db.orm.public.User.where((u) => u.email.ilike(escapeForIlikeExactMatch(email))).first();
    if (existing) return fail(USER_EMAIL_TAKEN_MESSAGE, 409, undefined, USER_EMAIL_TAKEN_CODE);
  }
  if (username) {
    const existing = await db.orm.public.User.where((u) =>
      u.username.ilike(escapeForIlikeExactMatch(username))
    ).first();
    if (existing) return fail(USER_USERNAME_TAKEN_MESSAGE, 409, undefined, USER_USERNAME_TAKEN_CODE);
  }

  const roleDefaultKeys = resolveEffectivePermissionKeys(role.rolePermissions, [], role.experience);

  const catalog = await loadPermissionCatalog(db.orm);
  let effectivePermissions = roleDefaultKeys;
  if (desiredPermissions) {
    const resolved = resolveDesiredPermissions(desiredPermissions, catalog, role.experience);
    if (!resolved.ok) {
      const message =
        resolved.error.code === "PERMISSION_UNKNOWN"
          ? PERMISSION_UNKNOWN_MESSAGE
          : PERMISSION_NOT_ALLOWED_FOR_EXPERIENCE_MESSAGE;
      return fail(message, 422, { permissions: resolved.error.keys }, resolved.error.code);
    }
    effectivePermissions = resolved.keys;
  }

  const overrides = computeOverrides(roleDefaultKeys, effectivePermissions);
  const overrideRows = [
    ...overrides.granted.map((key) => ({ permissionId: catalog.byKey.get(key)?.id, effect: "granted" as const })),
    ...overrides.revoked.map((key) => ({ permissionId: catalog.byKey.get(key)?.id, effect: "revoked" as const })),
  ];
  const passwordHash = await hashPassword(temporaryPassword);
  const { ipAddress, userAgent } = getClientMetadata(req);

  let createdUser;
  try {
    createdUser = await db.transaction(async (tx) => {
      const user = await tx.orm.public.User.create({
        name,
        email,
        username,
        phone: normalizedPhone,
        roleId,
        passwordHash,
        mustChangePassword: true,
        createdById: auth.user.id,
      });

      // Sequential on purpose: statements on one transaction connection cannot run concurrently.
      for (const { permissionId, effect } of overrideRows) {
        if (!permissionId) continue;
        await tx.orm.public.UserPermissionOverride.create({ userId: user.id, permissionId, effect });
      }

      await tx.orm.public.AuditLog.create({
        userId: auth.user.id,
        action: "user.create",
        entityType: "user",
        entityId: user.id,
        metadata: { roleId, customPermissions: Boolean(desiredPermissions) },
        ipAddress,
        userAgent,
      });

      return user;
    });
  } catch (error) {
    const violation = detectUniqueViolation(error);
    if (violation === "email") return fail(USER_EMAIL_TAKEN_MESSAGE, 409, undefined, USER_EMAIL_TAKEN_CODE);
    if (violation === "username") return fail(USER_USERNAME_TAKEN_MESSAGE, 409, undefined, USER_USERNAME_TAKEN_CODE);
    throw error;
  }

  const userDetail = mapUserDetail({
    user: createdUser,
    role,
    permissions: effectivePermissions,
    createdBy: { id: auth.user.id, name: auth.user.name },
    deactivatedBy: null,
  });

  return created(userDetail, USER_CREATED_MESSAGE);
}

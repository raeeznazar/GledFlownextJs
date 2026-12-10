import { AUTH_TOKEN_INVALID_CODE, AUTH_TOKEN_INVALID_MESSAGE, MISSING_ROLE_MESSAGE } from "@/lib/auth/constants";
import { resolveEffectivePermissionKeys } from "@/lib/auth/permissions";
import { db } from "@/prisma/db";

export type CurrentUserError =
  | { ok: false; status: 401; code: typeof AUTH_TOKEN_INVALID_CODE; message: string }
  | { ok: false; status: 500; code: "ROLE_NOT_FOUND"; message: string };

export type CurrentUserSuccess = {
  ok: true;
  user: NonNullable<Awaited<ReturnType<typeof fetchUserWithRole>>>;
  role: NonNullable<NonNullable<Awaited<ReturnType<typeof fetchUserWithRole>>>["role"]>;
  permissions: string[];
  business: Awaited<ReturnType<typeof db.orm.public.BusinessSettings.first>>;
};

export type CurrentUserResult = CurrentUserSuccess | CurrentUserError;

const SESSION_INVALID: CurrentUserError = { ok: false, status: 401, code: AUTH_TOKEN_INVALID_CODE, message: AUTH_TOKEN_INVALID_MESSAGE };

function fetchUserWithRole(userId: string) {
  return db.orm.public.User.where({ id: userId })
    .include("role", (role) => role.include("rolePermissions", (rp) => rp.include("permission")))
    .include("permissionOverrides", (po) => po.include("permission"))
    .first();
}

/**
 * Validates that the session named by the access token is still live, then loads the
 * authenticated user's role, effective permissions, and business context.
 */
export async function loadCurrentUser(userId: string, sessionId: string): Promise<CurrentUserResult> {
  const now = new Date();

  const session = await db.orm.public.Session.where({ id: sessionId }).first();
  if (!session || session.userId !== userId || session.revokedAt || session.expiresAt <= now) {
    return SESSION_INVALID;
  }

  const user = await fetchUserWithRole(userId);
  if (!user || user.status !== "active") {
    return SESSION_INVALID;
  }

  if (!user.role) {
    return { ok: false, status: 500, code: "ROLE_NOT_FOUND", message: MISSING_ROLE_MESSAGE };
  }

  const permissions = resolveEffectivePermissionKeys(
    user.role.rolePermissions,
    user.permissionOverrides,
    user.role.experience
  );

  const business = await db.orm.public.BusinessSettings.first();

  return { ok: true, user, role: user.role, permissions, business };
}

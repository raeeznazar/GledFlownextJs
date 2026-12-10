import { resolveEffectivePermissionKeys } from "@/lib/auth/permissions";
import { loadUserRefs } from "@/lib/users/user-refs";
import { mapUserDetail } from "@/lib/users/user-response";
import { db } from "@/prisma/db";

/** Loads one user's full UserDetail response shape, or null if the id doesn't exist. */
export async function loadUserDetailResponse(userId: string) {
  const user = await db.orm.public.User.where({ id: userId })
    .include("role", (role) => role.include("rolePermissions", (rp) => rp.include("permission")))
    .include("permissionOverrides", (po) => po.include("permission"))
    .first();

  // roleId is a required, Restrict-on-delete FK, so role is never actually null —
  // the ORM still types a to-one include as nullable (see login/route.ts's own guard).
  if (!user || !user.role) return null;

  const permissions = resolveEffectivePermissionKeys(user.role.rolePermissions, user.permissionOverrides, user.role.experience);
  const refs = await loadUserRefs(db.orm, [user.createdById, user.deactivatedById]);

  return mapUserDetail({
    user,
    role: user.role,
    permissions,
    createdBy: user.createdById ? (refs.get(user.createdById) ?? null) : null,
    deactivatedBy: user.deactivatedById ? (refs.get(user.deactivatedById) ?? null) : null,
  });
}

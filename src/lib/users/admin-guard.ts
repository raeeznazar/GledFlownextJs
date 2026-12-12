import { and, or } from "@prisma/orm-postgres/orm-client";

import { resolveEffectivePermissionKeys } from "@/lib/auth/permissions";
import type { TTx } from "@/lib/common/db-helpers";
import type { db } from "@/prisma/db";

// `IN ()` is invalid SQL, so an empty id list is replaced by an id that matches no row.
const NO_MATCH_ID = "00000000-0000-0000-0000-000000000000";

/**
 * True when `candidateUserId` is the only active user currently holding
 * `permissionKey` effectively — used to protect the last active Admin
 * (or any other sole holder of `user:manage`) from losing that permission.
 *
 * Only users who could hold the permission (their role carries it, or they were
 * granted it) are loaded, then resolved exactly (revokes and experience rules).
 */
export async function isLastActiveHolderOfPermission(
  orm: typeof db.orm,
  permissionKey: string,
  candidateUserId: string
): Promise<boolean> {
  const permission = await orm.public.Permission.where({ key: permissionKey }).first();
  if (!permission) return false;

  const [roleLinks, grants] = await Promise.all([
    orm.public.RolePermission.where({ permissionId: permission.id }).all(),
    orm.public.UserPermissionOverride.where((o) =>
      and(o.permissionId.eq(permission.id), o.effect.eq("granted"))
    ).all(),
  ]);
  const roleIds = roleLinks.map((link) => link.roleId);
  const grantedUserIds = grants.map((grant) => grant.userId);
  if (roleIds.length === 0 && grantedUserIds.length === 0) return false;

  const candidates = await orm.public.User.where((u) =>
    and(
      u.status.eq("active"),
      or(
        u.roleId.in(roleIds.length > 0 ? roleIds : [NO_MATCH_ID]),
        u.id.in(grantedUserIds.length > 0 ? grantedUserIds : [NO_MATCH_ID])
      )
    )
  )
    .include("role", (role) => role.include("rolePermissions", (rp) => rp.include("permission")))
    .include("permissionOverrides", (po) => po.include("permission"))
    .all();

  const holderIds: string[] = [];
  for (const user of candidates) {
    if (!user.role) continue;
    const effective = resolveEffectivePermissionKeys(user.role.rolePermissions, user.permissionOverrides, user.role.experience);
    if (effective.includes(permissionKey)) holderIds.push(user.id);
  }

  return holderIds.length === 1 && holderIds[0] === candidateUserId;
}

/**
 * Serialises every change that could remove a holder of `permissionKey` for the rest of the
 * transaction (advisory lock), so two admins removing each other cannot both pass the
 * last-holder check. Call it before `isLastActiveHolderOfPermission` inside the transaction.
 */
export async function lockPermissionHolders(tx: TTx, permissionKey: string): Promise<void> {
  const lockName = `permission-holders:${permissionKey}`;
  await tx.query(
    tx.raw
      .sql`SELECT 1 AS locked
        FROM (SELECT pg_advisory_xact_lock(hashtext(${lockName}))) AS lock_row`
      .returnsRow({ locked: "pg/int4@1" })
      .build()
  );
}

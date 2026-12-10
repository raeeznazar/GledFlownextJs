import { db } from "@/prisma/db";

export interface RoleResponse {
  id: string;
  name: string;
  description: string | null;
  experience: "operations" | "intelligence";
  isSystem: boolean;
  status: "active" | "inactive";
  /** Role defaults only; never a user's overrides. */
  permissions: string[];
  userCount: number;
}

function roleWithPermissions() {
  return db.orm.public.Role.include("rolePermissions", (rp) => rp.include("permission"));
}

type RoleRow = Awaited<ReturnType<ReturnType<typeof roleWithPermissions>["all"]>>[number];

function toRoleResponse(role: RoleRow, userCount: number): RoleResponse {
  return {
    id: role.id,
    name: role.name,
    description: role.description,
    experience: role.experience,
    isSystem: role.isSystem,
    status: role.status,
    permissions: role.rolePermissions.map((rp) => rp.permission.key).sort(),
    userCount,
  };
}

/** One grouped aggregate for all roles, so there is no per-role count query. */
async function countUsersByRole(): Promise<Map<string, number>> {
  const rows = await db.orm.public.User.groupBy("roleId").aggregate((a) => ({
    userCount: a.count(),
  }));
  return new Map(rows.map((row) => [row.roleId, row.userCount]));
}

async function countUsersForRole(roleId: string): Promise<number> {
  const rows = await db.orm.public.User.where({ roleId })
    .groupBy("roleId")
    .aggregate((a) => ({ userCount: a.count() }));
  return rows[0]?.userCount ?? 0;
}

/** ROL-01: active system roles, ordered by name. */
export async function listRoles(): Promise<RoleResponse[]> {
  const [roles, counts] = await Promise.all([
    roleWithPermissions().where({ isSystem: true, status: "active" }).all(),
    countUsersByRole(),
  ]);
  return roles
    .map((role) => toRoleResponse(role, counts.get(role.id) ?? 0))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * ROL-02: one role by id, or null. Unlike ROL-01 this is not limited to active system roles:
 * any existing role can be read, so a custom or inactive role assigned to a user still resolves.
 */
export async function getRole(roleId: string): Promise<RoleResponse | null> {
  const [role, userCount] = await Promise.all([
    roleWithPermissions().where({ id: roleId }).first(),
    countUsersForRole(roleId),
  ]);
  return role ? toRoleResponse(role, userCount) : null;
}

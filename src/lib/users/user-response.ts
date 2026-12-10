import type { Scalars } from "@prisma/orm-postgres/family-contract/types";

import type { Models } from "@/prisma/contract";

type UserRow = Scalars<Models.public_User>;
type RoleRow = Scalars<Models.public_Role>;

export function mapRoleSummary(role: RoleRow) {
  return {
    id: role.id,
    name: role.name,
    experience: role.experience,
  };
}

export function mapUserSummary(user: UserRow, role: RoleRow) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    username: user.username,
    phone: user.phone,
    role: mapRoleSummary(role),
    status: user.status,
    lastActiveAt: user.lastActiveAt ? user.lastActiveAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
  };
}

export interface UserRefSummary {
  id: string;
  name: string;
}

/**
 * UserDetail = UserSummary + the fields the Staff Detail / deactivate-confirmation
 * screen needs. `transactionsRecorded` is a placeholder: the real schema has no
 * Transaction model yet (mock-db.ts only), so this is always 0 until that
 * migration lands — see the final report's "unresolved schema gaps" section.
 */
export function mapUserDetail(params: {
  user: UserRow;
  role: RoleRow;
  permissions: string[];
  createdBy: UserRefSummary | null;
  deactivatedBy: UserRefSummary | null;
  transactionsRecorded?: number;
}) {
  const { user, role, permissions, createdBy, deactivatedBy, transactionsRecorded = 0 } = params;

  return {
    ...mapUserSummary(user, role),
    mustChangePassword: user.mustChangePassword,
    createdBy,
    updatedAt: user.updatedAt.toISOString(),
    deactivatedAt: user.deactivatedAt ? user.deactivatedAt.toISOString() : null,
    deactivatedBy,
    deactivationReason: user.deactivationReason,
    stats: {
      transactionsRecorded,
    },
    permissions,
  };
}

import type { Scalars } from "@prisma/orm-postgres/family-contract/types";

import { mapBusinessToResponse } from "@/lib/auth/business-response";
import type { Models } from "@/prisma/contract";

type UserRow = Scalars<Models.public_User>;
type RoleRow = Scalars<Models.public_Role>;
type BusinessRow = Scalars<Models.public_BusinessSettings>;

export function mapCurrentUserToResponse(params: {
  user: UserRow;
  role: RoleRow;
  permissions: string[];
  business: BusinessRow | null;
}) {
  const { user, role, permissions, business } = params;

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      username: user.username,
      phone: user.phone,
      status: user.status,
      mustChangePassword: user.mustChangePassword,
      lastActiveAt: user.lastActiveAt ? user.lastActiveAt.toISOString() : null,
    },
    role: {
      id: role.id,
      name: role.name,
      experience: role.experience,
      isSystem: role.isSystem,
    },
    permissions,
    permissionsVersion: user.permissionsVersion,
    business: mapBusinessToResponse(business),
  };
}

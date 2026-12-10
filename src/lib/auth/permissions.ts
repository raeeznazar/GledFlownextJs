import type { Models } from "@/prisma/contract";

interface PermissionLike {
  key: string;
  operational: boolean;
}

interface RolePermissionLike {
  permission: PermissionLike;
}

interface OverrideLike {
  effect: Models.public_UserPermissionOverride["effect"];
  permission: PermissionLike;
}

type RoleExperience = Models.public_Role["experience"];

/**
 * Role permissions, with per-user grants added and revokes removed.
 * Users on an "intelligence" experience role can never hold an operational
 * permission, including via an individually granted override.
 */
export function resolveEffectivePermissionKeys(
  rolePermissions: RolePermissionLike[],
  overrides: OverrideLike[],
  roleExperience: RoleExperience
) {
  const isIntelligence = roleExperience === "intelligence";
  const isAllowed = (permission: PermissionLike) => !isIntelligence || !permission.operational;

  const keys = new Set(
    rolePermissions.filter((rp) => isAllowed(rp.permission)).map((rp) => rp.permission.key)
  );

  for (const override of overrides) {
    if (!isAllowed(override.permission)) continue;

    if (override.effect === "granted") {
      keys.add(override.permission.key);
    } else {
      keys.delete(override.permission.key);
    }
  }

  return Array.from(keys).sort();
}

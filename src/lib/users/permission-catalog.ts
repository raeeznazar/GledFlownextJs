import type { Scalars } from "@prisma/orm-postgres/family-contract/types";

import type { Models } from "@/prisma/contract";
import type { db } from "@/prisma/db";

export type PermissionRow = Scalars<Models.public_Permission>;
export type RoleExperience = Models.public_Role["experience"];

export interface PermissionCatalog {
  byKey: Map<string, PermissionRow>;
}

/** Loads every permission definition. `orm` may be `db.orm` or a transaction's `tx.orm`. */
export async function loadPermissionCatalog(orm: typeof db.orm): Promise<PermissionCatalog> {
  const permissions = await orm.public.Permission.all();
  return { byKey: new Map(permissions.map((permission) => [permission.key, permission])) };
}

export type PermissionValidationError =
  | { code: "PERMISSION_UNKNOWN"; keys: string[] }
  | { code: "PERMISSION_NOT_ALLOWED_FOR_EXPERIENCE"; keys: string[] };

export type ResolvePermissionsResult =
  | { ok: true; keys: string[] }
  | { ok: false; error: PermissionValidationError };

/**
 * Validates a desired permission set against the catalog: every key must exist,
 * none may be an operational permission on an intelligence-experience role, and
 * every permission's dependencies must be satisfied — a missing single dependency
 * (or, for an "a|b" OR-dependency, a missing one with neither alternative present)
 * is added automatically (the first alternative, for an OR-dependency).
 */
export function resolveDesiredPermissions(
  desiredKeys: string[],
  catalog: PermissionCatalog,
  experience: RoleExperience
): ResolvePermissionsResult {
  const unknown = Array.from(new Set(desiredKeys.filter((key) => !catalog.byKey.has(key))));
  if (unknown.length > 0) {
    return { ok: false, error: { code: "PERMISSION_UNKNOWN", keys: unknown.sort() } };
  }

  const isIntelligence = experience === "intelligence";
  const forbidden = Array.from(
    new Set(desiredKeys.filter((key) => isIntelligence && catalog.byKey.get(key)!.operational))
  );
  if (forbidden.length > 0) {
    return { ok: false, error: { code: "PERMISSION_NOT_ALLOWED_FOR_EXPERIENCE", keys: forbidden.sort() } };
  }

  const resolved = new Set(desiredKeys);
  const MAX_PASSES = 10;
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    let changedInPass = false;

    for (const key of Array.from(resolved)) {
      const permission = catalog.byKey.get(key);
      const dependsOn = (permission?.dependsOn as string[] | null) ?? [];

      for (const dependencyGroup of dependsOn) {
        const options = dependencyGroup.split("|");
        if (options.some((option) => resolved.has(option))) continue;

        const addition = catalog.byKey.get(options[0]!);
        if (!addition || (isIntelligence && addition.operational)) continue;

        resolved.add(addition.key);
        changedInPass = true;
      }
    }

    if (!changedInPass) break;
  }

  return { ok: true, keys: Array.from(resolved).sort() };
}

/** Role defaults vs. the desired effective set, as the minimal grant/revoke overrides to store. */
export function computeOverrides(roleDefaultKeys: string[], effectiveKeys: string[]) {
  const roleSet = new Set(roleDefaultKeys);
  const effectiveSet = new Set(effectiveKeys);

  return {
    granted: effectiveKeys.filter((key) => !roleSet.has(key)).sort(),
    revoked: roleDefaultKeys.filter((key) => !effectiveSet.has(key)).sort(),
  };
}

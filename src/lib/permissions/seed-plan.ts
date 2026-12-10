import type {
  PermissionDefinition,
  SystemRoleDefinition,
} from "@/lib/permissions/catalog-definitions";

export interface ExistingPermission {
  key: string;
  module: string;
  label: string;
  operational: boolean;
  dependsOn: unknown;
}

export interface PermissionSyncPlan {
  toCreate: PermissionDefinition[];
  toUpdate: PermissionDefinition[];
}

function isUnchanged(existing: ExistingPermission, definition: PermissionDefinition): boolean {
  return (
    existing.module === definition.module &&
    existing.label === definition.label &&
    existing.operational === definition.operational &&
    JSON.stringify(existing.dependsOn ?? []) === JSON.stringify(definition.dependsOn)
  );
}

/** Which catalog rows to insert, and which to update because they drifted from code. */
export function planPermissionSync(
  existing: ExistingPermission[],
  definitions: readonly PermissionDefinition[]
): PermissionSyncPlan {
  const byKey = new Map(existing.map((row) => [row.key, row]));
  const plan: PermissionSyncPlan = { toCreate: [], toUpdate: [] };

  for (const definition of definitions) {
    const row = byKey.get(definition.key);
    if (!row) plan.toCreate.push(definition);
    else if (!isUnchanged(row, definition)) plan.toUpdate.push(definition);
  }
  return plan;
}

export interface MappingSyncPlan {
  toAdd: string[];
  toRemove: string[];
}

/** Minimal add/remove set that makes a role's current permission ids equal the wanted ids. */
export function planMappingSync(
  currentIds: readonly string[],
  wantedIds: readonly string[]
): MappingSyncPlan {
  const current = new Set(currentIds);
  const wanted = new Set(wantedIds);
  return {
    toAdd: Array.from(wanted).filter((id) => !current.has(id)),
    toRemove: Array.from(current).filter((id) => !wanted.has(id)),
  };
}

/** Case-insensitive, matching the database's unique index on lower(name). */
export function findRoleByName<TRole extends { name: string }>(
  roles: readonly TRole[],
  name: string
): TRole | undefined {
  const lowered = name.toLowerCase();
  return roles.find((role) => role.name.toLowerCase() === lowered);
}

/** Resolves a system role's permission keys to ids; throws on a key missing from the catalog. */
export function resolvePermissionIds(
  definition: SystemRoleDefinition,
  idByKey: ReadonlyMap<string, string>
): string[] {
  return definition.permissions.map((key) => {
    const id = idByKey.get(key);
    if (!id) throw new Error(`Seed error: unknown permission key ${key}`);
    return id;
  });
}

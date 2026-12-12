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

export interface RetiredPermissionPlan {
  roleGrants: { roleId: string; permissionId: string }[];
  overrideGrants: { userId: string; permissionId: string; effect: string }[];
}

/**
 * What to copy from a retired permission onto its replacements: each role that held it gets the
 * replacements, and each user override on it is repeated (same effect) on each replacement.
 * Rows that already exist are skipped, so a re-run adds nothing.
 */
export function planRetiredPermissionMigration(input: {
  retiredId: string;
  replacementIds: readonly string[];
  roleMappings: readonly { roleId: string; permissionId: string }[];
  overrides: readonly { userId: string; permissionId: string; effect: string }[];
}): RetiredPermissionPlan {
  const { retiredId, replacementIds, roleMappings, overrides } = input;
  const heldRoles = new Set(roleMappings.filter((m) => m.permissionId === retiredId).map((m) => m.roleId));
  const hasMapping = new Set(roleMappings.map((m) => `${m.roleId}:${m.permissionId}`));
  const hasOverride = new Set(overrides.map((o) => `${o.userId}:${o.permissionId}`));

  const plan: RetiredPermissionPlan = { roleGrants: [], overrideGrants: [] };
  for (const roleId of heldRoles) {
    for (const permissionId of replacementIds) {
      if (!hasMapping.has(`${roleId}:${permissionId}`)) plan.roleGrants.push({ roleId, permissionId });
    }
  }
  for (const override of overrides.filter((o) => o.permissionId === retiredId)) {
    for (const permissionId of replacementIds) {
      if (!hasOverride.has(`${override.userId}:${permissionId}`)) {
        plan.overrideGrants.push({ userId: override.userId, permissionId, effect: override.effect });
      }
    }
  }
  return plan;
}

export interface IKeyMigration {
  /** Permission whose holders (roles and user overrides) receive the replacements. */
  fromId: string;
  replacementIds: readonly string[];
}

/**
 * `planRetiredPermissionMigration` for several permissions at once over one preloaded snapshot
 * of role mappings and overrides. Grants planned for an earlier migration count as existing for
 * the later ones, so the combined plan never contains a duplicate row.
 */
export function planKeyMigrations(input: {
  migrations: readonly IKeyMigration[];
  roleMappings: readonly { roleId: string; permissionId: string }[];
  overrides: readonly { userId: string; permissionId: string; effect: string }[];
}): RetiredPermissionPlan {
  const roleMappings = [...input.roleMappings];
  const overrides = [...input.overrides];
  const combined: RetiredPermissionPlan = { roleGrants: [], overrideGrants: [] };
  for (const { fromId, replacementIds } of input.migrations) {
    const plan = planRetiredPermissionMigration({
      retiredId: fromId,
      replacementIds,
      roleMappings,
      overrides,
    });
    roleMappings.push(...plan.roleGrants);
    overrides.push(...plan.overrideGrants);
    combined.roleGrants.push(...plan.roleGrants);
    combined.overrideGrants.push(...plan.overrideGrants);
  }
  return combined;
}

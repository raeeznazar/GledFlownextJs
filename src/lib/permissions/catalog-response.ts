import { MODULE_GROUPS, PERMISSION_DEFINITIONS } from "@/lib/permissions/catalog-definitions";

export interface CatalogPermissionRow {
  key: string;
  module: string;
  label: string;
  operational: boolean;
  dependsOn: unknown;
}

export interface CatalogPermissionResponse {
  key: string;
  label: string;
  operational: boolean;
  dependsOn: string[];
}

export interface CatalogModuleResponse {
  key: string;
  label: string;
  permissions: CatalogPermissionResponse[];
}

const UNKNOWN_ORDER = Number.MAX_SAFE_INTEGER;
const DEFINITION_ORDER = new Map(
  PERMISSION_DEFINITIONS.map((definition, index) => [definition.key, index])
);
const GROUP_ORDER = new Map(MODULE_GROUPS.map((group, index) => [group.key, index]));

function toDependsOn(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

function findGroup(module: string): { key: string; label: string } {
  const group = MODULE_GROUPS.find((candidate) => candidate.modules.includes(module));
  // A module outside the controlled mapping gets its own group keyed by the module name.
  return group ?? { key: module, label: module };
}

/**
 * Groups catalog rows by the controlled module mapping. Groups follow MODULE_GROUPS order and
 * permissions follow their definition order, so the output is deterministic and matches the spec.
 */
export function groupPermissionCatalog(rows: CatalogPermissionRow[]): CatalogModuleResponse[] {
  const uniqueRows = Array.from(new Map(rows.map((row) => [row.key, row])).values());

  const groups = new Map<string, CatalogModuleResponse>();
  for (const row of uniqueRows) {
    const { key, label } = findGroup(row.module);
    const group = groups.get(key) ?? { key, label, permissions: [] };
    group.permissions.push({
      key: row.key,
      label: row.label,
      operational: row.operational,
      dependsOn: toDependsOn(row.dependsOn),
    });
    groups.set(key, group);
  }

  const byDefinitionOrder = (a: CatalogPermissionResponse, b: CatalogPermissionResponse): number =>
    (DEFINITION_ORDER.get(a.key) ?? UNKNOWN_ORDER) -
      (DEFINITION_ORDER.get(b.key) ?? UNKNOWN_ORDER) ||
    a.key.localeCompare(b.key);

  return Array.from(groups.values())
    .sort(
      (a, b) =>
        (GROUP_ORDER.get(a.key) ?? UNKNOWN_ORDER) - (GROUP_ORDER.get(b.key) ?? UNKNOWN_ORDER) ||
        a.key.localeCompare(b.key)
    )
    .map((group) => ({ ...group, permissions: group.permissions.sort(byDefinitionOrder) }));
}

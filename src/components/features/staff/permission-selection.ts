import type { CatalogPermission, PermissionModule } from '@/types';

/** A dependency is `a` or `a|b`: it holds when any listed key is selected. */
const isSatisfied = (dependency: string, selected: ReadonlySet<string>): boolean =>
  dependency.split('|').some(key => selected.has(key));

const flatten = (modules: readonly PermissionModule[]): CatalogPermission[] =>
  modules.flatMap(module => module.permissions);

/** Selecting a permission also selects what it depends on (the first alternative of `a|b`). */
function select(
  key: string,
  selected: Set<string>,
  byKey: ReadonlyMap<string, CatalogPermission>,
): void {
  if (selected.has(key)) {
    return;
  }
  selected.add(key);
  for (const dependency of byKey.get(key)?.dependsOn ?? []) {
    if (!isSatisfied(dependency, selected)) {
      select(dependency.split('|')[0] as string, selected, byKey);
    }
  }
}

/** Deselecting drops every selected permission whose dependency is no longer satisfied. */
function pruneUnsatisfied(
  selected: Set<string>,
  byKey: ReadonlyMap<string, CatalogPermission>,
): void {
  let changed = true;
  while (changed) {
    changed = false;
    for (const key of [...selected]) {
      const dependencies = byKey.get(key)?.dependsOn ?? [];
      if (dependencies.some(dependency => !isSatisfied(dependency, selected))) {
        selected.delete(key);
        changed = true;
      }
    }
  }
}

/** The next selection after the user toggles `key`, keeping dependencies consistent. */
export function togglePermission(
  current: readonly string[],
  key: string,
  modules: readonly PermissionModule[],
): string[] {
  const byKey = new Map(flatten(modules).map(permission => [permission.key, permission]));
  const selected = new Set(current);
  if (selected.has(key)) {
    selected.delete(key);
    pruneUnsatisfied(selected, byKey);
  } else {
    select(key, selected, byKey);
  }
  return [...selected].sort();
}

/**
 * Whether the checkbox must be disabled: operational permissions can never be held by an
 * intelligence-experience role (the server would reject them).
 */
export const isPermissionLocked = (
  permission: CatalogPermission,
  experience: 'operations' | 'intelligence',
): boolean => permission.operational && experience === 'intelligence';

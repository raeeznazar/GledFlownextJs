import { describe, expect, it } from 'vitest';

import {
  PERMISSION_DEFINITIONS,
  SYSTEM_ROLE_DEFINITIONS,
} from '@/lib/permissions/catalog-definitions';
import {
  findRoleByName,
  planMappingSync,
  planPermissionSync,
  resolvePermissionIds,
} from '@/lib/permissions/seed-plan';

const asRows = (): Parameters<typeof planPermissionSync>[0] =>
  PERMISSION_DEFINITIONS.map(d => ({ ...d }));

describe('planPermissionSync', () => {
  it('creates every permission on an empty database', () => {
    const plan = planPermissionSync([], PERMISSION_DEFINITIONS);
    expect(plan.toCreate).toHaveLength(23);
    expect(plan.toUpdate).toEqual([]);
  });

  it('plans nothing when the database already matches code (idempotent)', () => {
    const plan = planPermissionSync(asRows(), PERMISSION_DEFINITIONS);
    expect(plan).toEqual({ toCreate: [], toUpdate: [] });
  });

  it('treats a null dependsOn like an empty list', () => {
    const rows = asRows().map(row =>
      Array.isArray(row.dependsOn) && row.dependsOn.length === 0
        ? { ...row, dependsOn: null }
        : row,
    );
    expect(planPermissionSync(rows, PERMISSION_DEFINITIONS).toUpdate).toEqual([]);
  });

  it('updates only the rows whose label drifted', () => {
    const rows = asRows().map(row =>
      row.key === 'item:manage' ? { ...row, label: 'Manage items' } : row,
    );
    const plan = planPermissionSync(rows, PERMISSION_DEFINITIONS);
    expect(plan.toUpdate.map(d => d.key)).toEqual(['item:manage']);
    expect(plan.toCreate).toEqual([]);
  });

  it('creates only a permission that is missing', () => {
    const rows = asRows().filter(row => row.key !== 'audit:view');
    const plan = planPermissionSync(rows, PERMISSION_DEFINITIONS);
    expect(plan.toCreate.map(d => d.key)).toEqual(['audit:view']);
  });
});

describe('planMappingSync', () => {
  it('adds missing and removes extra ids', () => {
    expect(planMappingSync(['a', 'b'], ['b', 'c'])).toEqual({ toAdd: ['c'], toRemove: ['a'] });
  });

  it('plans nothing when the sets are equal, regardless of order', () => {
    expect(planMappingSync(['a', 'b'], ['b', 'a'])).toEqual({ toAdd: [], toRemove: [] });
  });

  it('does not duplicate an id that appears twice in the wanted list', () => {
    expect(planMappingSync([], ['a', 'a']).toAdd).toEqual(['a']);
  });
});

describe('findRoleByName', () => {
  it('matches case-insensitively like the lower(name) unique index', () => {
    const roles = [{ name: 'staff', id: 1 }];
    expect(findRoleByName(roles, 'Staff')).toEqual({ name: 'staff', id: 1 });
  });

  it('returns undefined for an unknown role', () => {
    expect(findRoleByName([{ name: 'Admin' }], 'CEO')).toBeUndefined();
  });
});

describe('resolvePermissionIds', () => {
  const idByKey = new Map(PERMISSION_DEFINITIONS.map(d => [d.key, `id-${d.key}`]));

  it('maps every system role key to an id', () => {
    for (const definition of SYSTEM_ROLE_DEFINITIONS) {
      expect(resolvePermissionIds(definition, idByKey)).toHaveLength(definition.permissions.length);
    }
  });

  it('throws on a key missing from the catalog', () => {
    const ceo = SYSTEM_ROLE_DEFINITIONS[2]!;
    expect(() => resolvePermissionIds(ceo, new Map())).toThrow('unknown permission key');
  });
});

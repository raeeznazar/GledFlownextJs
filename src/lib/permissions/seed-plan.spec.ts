import { describe, expect, it } from 'vitest';

import {
  PERMISSION_DEFINITIONS,
  SYSTEM_ROLE_DEFINITIONS,
} from '@/lib/permissions/catalog-definitions';
import {
  findRoleByName,
  planMappingSync,
  planPermissionSync,
  planKeyMigrations,
  planRetiredPermissionMigration,
  resolvePermissionIds,
} from '@/lib/permissions/seed-plan';

const asRows = (): Parameters<typeof planPermissionSync>[0] =>
  PERMISSION_DEFINITIONS.map(d => ({ ...d }));

describe('planPermissionSync', () => {
  it('creates every permission on an empty database', () => {
    const plan = planPermissionSync([], PERMISSION_DEFINITIONS);
    expect(plan.toCreate).toHaveLength(43);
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
      row.key === 'item:edit' ? { ...row, label: 'Change items' } : row,
    );
    const plan = planPermissionSync(rows, PERMISSION_DEFINITIONS);
    expect(plan.toUpdate.map(d => d.key)).toEqual(['item:edit']);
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

describe('planRetiredPermissionMigration', () => {
  const base = { retiredId: 'old', replacementIds: ['n1', 'n2'] };

  it('grants the replacements to roles that held the retired permission, once', () => {
    const plan = planRetiredPermissionMigration({
      ...base,
      roleMappings: [
        { roleId: 'r1', permissionId: 'old' },
        { roleId: 'r1', permissionId: 'n1' },
        { roleId: 'r2', permissionId: 'other' },
      ],
      overrides: [],
    });
    expect(plan.roleGrants).toEqual([{ roleId: 'r1', permissionId: 'n2' }]);
  });

  it('repeats a user override on each replacement with the same effect', () => {
    const plan = planRetiredPermissionMigration({
      ...base,
      roleMappings: [],
      overrides: [
        { userId: 'u1', permissionId: 'old', effect: 'revoked' },
        { userId: 'u1', permissionId: 'n2', effect: 'grant' },
      ],
    });
    expect(plan.overrideGrants).toEqual([{ userId: 'u1', permissionId: 'n1', effect: 'revoked' }]);
  });

  it('adds nothing when no role or override held the retired permission', () => {
    const plan = planRetiredPermissionMigration({ ...base, roleMappings: [], overrides: [] });
    expect(plan).toEqual({ roleGrants: [], overrideGrants: [] });
  });
});

describe('planKeyMigrations', () => {
  it('grants every replacement to holders of each old key, skipping existing rows', () => {
    const plan = planKeyMigrations({
      migrations: [
        { fromId: 'create', replacementIds: ['exp-create', 'refund'] },
        { fromId: 'view', replacementIds: ['exp-view'] },
      ],
      roleMappings: [
        { roleId: 'r1', permissionId: 'create' },
        { roleId: 'r1', permissionId: 'view' },
        { roleId: 'r2', permissionId: 'view' },
        { roleId: 'r2', permissionId: 'exp-view' },
      ],
      overrides: [{ userId: 'u1', permissionId: 'create', effect: 'granted' }],
    });
    expect(plan.roleGrants).toEqual([
      { roleId: 'r1', permissionId: 'exp-create' },
      { roleId: 'r1', permissionId: 'refund' },
      { roleId: 'r1', permissionId: 'exp-view' },
    ]);
    expect(plan.overrideGrants).toEqual([
      { userId: 'u1', permissionId: 'exp-create', effect: 'granted' },
      { userId: 'u1', permissionId: 'refund', effect: 'granted' },
    ]);
  });

  it('never repeats a grant two migrations both produce', () => {
    const plan = planKeyMigrations({
      migrations: [
        { fromId: 'a', replacementIds: ['x'] },
        { fromId: 'b', replacementIds: ['x'] },
      ],
      roleMappings: [
        { roleId: 'r1', permissionId: 'a' },
        { roleId: 'r1', permissionId: 'b' },
      ],
      overrides: [],
    });
    expect(plan.roleGrants).toEqual([{ roleId: 'r1', permissionId: 'x' }]);
  });

  it('adds nothing on a second run over the migrated snapshot', () => {
    const plan = planKeyMigrations({
      migrations: [{ fromId: 'a', replacementIds: ['x'] }],
      roleMappings: [
        { roleId: 'r1', permissionId: 'a' },
        { roleId: 'r1', permissionId: 'x' },
      ],
      overrides: [],
    });
    expect(plan.roleGrants).toEqual([]);
  });
});

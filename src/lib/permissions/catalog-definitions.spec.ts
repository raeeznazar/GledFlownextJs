import { describe, expect, it } from 'vitest';

import {
  PERMISSION_DEFINITIONS,
  SYSTEM_ROLE_DEFINITIONS,
} from '@/lib/permissions/catalog-definitions';
import { groupPermissionCatalog } from '@/lib/permissions/catalog-response';

describe('catalog definitions', () => {
  const keys = PERMISSION_DEFINITIONS.map(p => p.key);

  it('has 33 unique keys, with refund as its own permission', () => {
    expect(keys).toHaveLength(43);
    expect(new Set(keys).size).toBe(43);
    expect(keys).toContain('transaction:refund');
  });

  it('only references known keys in dependencies', () => {
    for (const def of PERMISSION_DEFINITIONS) {
      const referenced = def.dependsOn.flatMap(group => group.split('|'));
      for (const key of referenced) expect(keys).toContain(key);
    }
  });

  it('gives roles the approved permission counts', () => {
    const byName = Object.fromEntries(SYSTEM_ROLE_DEFINITIONS.map(r => [r.name, r]));
    expect(byName.Admin!.permissions).toHaveLength(43);
    expect(byName.Staff!.permissions).toHaveLength(8);
    expect(byName.CEO!.permissions).toEqual(['analytics:view', 'report:view', 'report:export']);
    expect(byName.CEO!.experience).toBe('intelligence');
  });

  it('never gives CEO an operational permission', () => {
    const operational = new Set(PERMISSION_DEFINITIONS.filter(p => p.operational).map(p => p.key));
    const ceo = SYSTEM_ROLE_DEFINITIONS.find(r => r.name === 'CEO')!;
    expect(ceo.permissions.filter(k => operational.has(k))).toEqual([]);
  });
});

describe('groupPermissionCatalog', () => {
  const rows = PERMISSION_DEFINITIONS.map(p => ({ ...p }));
  const modules = groupPermissionCatalog([...rows].reverse());

  it('groups with the controlled labels in a fixed order', () => {
    expect(modules.map(m => m.label)).toEqual([
      'Dashboard',
      'Transactions',
      'Expenses',
      'Customers',
      'Products & Services',
      'Categories',
      'Analytics',
      'Reports',
      'Staff & Access',
      'Settings',
      'Day Closing',
      'Audit',
    ]);
  });

  it('returns all 43 permissions once, with user and role under Staff & Access', () => {
    const all = modules.flatMap(m => m.permissions.map(p => p.key));
    expect(all).toHaveLength(43);
    expect(new Set(all).size).toBe(43);
    const staffAccess = modules.find(m => m.key === 'user')!;
    expect(staffAccess.permissions.map(p => p.key)).toEqual(['user:manage', 'role:manage']);
  });

  it('orders a group by definition order, not alphabetically', () => {
    const transactions = modules.find(m => m.key === 'transaction')!.permissions.map(p => p.key);
    expect(transactions).toEqual([
      'transaction:view_own',
      'transaction:view_all',
      'transaction:create',
      'transaction:refund',
      'transaction:edit_own',
      'transaction:edit_all',
      'transaction:cancel_own',
      'transaction:cancel_all',
      'transaction:delete',
      'transaction:export',
    ]);
  });

  it('de-duplicates and normalises dependsOn', () => {
    const out = groupPermissionCatalog([{ ...rows[0]!, dependsOn: null }, { ...rows[0]! }]);
    expect(out[0]!.permissions).toHaveLength(1);
    expect(out[0]!.permissions[0]!.dependsOn).toEqual([]);
  });
});

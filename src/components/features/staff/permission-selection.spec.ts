import { describe, expect, it } from 'vitest';
import type { PermissionModule } from '@/types';
import { isPermissionLocked, togglePermission } from './permission-selection';

const modules: PermissionModule[] = [
  {
    key: 'txn',
    label: 'Transactions',
    permissions: [
      { key: 'view', label: 'View', operational: true, dependsOn: [] },
      { key: 'view_all', label: 'View all', operational: true, dependsOn: [] },
      { key: 'edit', label: 'Edit', operational: true, dependsOn: ['view|view_all'] },
      { key: 'cancel', label: 'Cancel', operational: true, dependsOn: ['edit'] },
      { key: 'report', label: 'Report', operational: false, dependsOn: [] },
    ],
  },
];

describe('togglePermission', () => {
  it('selects the first alternative of an any-of dependency, transitively', () => {
    expect(togglePermission([], 'cancel', modules)).toEqual(['cancel', 'edit', 'view']);
  });

  it('does not add a dependency that is already satisfied by another alternative', () => {
    expect(togglePermission(['view_all'], 'edit', modules)).toEqual(['edit', 'view_all']);
  });

  it('prunes dependants when a dependency is removed', () => {
    expect(togglePermission(['view', 'edit', 'cancel', 'report'], 'view', modules)).toEqual([
      'report',
    ]);
  });

  it('keeps dependants while another alternative still satisfies them', () => {
    expect(togglePermission(['view', 'view_all', 'edit'], 'view', modules)).toEqual([
      'edit',
      'view_all',
    ]);
  });

  it('ignores unknown keys safely', () => {
    expect(togglePermission([], 'nope', modules)).toEqual(['nope']);
  });
});

describe('isPermissionLocked', () => {
  const permissions = modules[0]!.permissions;
  const operational = permissions.find(p => p.key === 'view')!;
  const analytical = permissions.find(p => p.key === 'report')!;

  it('locks operational permissions for intelligence roles only', () => {
    expect(isPermissionLocked(operational, 'intelligence')).toBe(true);
    expect(isPermissionLocked(operational, 'operations')).toBe(false);
    expect(isPermissionLocked(analytical, 'intelligence')).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';

import { isSafeTestDatabaseUrl } from './test-db-guard';

describe('isSafeTestDatabaseUrl', () => {
  it('accepts names ending _test', () => {
    expect(isSafeTestDatabaseUrl('postgres://u:p@localhost:5432/gled_flow_test')).toBe(true);
    expect(isSafeTestDatabaseUrl('postgres://u:p@h/gled_flow_txn_test?sslmode=disable')).toBe(true);
  });
  it('rejects look-alikes, hosts containing test, and garbage', () => {
    expect(isSafeTestDatabaseUrl('postgres://u:p@h/latest')).toBe(false);
    expect(isSafeTestDatabaseUrl('postgres://u:p@h/contest')).toBe(false);
    expect(isSafeTestDatabaseUrl('postgres://test:test@testhost/prod')).toBe(false);
    expect(isSafeTestDatabaseUrl('nonsense')).toBe(false);
    expect(isSafeTestDatabaseUrl('')).toBe(false);
    expect(isSafeTestDatabaseUrl(undefined)).toBe(false);
  });
});

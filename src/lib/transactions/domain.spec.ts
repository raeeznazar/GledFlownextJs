import { afterEach, describe, expect, it } from 'vitest';

import { zodToDetails } from '../common/validation';
import { readTransactionConfig } from '../common/config';

import { csvEscape, safeCell } from './export.service';
import { computeAllowedActions } from './mapper';
import { formatReferenceNo } from './reference-number.service';
import {
  assertCan,
  assertCanActOnRow,
  canRead,
  isOwnOnly,
  resolveAccess,
  resolveScope,
  scopeUserId,
} from './scope.service';
import {
  cancelSchema,
  expenseCreateSchema,
  incomeCreateSchema,
  listQuerySchema,
} from './schemas';
import { statusForRefunds } from './transaction.service';
import { toDecimal } from './money';
import type { TTransactionRow } from './repository';

const USER = 'u1';
const row = (over: Partial<Record<string, unknown>>): TTransactionRow =>
  ({
    type: 'income', status: 'completed', total: '450.00', refundedAmount: '0.00', recordedById: 'u1', ...over,
  }) as unknown as TTransactionRow;

describe('reference numbers', () => {
  it('formats per type with a zero-padded yearly sequence', () => {
    expect(formatReferenceNo('income', 2026, 142)).toBe('INC-2026-000142');
    expect(formatReferenceNo('expense', 2026, 37)).toBe('EXP-2026-000037');
    expect(formatReferenceNo('refund', 2026, 5)).toBe('RFD-2026-000005');
  });
});

describe('record scope', () => {
  it('prefers view_all over view_own and returns null with neither', () => {
    expect(resolveScope(['transaction:view_own', 'transaction:view_all'])).toBe('all');
    expect(resolveScope(['transaction:view_own'])).toBe('own');
    expect(resolveScope(['transaction:create'])).toBeNull();
  });

  it('pins own scope to the caller', () => {
    expect(scopeUserId('own', 'u1')).toBe('u1');
    expect(scopeUserId('all', 'u1')).toBeNull();
  });
});

describe('refund status', () => {
  it('derives status from the refunded amount', () => {
    const total = toDecimal('450.00');
    expect(statusForRefunds(total, toDecimal('0'))).toBe('completed');
    expect(statusForRefunds(total, toDecimal('0.01'))).toBe('partially_refunded');
    expect(statusForRefunds(total, toDecimal('450.00'))).toBe('refunded');
  });
});

describe('allowedActions', () => {
  it('limits _own edit and cancel to records the caller recorded', () => {
    const own = ['transaction:edit_own', 'transaction:cancel_own'];
    expect(computeAllowedActions(row({}), own, 0, USER)).toEqual(['edit', 'cancel']);
    expect(computeAllowedActions(row({ recordedById: 'other' }), own, 0, USER)).toEqual([]);
    expect(computeAllowedActions(row({ recordedById: 'other' }), ['transaction:edit_all'], 0, USER)).toEqual(['edit']);
  });
  const all = ['transaction:edit_all', 'transaction:cancel_all', 'transaction:refund'];
  it('offers edit, cancel and refund on a fresh income', () => {
    expect(computeAllowedActions(row({}), all, 0, USER)).toEqual(['edit', 'cancel', 'refund']);
  });
  it('blocks cancel when active refunds exist', () => {
    expect(computeAllowedActions(row({ status: 'partially_refunded', refundedAmount: '150.00' }), all, 1, USER)).toEqual([
      'edit', 'cancel_blocked_by_refunds', 'refund',
    ]);
  });
  it('offers nothing for cancelled, and no refund when fully refunded or not income', () => {
    expect(computeAllowedActions(row({ status: 'cancelled' }), all, 0, USER)).toEqual([]);
    expect(computeAllowedActions(row({ status: 'refunded', refundedAmount: '450.00' }), all, 2, USER)).not.toContain('refund');
    expect(computeAllowedActions(row({ type: 'refund' }), all, 0, USER)).toEqual(['edit', 'cancel']);
  });
  it('governs an expense by the expense permissions only', () => {
    const expense = row({ type: 'expense' });
    expect(computeAllowedActions(expense, all, 0, USER)).toEqual([]);
    expect(computeAllowedActions(expense, ['expense:edit_all', 'expense:cancel_all'], 0, USER)).toEqual(['edit', 'cancel']);
    expect(computeAllowedActions(row({}), ['expense:edit_all', 'expense:cancel_all'], 0, USER)).toEqual([]);
  });
  it('respects the caller permissions', () => {
    expect(computeAllowedActions(row({}), ['transaction:refund'], 0, USER)).toEqual(['refund']);
    expect(computeAllowedActions(row({}), ['transaction:create'], 0, USER)).toEqual([]);
  });
});

describe('schemas', () => {
  const income = {
    type: 'income', categoryId: '0192aaaa-0000-7000-8000-000000000001', quantity: '30',
    unitPrice: '15.00', paymentMethodId: '0192aaaa-0000-7000-8000-000000000002',
  };
  it('accepts a minimal income and defaults optional fields', () => {
    expect(incomeCreateSchema.safeParse(income).success).toBe(true);
  });
  it('rejects unknown/forbidden fields on an expense with NOT_ALLOWED', () => {
    const result = expenseCreateSchema.safeParse({
      type: 'expense', categoryId: income.categoryId, amount: '1.00',
      paymentMethodId: income.paymentMethodId, itemId: income.categoryId,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(zodToDetails(result.error)).toEqual([expect.objectContaining({ field: 'itemId', code: 'NOT_ALLOWED' })]);
    }
  });
  it('reports REQUIRED and MUST_BE_POSITIVE codes', () => {
    const result = incomeCreateSchema.safeParse({ ...income, quantity: '0', paymentMethodId: undefined });
    expect(result.success).toBe(false);
    if (!result.success) {
      const codes = Object.fromEntries(zodToDetails(result.error).map(d => [d.field, d.code]));
      expect(codes).toMatchObject({ quantity: 'MUST_BE_POSITIVE', paymentMethodId: 'REQUIRED' });
    }
  });
  it('requires cancel reason length 3-500 and a version', () => {
    expect(cancelSchema.safeParse({ reason: 'abc', version: 1 }).success).toBe(true);
    expect(cancelSchema.safeParse({ reason: 'ab', version: 1 }).success).toBe(false);
    expect(cancelSchema.safeParse({ reason: 'abc' }).success).toBe(false);
  });
  it('parses csv list filters and rejects bad values', () => {
    const ok = listQuerySchema.safeParse({ type: 'income,refund', page: '2', limit: '50', refundable: 'true' });
    expect(ok.success && ok.data.type).toEqual(['income', 'refund']);
    expect(listQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(listQuerySchema.safeParse({ datePreset: 'today', dateFrom: '2026-01-01' }).success).toBe(false);
  });
});

describe('export helpers', () => {
  it('escapes CSV cells and neutralises formula injection', () => {
    expect(csvEscape('a,"b"')).toBe('"a,""b"""');
    expect(csvEscape('plain')).toBe('plain');
    expect(safeCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(safeCell('@x')).toBe("'@x");
    expect(safeCell('Anu')).toBe('Anu');
  });
});

describe('idempotency retention', () => {
  const original = process.env['IDEMPOTENCY_KEY_TTL_HOURS'];
  afterEach(() => {
    if (original === undefined) delete process.env['IDEMPOTENCY_KEY_TTL_HOURS'];
    else process.env['IDEMPOTENCY_KEY_TTL_HOURS'] = original;
  });

  it('defaults to 7 days and reads the env override', () => {
    delete process.env['IDEMPOTENCY_KEY_TTL_HOURS'];
    expect(readTransactionConfig().idempotencyTtlMs).toBe(7 * 24 * 3600_000);
    process.env['IDEMPOTENCY_KEY_TTL_HOURS'] = '48';
    expect(readTransactionConfig().idempotencyTtlMs).toBe(48 * 3600_000);
  });

  it('ignores invalid values', () => {
    process.env['IDEMPOTENCY_KEY_TTL_HOURS'] = 'abc';
    expect(readTransactionConfig().idempotencyTtlMs).toBe(7 * 24 * 3600_000);
    process.env['IDEMPOTENCY_KEY_TTL_HOURS'] = '-5';
    expect(readTransactionConfig().idempotencyTtlMs).toBe(7 * 24 * 3600_000);
  });
});

describe('type-aware access', () => {
  const USER_ID = 'u1';

  it('resolves the scope per type: expenses use expense permissions', () => {
    expect(resolveScope(['expense:view_all'], 'expense')).toBe('all');
    expect(resolveScope(['expense:view_own'], 'expense')).toBe('own');
    expect(resolveScope(['transaction:view_all'], 'expense')).toBeNull();
    expect(resolveScope(['expense:view_all'], 'income')).toBeNull();
    expect(resolveScope(['transaction:view_own'], 'refund')).toBe('own');
  });

  it('builds one grant per readable group, and none without read access', () => {
    expect(resolveAccess(['transaction:create'], USER_ID)).toEqual([]);
    expect(resolveAccess(['transaction:view_all', 'expense:view_own'], USER_ID)).toEqual([
      { types: ['income', 'refund'], ownerId: null },
      { types: ['expense'], ownerId: USER_ID },
    ]);
  });

  it('reads a row only inside a grant', () => {
    const grants = resolveAccess(['expense:view_own'], USER_ID);
    expect(isOwnOnly(grants)).toBe(true);
    expect(canRead(grants, { type: 'expense', recordedById: USER_ID })).toBe(true);
    expect(canRead(grants, { type: 'expense', recordedById: 'other' })).toBe(false);
    expect(canRead(grants, { type: 'income', recordedById: USER_ID })).toBe(false);
  });

  it('refuses editing or cancelling someone else\'s record with only the _own permission', () => {
    const mine = { type: 'expense' as const, recordedById: USER_ID };
    const theirs = { type: 'expense' as const, recordedById: 'other' };
    expect(() => assertCanActOnRow(['expense:edit_own'], USER_ID, mine, 'Edit')).not.toThrow();
    expect(() => assertCanActOnRow(['expense:edit_own'], USER_ID, theirs, 'Edit')).toThrow(/permission/);
    expect(() => assertCanActOnRow(['expense:cancel_all'], USER_ID, theirs, 'Cancel')).not.toThrow();
    expect(() => assertCanActOnRow(['transaction:cancel_all'], USER_ID, mine, 'Cancel')).toThrow(/permission/);
  });

  it('demands the permission of the row type for a write', () => {
    expect(() => assertCan(['transaction:create'], 'expense', 'Create')).toThrow(/permission/);
    expect(() => assertCan(['expense:create'], 'income', 'Create')).toThrow(/permission/);
    expect(() => assertCan(['expense:delete'], 'expense', 'Delete')).not.toThrow();
  });
});

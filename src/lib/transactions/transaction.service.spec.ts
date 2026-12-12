import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  tx: { orm: { public: { Transaction: {} } } } as Record<string, unknown>,
  lockById: vi.fn(),
  sumActiveRefunds: vi.fn(),
  earliestActiveRefundAt: vi.fn(),
  findDetailById: vi.fn(),
  listRefundsOf: vi.fn(),
  countEdits: vi.fn(),
  deleteIdempotencyKeysFor: vi.fn(),
  all: vi.fn(),
  deleteAll: vi.fn(),
  del: vi.fn(),
  validateReferences: vi.fn(),
  validatePaymentMethod: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  first: vi.fn(),
  audit: vi.fn(),
  assertOpen: vi.fn(),
}));

vi.mock('@/prisma/db', () => ({
  db: { transaction: (fn: (tx: unknown) => unknown) => fn(h.tx) },
}));
vi.mock('./repository', () => ({
  lockById: h.lockById,
  sumActiveRefunds: h.sumActiveRefunds,
  earliestActiveRefundAt: h.earliestActiveRefundAt,
  findDetailById: h.findDetailById,
  listRefundsOf: h.listRefundsOf,
  countEdits: h.countEdits,
  deleteIdempotencyKeysFor: h.deleteIdempotencyKeysFor,
  countMatching: vi.fn(),
  fetchRows: vi.fn(),
}));
vi.mock('./references', () => ({
  CHECK_ALL_ACTIVE: {},
  validateReferences: h.validateReferences,
  validatePaymentMethod: h.validatePaymentMethod,
}));
vi.mock('./audit', () => ({ recordTransactionAudit: h.audit }));
vi.mock('./reference-number.service', () => ({ nextReferenceNo: async () => 'RFD-2026-000001' }));
vi.mock('./idempotency.service', () => ({
  hashRequest: () => 'hash',
  runIdempotent: async (_tx: unknown, _ctx: unknown, work: () => Promise<unknown>) => ({
    replayed: false,
    ...((await work()) as object),
  }),
}));
vi.mock('./mapper', () => ({
  toDetail: (row: unknown) => row,
  toListItem: (row: unknown) => row,
  toRefundSummary: () => null,
}));
vi.mock('../day-closings/guard', () => ({ assertBusinessDayOpen: h.assertOpen }));
vi.mock('../dashboard/summary-cache', () => ({ invalidateDashboardSummaries: vi.fn() }));

import type { IActor } from '../common/http';

import {
  cancelTransaction,
  createRefund,
  createTransaction,
  deleteTransaction,
  editTransaction,
  getTransaction,
  listTransactions,
  statusForRefunds,
} from './transaction.service';
import { dayClosed } from '../day-closings/errors';

import { toDecimal } from './money';

const USER = 'user-1';
const audit = { actorId: USER, requestId: 'r', ip: null, platform: null, userAgent: null };
const ALL_PERMISSIONS = [
  'transaction:create',
  'transaction:edit_all',
  'transaction:cancel_all',
  'transaction:delete',
  'expense:create',
  'expense:edit_all',
  'expense:cancel_all',
  'expense:delete',
];
const actor = (permissions: string[]): IActor => ({ userId: USER, permissions, timeZone: 'UTC' });
const idem = { key: 'k', endpoint: 'POST /x' };
const PM = '0197a3c2-7b1e-7a3a-8f0e-1c2d3e4f5a6b';

const row = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'txn-1',
  type: 'income',
  status: 'completed',
  version: 1,
  total: '100.00',
  refundedAmount: '0.00',
  recordedById: USER,
  occurredAt: new Date('2026-01-01T00:00:00Z'),
  originalTransactionId: null,
  categoryId: 'c1',
  subcategoryId: null,
  itemId: null,
  customerId: null,
  quantity: '1',
  unitPrice: '100.00',
  subtotal: '100.00',
  discountAmount: '0.00',
  paymentMethodId: PM,
  remarks: null,
  printBill: false,
  referenceNo: 'INC-2026-000001',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.update.mockResolvedValue({ id: 'txn-1' });
  h.create.mockResolvedValue({ id: 'new-1' });
  h.first.mockResolvedValue(null);
  h.all.mockResolvedValue([]);
  h.tx['orm'] = {
    public: {
      Transaction: {
        create: h.create,
        where: () => ({
          update: h.update,
          first: h.first,
          all: h.all,
          deleteAll: h.deleteAll,
          delete: h.del,
        }),
      },
    },
  };
  h.findDetailById.mockImplementation(async (_host: unknown, id: string) => row({ id, type: id === 'new-1' ? 'refund' : 'income' }));
  h.countEdits.mockResolvedValue(0);
  h.listRefundsOf.mockResolvedValue([]);
  h.sumActiveRefunds.mockResolvedValue({ refundedAmount: toDecimal('0'), activeCount: 0 });
  h.earliestActiveRefundAt.mockResolvedValue(null);
  h.validateReferences.mockResolvedValue({ itemStandardCost: null });
});

describe('statusForRefunds', () => {
  it('derives the original status from the refunded amount', () => {
    expect(statusForRefunds(toDecimal('100'), toDecimal('0'))).toBe('completed');
    expect(statusForRefunds(toDecimal('100'), toDecimal('40'))).toBe('partially_refunded');
    expect(statusForRefunds(toDecimal('100'), toDecimal('100'))).toBe('refunded');
  });
});

describe('read access', () => {
  it('returns 403 for list and get without a view permission', async () => {
    await expect(listTransactions(actor(ALL_PERMISSIONS), { page: 1, limit: 20 } as never)).rejects.toMatchObject({
      status: 403,
    });
    await expect(getTransaction(actor(['transaction:create']), 'x')).rejects.toMatchObject({
      status: 403,
    });
  });

  it('hides another user\'s record under view_own as 404', async () => {
    h.findDetailById.mockResolvedValue(row({ recordedById: 'someone-else' }));
    await expect(getTransaction(actor(['transaction:view_own']), 'txn-1')).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('createTransaction validation', () => {
  const income = {
    type: 'income',
    categoryId: 'c1',
    quantity: '2',
    unitPrice: '50.00',
    paymentMethodId: PM,
  } as never;

  it('rejects an occurredAt in the future (validation failure)', async () => {
    const future = new Date(Date.now() + 3_600_000);
    await expect(
      createTransaction(actor(ALL_PERMISSIONS), audit, idem, { ...(income as object), occurredAt: future } as never),
    ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
    expect(h.create).not.toHaveBeenCalled();
  });

  it('rejects a discount above the subtotal', async () => {
    await expect(
      createTransaction(actor(ALL_PERMISSIONS), audit, idem, { ...(income as object), discountAmount: '500.00' } as never),
    ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
  });

  it('creates an income with the computed total and audits it', async () => {
    const result = await createTransaction(actor(ALL_PERMISSIONS), audit, idem, income);
    expect(result.status).toBe(201);
    expect(h.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'income', total: '100.00', status: 'completed', version: 1 }),
    );
    expect(h.audit).toHaveBeenCalledWith(
      h.tx,
      audit,
      expect.objectContaining({ action: 'transaction.created' }),
    );
  });

  it('creates an expense without a category', async () => {
    const result = await createTransaction(actor(['expense:create']), audit, idem, {
      type: 'expense',
      amount: '120.00',
      paymentMethodId: PM,
    } as never);
    expect(result.status).toBe(201);
    expect(h.validateReferences).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({ categoryId: null, subcategoryId: null }),
      expect.anything(),
    );
    expect(h.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'expense', categoryId: null, total: '120.00' }),
    );
  });

  it('refuses an expense without expense:create and an income without transaction:create', async () => {
    const expense = { type: 'expense', amount: '10.00', paymentMethodId: PM } as never;
    await expect(
      createTransaction(actor(['transaction:create']), audit, idem, expense),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      createTransaction(actor(['expense:create']), audit, idem, income),
    ).rejects.toMatchObject({ status: 403 });
    expect(h.create).not.toHaveBeenCalled();
  });

  it('rejects an expense above the maximum total', async () => {
    await expect(
      createTransaction(actor(ALL_PERMISSIONS), audit, idem, {
        type: 'expense',
        categoryId: 'c1',
        amount: '99999999999.00',
        paymentMethodId: PM,
      } as never),
    ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
  });
});

describe('createRefund', () => {
  const input = { amount: '30.00', reason: 'damaged', paymentMethodId: PM } as never;
  const call = (): ReturnType<typeof createRefund> =>
    createRefund(actor(ALL_PERMISSIONS), audit, idem, 'txn-1', input);

  it('404s when the original is missing or not visible', async () => {
    h.lockById.mockResolvedValue(null);
    await expect(call()).rejects.toMatchObject({ status: 404 });
    h.lockById.mockResolvedValue(row({ recordedById: 'other' }));
    await expect(call()).rejects.toMatchObject({ status: 404 });
  });

  it('only refunds incomes and not cancelled ones', async () => {
    h.lockById.mockResolvedValue(row({ type: 'expense' }));
    await expect(call()).rejects.toMatchObject({ code: 'REFUND_ORIGINAL_NOT_INCOME', status: 422 });
    h.lockById.mockResolvedValue(row({ status: 'cancelled' }));
    await expect(call()).rejects.toMatchObject({ code: 'REFUND_ORIGINAL_CANCELLED', status: 409 });
  });

  it('rejects an amount above what is still refundable', async () => {
    h.lockById.mockResolvedValue(row());
    h.sumActiveRefunds.mockResolvedValue({ refundedAmount: toDecimal('80'), activeCount: 1 });
    await expect(call()).rejects.toMatchObject({ code: 'REFUND_EXCEEDS_REFUNDABLE' });
  });

  it('rejects a refund dated before the original', async () => {
    h.lockById.mockResolvedValue(row());
    await expect(
      createRefund(actor(ALL_PERMISSIONS), audit, idem, 'txn-1', {
        amount: '10.00',
        reason: 'damaged',
        paymentMethodId: PM,
        occurredAt: new Date('2025-01-01T00:00:00Z'),
      } as never),
    ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
  });

  it('creates the refund, updates the original and sums refunds only once', async () => {
    h.lockById.mockResolvedValue(row());
    await call();
    expect(h.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'refund', total: '30.00', originalTransactionId: 'txn-1' }),
    );
    expect(h.update).toHaveBeenCalledWith({
      refundedAmount: '30.00',
      status: 'partially_refunded',
    });
    expect(h.sumActiveRefunds).toHaveBeenCalledTimes(1);
    expect(h.listRefundsOf).not.toHaveBeenCalled();
  });

  it('marks the original refunded when the whole total is refunded', async () => {
    h.lockById.mockResolvedValue(row());
    await createRefund(actor(ALL_PERMISSIONS), audit, idem, 'txn-1', {
      amount: '100.00',
      reason: 'all',
      paymentMethodId: PM,
    } as never);
    expect(h.update).toHaveBeenCalledWith({ refundedAmount: '100.00', status: 'refunded' });
  });
});

describe('editTransaction', () => {
  it('404s, then blocks cancelled rows and stale versions', async () => {
    h.lockById.mockResolvedValue(null);
    await expect(editTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1', { version: 1 } as never)).rejects.toMatchObject({ status: 404 });
    h.lockById.mockResolvedValue(row({ status: 'cancelled' }));
    await expect(editTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1', { version: 1 } as never)).rejects.toMatchObject({ code: 'TRANSACTION_CANCELLED' });
    h.lockById.mockResolvedValue(row({ version: 3 }));
    await expect(editTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1', { version: 1 } as never)).rejects.toMatchObject({
      code: 'TRANSACTION_VERSION_CONFLICT',
      details: { currentVersion: 3 },
    });
  });

  it('rejects fields that cannot be edited on the type', async () => {
    h.lockById.mockResolvedValue(row({ type: 'refund' }));
    await expect(
      editTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1', { version: 1, quantity: '2' } as never),
    ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
  });

  it('refuses a total below the amount already refunded', async () => {
    h.lockById.mockResolvedValue(row({ refundedAmount: '80.00', status: 'partially_refunded' }));
    await expect(
      editTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1', { version: 1, unitPrice: '50.00' } as never),
    ).rejects.toMatchObject({ code: 'TOTAL_BELOW_REFUNDED', status: 422 });
  });

  it('refuses a date after an existing refund', async () => {
    h.lockById.mockResolvedValue(row());
    h.earliestActiveRefundAt.mockResolvedValue(new Date('2026-02-01T00:00:00Z'));
    await expect(
      editTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1', {
        version: 1,
        occurredAt: new Date('2026-03-01T00:00:00Z'),
      } as never),
    ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
  });

  it('is a no-op (no write, no audit) when nothing changes', async () => {
    h.lockById.mockResolvedValue(row());
    await editTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1', { version: 1, remarks: null } as never);
    expect(h.update).not.toHaveBeenCalled();
    expect(h.audit).not.toHaveBeenCalled();
  });

  it('bumps the version and audits a real change', async () => {
    h.lockById.mockResolvedValue(row());
    await editTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1', { version: 1, remarks: 'hello' } as never);
    expect(h.update).toHaveBeenCalledWith(expect.objectContaining({ remarks: 'hello', version: 2 }));
    expect(h.audit).toHaveBeenCalledWith(
      h.tx,
      audit,
      expect.objectContaining({ action: 'transaction.updated' }),
    );
  });

  it('409s when the guarded update matches no row', async () => {
    h.lockById.mockResolvedValue(row());
    h.update.mockResolvedValue(null);
    await expect(
      editTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1', { version: 1, remarks: 'x' } as never),
    ).rejects.toMatchObject({ code: 'TRANSACTION_VERSION_CONFLICT' });
  });
});

describe('cancelTransaction', () => {
  const input = { reason: 'mistake', version: 1 } as never;

  it('404s when not found or not visible', async () => {
    h.first.mockResolvedValue(null);
    await expect(cancelTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1', input)).rejects.toMatchObject({ status: 404 });
  });

  it('rejects an already cancelled row and a stale version', async () => {
    h.first.mockResolvedValue(row());
    h.lockById.mockResolvedValue(row({ status: 'cancelled' }));
    await expect(cancelTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1', input)).rejects.toMatchObject({ code: 'TRANSACTION_ALREADY_CANCELLED' });
    h.lockById.mockResolvedValue(row({ version: 2 }));
    await expect(cancelTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1', input)).rejects.toMatchObject({ code: 'TRANSACTION_VERSION_CONFLICT' });
  });

  it('blocks cancelling an income that still has active refunds', async () => {
    h.first.mockResolvedValue(row());
    h.lockById.mockResolvedValue(row());
    h.sumActiveRefunds.mockResolvedValue({ refundedAmount: toDecimal('10'), activeCount: 1 });
    await expect(cancelTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1', input)).rejects.toMatchObject({ code: 'TRANSACTION_HAS_ACTIVE_REFUNDS' });
  });

  it('cancelling a refund recomputes the original from its remaining refunds', async () => {
    const refund = row({ id: 'rfd-1', type: 'refund', originalTransactionId: 'txn-1', total: '30.00' });
    h.first.mockResolvedValue(refund);
    h.lockById.mockImplementation(async (_h: unknown, id: string) =>
      id === 'txn-1' ? row() : refund,
    );
    h.sumActiveRefunds.mockResolvedValue({ refundedAmount: toDecimal('0'), activeCount: 0 });
    await cancelTransaction(actor(ALL_PERMISSIONS), audit, 'rfd-1', input);
    expect(h.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'cancelled' }));
    expect(h.update).toHaveBeenCalledWith({ refundedAmount: '0.00', status: 'completed' });
    expect(h.audit).toHaveBeenCalledWith(
      h.tx,
      audit,
      expect.objectContaining({ action: 'refund.cancelled' }),
    );
    expect(h.sumActiveRefunds).toHaveBeenCalledTimes(1);
  });
});

describe('deleteTransaction', () => {
  it('refuses an income that still has an active refund', async () => {
    h.first.mockResolvedValue(row());
    h.lockById.mockResolvedValue(row());
    h.all.mockResolvedValue([row({ id: 'rfd-1', type: 'refund', status: 'completed' })]);
    await expect(deleteTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1')).rejects.toMatchObject({
      code: 'TRANSACTION_HAS_REFUNDS',
    });
    expect(h.del).not.toHaveBeenCalled();
  });

  it('deletes cancelled refunds with their income and drops the idempotency keys', async () => {
    h.first.mockResolvedValue(row());
    h.lockById.mockResolvedValue(row());
    h.all.mockResolvedValue([row({ id: 'rfd-1', type: 'refund', status: 'cancelled' })]);
    await deleteTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1');
    expect(h.deleteAll).toHaveBeenCalledTimes(1);
    expect(h.del).toHaveBeenCalledTimes(1);
    expect(h.deleteIdempotencyKeysFor).toHaveBeenCalledWith(h.tx, ['txn-1', 'rfd-1']);
    expect(h.audit).toHaveBeenCalledWith(
      h.tx,
      audit,
      expect.objectContaining({
        action: 'transaction.deleted',
        metadata: expect.objectContaining({ deletedCancelledRefundIds: ['rfd-1'] }),
      }),
    );
  });

  it('recomputes a live original after its refund is deleted', async () => {
    const refund = row({ id: 'rfd-1', type: 'refund', originalTransactionId: 'txn-1' });
    h.first.mockResolvedValue(refund);
    h.lockById.mockImplementation(async (_h: unknown, id: string) =>
      id === 'txn-1' ? row({ status: 'partially_refunded' }) : refund,
    );
    h.sumActiveRefunds.mockResolvedValue({ refundedAmount: toDecimal('0'), activeCount: 0 });
    await deleteTransaction(actor(ALL_PERMISSIONS), audit, 'rfd-1');
    expect(h.update).toHaveBeenCalledWith({ refundedAmount: '0.00', status: 'completed' });
  });

  it('leaves a cancelled original cancelled when its refund is deleted', async () => {
    const refund = row({
      id: 'rfd-1',
      type: 'refund',
      status: 'cancelled',
      originalTransactionId: 'txn-1',
    });
    h.first.mockResolvedValue(refund);
    h.lockById.mockImplementation(async (_h: unknown, id: string) =>
      id === 'txn-1' ? row({ status: 'cancelled' }) : refund,
    );
    await deleteTransaction(actor(ALL_PERMISSIONS), audit, 'rfd-1');
    expect(h.update).not.toHaveBeenCalled();
    expect(h.sumActiveRefunds).not.toHaveBeenCalled();
  });
});

describe('closed business day', () => {
  const closed = (): void => {
    h.assertOpen.mockRejectedValue(dayClosed('2026-01-01'));
  };

  beforeEach(() => {
    h.assertOpen.mockReset();
    h.assertOpen.mockResolvedValue(undefined);
  });

  it('refuses to create a transaction on a closed day', async () => {
    closed();
    const input = {
      type: 'income',
      categoryId: 'c1',
      quantity: '1',
      unitPrice: '10.00',
      paymentMethodId: PM,
    } as never;
    await expect(createTransaction(actor(ALL_PERMISSIONS), audit, idem, input)).rejects.toMatchObject({
      status: 409,
      code: 'DAY_CLOSED',
    });
    expect(h.create).not.toHaveBeenCalled();
  });

  it('refuses to refund onto a closed day', async () => {
    closed();
    h.lockById.mockResolvedValue(row());
    const input = { amount: '5.00', reason: 'damaged', paymentMethodId: PM } as never;
    await expect(createRefund(actor(ALL_PERMISSIONS), audit, idem, 'txn-1', input)).rejects.toMatchObject({
      code: 'DAY_CLOSED',
    });
    expect(h.create).not.toHaveBeenCalled();
  });

  it('refuses a real edit on a closed day but lets a no-op edit through', async () => {
    h.lockById.mockResolvedValue(row());
    await editTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1', { version: 1 } as never);
    expect(h.assertOpen).not.toHaveBeenCalled();
    closed();
    await expect(
      editTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1', { version: 1, remarks: 'late fix' } as never),
    ).rejects.toMatchObject({ code: 'DAY_CLOSED' });
    expect(h.update).not.toHaveBeenCalled();
  });

  it('refuses to cancel a transaction on a closed day', async () => {
    closed();
    h.first.mockResolvedValue(row());
    h.lockById.mockResolvedValue(row());
    await expect(
      cancelTransaction(actor(ALL_PERMISSIONS), audit, 'txn-1', { reason: 'mistake', version: 1 } as never),
    ).rejects.toMatchObject({ code: 'DAY_CLOSED' });
    expect(h.update).not.toHaveBeenCalled();
  });
});

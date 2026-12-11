import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ aggregateWindows: vi.fn() }));

vi.mock('@/prisma/db', () => ({ db: {} }));
vi.mock('./repository', () => ({ aggregateWindows: h.aggregateWindows }));
vi.mock('../analytics/collection', async importOriginal => ({
  ...(await importOriginal<typeof import('../analytics/collection')>()),
  getCollection: vi.fn(async () => ({ total: (await import('../transactions/money')).ZERO, byPaymentMethod: [] })),
}));

import { invalidateDashboardSummaries } from './summary-cache';
import { mergeCollection } from '../analytics/collection';
import { buildFinancials, canSeeFinancials, getDashboardSummary } from './dashboard.service';
import type { IMethodRow } from './repository';

const zero = { income: '0', refund: '0', expense: '0' };
const row = (over: Partial<IMethodRow> & { id: string; name: string }): IMethodRow => ({
  paymentMethodId: over.id,
  paymentMethodName: over.name,
  activity: {
    transactionCount: 2,
    incomeCount: 1,
    expenseCount: 1,
    refundCount: 0,
    recordedByMeCount: 1,
  },
  current: zero,
  previous: zero,
  ...over,
});

describe('canSeeFinancials', () => {
  it('needs both analytics:view and transaction:view_all', () => {
    expect(canSeeFinancials(['analytics:view', 'transaction:view_all'])).toBe(true);
    expect(canSeeFinancials(['analytics:view'])).toBe(false);
    expect(canSeeFinancials(['transaction:view_all'])).toBe(false);
    expect(canSeeFinancials(['analytics:view', 'transaction:view_own'])).toBe(false);
  });
});

const collection = mergeCollection(
  [
    { key: 'p1', label: 'Cash', value: '100.00', count: 1, previous: '0' },
    { key: 'p2', label: 'UPI', value: '200.00', count: 1, previous: '0' },
  ],
  [{ key: 'p1', label: 'Cash', value: '10.00', count: 1, previous: '0' }],
);

describe('buildFinancials', () => {
  const rows = [
    row({
      id: 'p1',
      name: 'Cash',
      current: { income: '100.00', refund: '10.00', expense: '30.00' },
      previous: { income: '50.00', refund: '0', expense: '0' },
    }),
    row({
      id: 'p2',
      name: 'UPI',
      current: { income: '200.00', refund: '0', expense: '0' },
      previous: zero,
    }),
    row({ id: 'p3', name: 'Card', activity: { ...row({ id: 'x', name: 'x' }).activity, incomeCount: 0, refundCount: 0 } }),
  ];

  it('derives net, profit and collection exactly, sorted by amount', () => {
    const f = buildFinancials(rows, true, collection);
    expect(f.sales.value).toBe('300.00');
    expect(f.refunds.value).toBe('10.00');
    expect(f.netRevenue.value).toBe('290.00');
    expect(f.expenses.value).toBe('30.00');
    expect(f.profit.value).toBe('260.00');
    expect(f.collection.total).toBe('290.00');
    expect(f.collection.byPaymentMethod.map(m => [m.paymentMethod.name, m.amount])).toEqual([
      ['UPI', '200.00'],
      ['Cash', '90.00'],
    ]);
    expect(f.sales.direction).toBe('up');
  });

  it('leaves comparison fields null when there is no previous window', () => {
    const f = buildFinancials(rows, false, collection);
    expect(f.sales).toMatchObject({ previous: null, changePct: null, direction: null });
  });
});

describe('getDashboardSummary', () => {
  const now = new Date('2026-09-23T05:35:00Z');
  const admin = {
    userId: 'u1',
    permissions: ['dashboard:view', 'analytics:view', 'transaction:view_all'],
    timeZone: 'Asia/Kolkata',
  };

  beforeEach(() => {
    invalidateDashboardSummaries();
    h.aggregateWindows.mockReset().mockResolvedValue([row({ id: 'p1', name: 'Cash' })]);
  });

  it('rejects a future date with 422', async () => {
    await expect(
      getDashboardSummary(admin, { date: '2026-09-24', compare: 'none' }, now),
    ).rejects.toMatchObject({ status: 422 });
  });

  it('omits financials without analytics, and activity without any view permission', async () => {
    const staff = { ...admin, permissions: ['dashboard:view', 'transaction:view_own'] };
    const own = await getDashboardSummary(staff, { compare: 'none' }, now);
    expect(own.scope).toBe('own');
    expect(own.activity?.transactionCount).toBe(2);
    expect(own).not.toHaveProperty('financials');

    const none = await getDashboardSummary(
      { ...admin, permissions: ['dashboard:view'] },
      { compare: 'none' },
      now,
    );
    expect(none.scope).toBeNull();
    expect(none).not.toHaveProperty('activity');
    expect(none).not.toHaveProperty('financials');
  });

  it('caches per user/timezone but always reports the response time as asOf', async () => {
    const first = await getDashboardSummary(admin, { compare: 'none' }, now);
    const later = new Date(now.getTime() + 10_000);
    const second = await getDashboardSummary(admin, { compare: 'none' }, later);
    expect(h.aggregateWindows).toHaveBeenCalledTimes(1);
    expect(second.asOf).not.toBe(first.asOf);
    expect(new Date(second.asOf).getTime()).toBe(later.getTime());

    await getDashboardSummary({ ...admin, timeZone: 'UTC' }, { compare: 'none' }, now);
    expect(h.aggregateWindows).toHaveBeenCalledTimes(2);
    await getDashboardSummary({ ...admin, userId: 'u2' }, { compare: 'none' }, now);
    expect(h.aggregateWindows).toHaveBeenCalledTimes(3);
  });

  it('uses an empty comparison window and null previousRange for compare=none', async () => {
    const summary = await getDashboardSummary(admin, { compare: 'none' }, now);
    expect(summary.comparison).toEqual({ mode: 'none', previousRange: null });
    expect(summary.date).toBe('2026-09-23');
  });
});

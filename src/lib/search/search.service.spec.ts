import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  transactions: vi.fn(),
  customers: vi.fn(),
  items: vi.fn(),
  users: vi.fn(),
}));

vi.mock('@/prisma/db', () => ({ db: {} }));
vi.mock('./repository', () => ({
  searchTransactions: h.transactions,
  searchCustomers: h.customers,
  searchItems: h.items,
  searchUsers: h.users,
}));

import { globalSearch } from './search.service';

const actor = (permissions: string[]) => ({
  userId: 'u-me',
  permissions,
  timeZone: 'Asia/Kolkata',
});

beforeEach(() => {
  h.transactions.mockReset().mockResolvedValue([
    {
      id: 't1',
      referenceNo: 'INC-2026-000142',
      type: 'income',
      total: '450',
      occurredAt: new Date('2026-12-01T06:30:00Z'),
    },
  ]);
  h.customers.mockReset().mockResolvedValue([{ id: 'c1', name: 'Anu Joseph', phone: '+919876543210' }]);
  h.items.mockReset().mockResolvedValue([
    { id: 'i1', name: 'Pen', itemType: 'product', defaultPrice: '8.5' },
  ]);
  h.users.mockReset().mockResolvedValue([
    {
      id: 'u1',
      name: 'Anu',
      username: 'anu',
      email: null,
      phone: null,
      status: 'active',
      role: { id: 'r1', name: 'Staff' },
    },
  ]);
});

describe('globalSearch permission mapping', () => {
  it('returns no groups and runs no query without any relevant permission', async () => {
    expect(await globalSearch(actor([]), 'anu', 5)).toEqual({});
    for (const query of Object.values(h)) {
      expect(query).not.toHaveBeenCalled();
    }
  });

  it('queries and returns only the permitted groups', async () => {
    const result = await globalSearch(actor(['customer:view']), 'anu', 5);
    expect(Object.keys(result)).toEqual(['customers']);
    expect(h.customers).toHaveBeenCalledTimes(1);
    expect(h.transactions).not.toHaveBeenCalled();
    expect(h.items).not.toHaveBeenCalled();
    expect(h.users).not.toHaveBeenCalled();
  });

  it('gates items on item:view and users on user:manage', async () => {
    expect(Object.keys(await globalSearch(actor(['item:view']), 'pen', 5))).toEqual(['items']);
    expect(Object.keys(await globalSearch(actor(['user:manage']), 'anu', 5))).toEqual(['users']);
  });

  it('returns every group for a caller holding every permission', async () => {
    const all = ['transaction:view_all', 'customer:view', 'item:view', 'user:manage'];
    const result = await globalSearch(actor(all), 'anu', 5);
    expect(Object.keys(result).sort()).toEqual(['customers', 'items', 'transactions', 'users']);
  });

  it('keeps a permitted group as an empty array when nothing matches', async () => {
    h.customers.mockResolvedValue([]);
    expect((await globalSearch(actor(['customer:view']), 'zzz', 5)).customers).toEqual([]);
  });

  it('passes the limit to every query', async () => {
    const all = ['transaction:view_all', 'customer:view', 'item:view', 'user:manage'];
    await globalSearch(actor(all), 'anu', 7);
    expect(h.transactions.mock.calls[0]?.[1]).toBe(7);
    expect(h.customers.mock.calls[0]?.[1]).toBe(7);
    expect(h.items.mock.calls[0]?.[1]).toBe(7);
    expect(h.users.mock.calls[0]?.[1]).toBe(7);
  });
});

describe('transaction scope', () => {
  const grantsOf = (): unknown => h.transactions.mock.calls[0]?.[2];

  it('restricts view_own callers to their own recordings', async () => {
    await globalSearch(actor(['transaction:view_own']), 'INC', 5);
    expect(grantsOf()).toEqual([{ types: ['income', 'refund'], ownerId: 'u-me' }]);
  });

  it('does not restrict view_all callers, and view_all wins over view_own', async () => {
    await globalSearch(actor(['transaction:view_own', 'transaction:view_all']), 'INC', 5);
    expect(grantsOf()).toEqual([{ types: ['income', 'refund'], ownerId: null }]);
  });

  it('limits expense-only callers to the expense type', async () => {
    await globalSearch(actor(['expense:view_all']), 'EXP', 5);
    expect(grantsOf()).toEqual([{ types: ['expense'], ownerId: null }]);
  });

  it('keeps income and expense scopes independent', async () => {
    await globalSearch(actor(['transaction:view_all', 'expense:view_own']), 'x', 5);
    expect(grantsOf()).toEqual([
      { types: ['income', 'refund'], ownerId: null },
      { types: ['expense'], ownerId: 'u-me' },
    ]);
  });

  it('skips the transaction query when the caller holds no transaction or expense view', async () => {
    await globalSearch(actor(['expense:create']), 'x', 5);
    expect(h.transactions).not.toHaveBeenCalled();
  });
});

describe('response shape', () => {
  it('formats money as two-decimal strings and dates in the business time zone', async () => {
    const all = ['transaction:view_all', 'item:view', 'user:manage'];
    const result = await globalSearch(actor(all), 'x', 5);
    expect(result.transactions?.[0]).toEqual({
      id: 't1',
      referenceNo: 'INC-2026-000142',
      type: 'income',
      total: '450.00',
      occurredAt: '2026-12-01T12:00:00+05:30',
    });
    expect(result.items?.[0]).toEqual({ id: 'i1', name: 'Pen', type: 'product', defaultPrice: '8.50' });
    expect(result.users?.[0]?.role).toEqual({ id: 'r1', name: 'Staff' });
  });

  it('never carries fields outside the allow-list', async () => {
    h.customers.mockResolvedValue([
      { id: 'c1', name: 'Anu', phone: null, email: 'secret@example.test', notes: 'private' },
    ]);
    h.users.mockResolvedValue([
      {
        id: 'u1', name: 'A', username: 'a', email: null, phone: null, status: 'active',
        passwordHash: 'x', role: { id: 'r', name: 'Staff', experience: 'operations' },
      },
    ]);
    const result = await globalSearch(actor(['customer:view', 'user:manage']), 'a', 5);
    expect(Object.keys(result.customers?.[0] ?? {}).sort()).toEqual(['id', 'name', 'phone']);
    expect(Object.keys(result.users?.[0] ?? {}).sort()).toEqual(
      ['email', 'id', 'name', 'phone', 'role', 'status', 'username'],
    );
    expect(Object.keys(result.users?.[0]?.role ?? {}).sort()).toEqual(['id', 'name']);
  });
});

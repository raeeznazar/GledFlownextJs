import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  queryCustomerRows: vi.fn(),
  countCustomers: vi.fn(),
  recordAudit: vi.fn(),
  first: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
}));

vi.mock('@/prisma/db', () => {
  const tx = {
    orm: {
      public: {
        Customer: {
          where: () => ({ forNoKeyUpdate: () => ({ first: h.first }), first: h.first, update: h.update }),
          create: h.create,
        },
      },
    },
  };
  return { db: { ...tx, transaction: (work: (t: unknown) => unknown) => work(tx) } };
});
vi.mock('./stats.repository', () => ({
  queryCustomerRows: h.queryCustomerRows,
  countCustomers: h.countCustomers,
}));
vi.mock('../users/user-refs', () => ({ loadUserRefs: () => Promise.resolve(new Map()) }));
vi.mock('../common/audit.service', async importOriginal => ({
  ...(await importOriginal<typeof import('../common/audit.service')>()),
  recordAudit: h.recordAudit,
}));

import { createCustomer, getCustomer, listCustomers, updateCustomer } from './customer.service';

const audit = { actorId: 'u1', requestId: 'r', ip: null, platform: null, userAgent: null };
const ALL = ['customer:view', 'transaction:view_all'];
const OWN = ['customer:view', 'transaction:view_own'];

const statsRow = {
  id: 'c1',
  name: 'Anu',
  phone: '+919847011111',
  email: 'anu@example.test',
  notes: 'vip',
  status: 'active',
  createdById: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  totalPurchases: '1200.00',
  transactionCount: 3,
  firstPurchaseAt: new Date('2026-02-01T00:00:00Z'),
  lastPurchaseAt: new Date('2026-03-01T00:00:00Z'),
};
const query = {
  page: 1,
  limit: 20,
  status: 'active' as const,
  sortBy: 'totalPurchases' as const,
  sortOrder: 'desc' as const,
};

beforeEach(() => {
  vi.resetAllMocks();
  h.queryCustomerRows.mockResolvedValue([statsRow]);
  h.countCustomers.mockResolvedValue(1);
});

describe('customer stats visibility', () => {
  it('includes stats for transaction:view_all callers', async () => {
    const { items } = await listCustomers({ timeZone: 'UTC', permissions: ALL }, query);
    expect(items[0]?.stats).toMatchObject({ totalPurchases: '1200.00', transactionCount: 3 });
    expect(h.queryCustomerRows.mock.calls[0]?.[2]).toEqual({
      sortBy: 'totalPurchases',
      sortOrder: 'desc',
    });
  });

  it('omits stats and falls back to name sorting without view_all', async () => {
    const { items, meta } = await listCustomers({ timeZone: 'UTC', permissions: OWN }, query);
    expect(items[0]).not.toHaveProperty('stats');
    expect(JSON.stringify(items)).not.toContain('1200');
    expect(h.queryCustomerRows.mock.calls[0]?.[2]).toEqual({ sortBy: 'name', sortOrder: 'desc' });
    expect(meta.sortBy).toBe('name');
  });

  it('omits stats and firstPurchaseAt from the detail without view_all', async () => {
    const restricted = await getCustomer({ timeZone: 'UTC', permissions: OWN }, 'c1');
    expect(restricted).not.toHaveProperty('stats');
    expect(restricted).not.toHaveProperty('firstPurchaseAt');
    expect(restricted.notes).toBe('vip');
    const full = await getCustomer({ timeZone: 'UTC', permissions: ALL }, 'c1');
    expect(full.stats?.lastPurchaseAt).toBe('2026-03-01T00:00:00+00:00');
    expect(full.firstPurchaseAt).toBeTruthy();
  });
});

describe('customer audit PII redaction', () => {
  it('create records name but never phone/email values', async () => {
    h.first.mockResolvedValue(null);
    h.create.mockResolvedValue({
      id: 'c1',
      name: 'Anu',
      phone: '+919847011111',
      email: 'anu@example.test',
      notes: null,
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await createCustomer(audit, { name: 'Anu', phone: '+919847011111', email: 'anu@example.test' });
    const entry = h.recordAudit.mock.calls[0]?.[2];
    expect(entry.changes).toEqual({
      name: { old: null, new: 'Anu' },
      phone: { old: null, new: '[set]' },
      email: { old: null, new: '[set]' },
    });
    expect(JSON.stringify(entry)).not.toContain('9847011111');
    expect(JSON.stringify(entry)).not.toContain('anu@example');
  });

  it('update records which fields changed without values', async () => {
    h.first.mockResolvedValue({
      id: 'c1',
      name: 'Anu',
      phone: '+919847011111',
      email: 'old@example.test',
      notes: 'n',
    });
    h.update.mockResolvedValue({ name: 'Anu J' });
    await updateCustomer({ timeZone: 'UTC', permissions: ALL }, audit, 'c1', {
      name: 'Anu J',
      email: 'new@example.test',
      notes: null,
    });
    const entry = h.recordAudit.mock.calls[0]?.[2];
    expect(Object.keys(entry.changes)).toEqual(['name', 'email', 'notes']);
    expect(entry.changes.name).toEqual({ old: 'Anu', new: 'Anu J' });
    expect(entry.changes.email).toEqual({ old: '[redacted]', new: '[changed]' });
    expect(entry.changes.notes).toEqual({ old: '[redacted]', new: '[cleared]' });
    expect(JSON.stringify(entry)).not.toContain('example.test');
  });

  it('update does nothing (no audit) when no value changed', async () => {
    h.first.mockResolvedValue({ id: 'c1', name: 'Anu', phone: null, email: null, notes: null });
    await updateCustomer({ timeZone: 'UTC', permissions: ALL }, audit, 'c1', { name: 'Anu' });
    expect(h.update).not.toHaveBeenCalled();
    expect(h.recordAudit).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, vi } from 'vitest';

vi.mock('@prisma/orm-postgres/orm-client', () => ({
  and: (...parts: unknown[]) => ({ and: parts }),
  or: (...parts: unknown[]) => ({ or: parts }),
}));
vi.mock('@/prisma/db', () => ({ db: {} }));

import type { TOrmHost } from '../common/db-helpers';

import { sumNetTotal, type ITransactionFilter } from './repository';

const FILTER: ITransactionFilter = {
  access: [{ types: ['income', 'expense'], ownerId: null }] as never,
  statuses: ['completed', 'partially_refunded', 'refunded', 'cancelled'],
};

/** A host whose aggregate returns the given sums and records the predicate it was given. */
function hostWith(sums: { gross: unknown; refunded: unknown }) {
  const where = vi.fn(() => ({ aggregate: vi.fn(async () => sums) }));
  return { host: { orm: { public: { Transaction: { where } } } } as unknown as TOrmHost, where };
}

describe('sumNetTotal', () => {
  it('is gross totals minus refunds, exact to the paisa', async () => {
    const { host } = hostWith({ gross: '1000.10', refunded: '200.05' });

    expect((await sumNetTotal(host, FILTER, 'income')).toFixed(2)).toBe('800.05');
  });

  it('is zero when nothing matches (null sums)', async () => {
    const { host } = hostWith({ gross: null, refunded: null });

    expect((await sumNetTotal(host, FILTER, 'income')).toFixed(2)).toBe('0.00');
  });

  it('does not query when the filter can only match expenses', async () => {
    const { host, where } = hostWith({ gross: '5', refunded: '0' });

    const total = await sumNetTotal(host, { ...FILTER, types: ['expense'] }, 'income');

    expect(total.toFixed(2)).toBe('0.00');
    expect(where).not.toHaveBeenCalled();
  });

  it('does not query when the status filter leaves no open status', async () => {
    const { host, where } = hostWith({ gross: '5', refunded: '0' });

    const total = await sumNetTotal(host, { ...FILTER, statuses: ['cancelled'] }, 'income');

    expect(total.toFixed(2)).toBe('0.00');
    expect(where).not.toHaveBeenCalled();
  });

  it('sums expenses when asked for them, and not incomes', async () => {
    const { host, where } = hostWith({ gross: '300.00', refunded: '0' });

    const total = await sumNetTotal(host, { ...FILTER, types: ['expense'] }, 'expense');

    expect(total.toFixed(2)).toBe('300.00');
    expect(where).toHaveBeenCalledOnce();
  });
});

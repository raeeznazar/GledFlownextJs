import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  categories: vi.fn(),
  paymentMethods: vi.fn(),
  staff: vi.fn(),
}));

vi.mock('@/prisma/db', () => ({ db: {} }));
vi.mock('../categories/lookup-cache', () => ({ getCachedLookups: h.categories }));
vi.mock('./repository', () => ({
  listActivePaymentMethods: h.paymentMethods,
  listActiveStaff: h.staff,
}));

import { parseAnalyticsQuery, summaryQuerySchema, trendsQuerySchema } from '../analytics/schemas';
import { ItemType } from '../items/constants';
import { TransactionStatus, TransactionType } from '../transactions/constants';

import { STAFF_LOOKUP_PERMISSION } from './constants';
import { computeLookupVersion, getLookups } from './lookup.service';

const tree = { income: [], expense: [] };

beforeEach(() => {
  h.categories.mockReset().mockResolvedValue({ version: 'lk_x', categories: tree });
  h.paymentMethods.mockReset().mockResolvedValue([{ id: 'p1', name: 'Cash', sortOrder: 1 }]);
  h.staff.mockReset().mockResolvedValue([{ id: 'u1', name: 'Asha' }]);
});

describe('getLookups', () => {
  it('exposes the exact values of the owning modules', async () => {
    const lookups = await getLookups([]);
    expect(lookups.transactionTypes).toEqual(Object.values(TransactionType));
    expect(lookups.transactionStatuses).toEqual(Object.values(TransactionStatus));
    expect(lookups.itemTypes).toEqual(Object.values(ItemType));
    expect(lookups.compareOptions).toEqual(['previous_period', 'previous_year', 'none']);
    expect(lookups.granularities).toEqual(['day', 'week', 'month', 'year']);
    expect(lookups.datePresets).toHaveLength(10);
  });

  it('only offers analytics values that the analytics schemas accept', async () => {
    const lookups = await getLookups([]);
    for (const preset of lookups.datePresets) {
      expect(() => parseAnalyticsQuery(summaryQuerySchema, new URLSearchParams({ datePreset: preset }))).not.toThrow();
    }
    for (const compare of lookups.compareOptions) {
      expect(() => parseAnalyticsQuery(summaryQuerySchema, new URLSearchParams({ compare }))).not.toThrow();
    }
    for (const granularity of lookups.granularities) {
      expect(() => parseAnalyticsQuery(trendsQuerySchema, new URLSearchParams({ granularity }))).not.toThrow();
    }
  });

  it('omits staff, and never queries users, without user:manage', async () => {
    const lookups = await getLookups(['transaction:view_all']);
    expect('staff' in lookups).toBe(false);
    expect(h.staff).not.toHaveBeenCalled();
  });

  it('includes id + name staff options with user:manage', async () => {
    const lookups = await getLookups([STAFF_LOOKUP_PERMISSION]);
    expect(lookups.staff).toEqual([{ id: 'u1', name: 'Asha' }]);
  });

  it('gives different audiences different versions, and the same audience a stable one', async () => {
    const staffView = await getLookups([]);
    const adminView = await getLookups([STAFF_LOOKUP_PERMISSION]);
    expect(adminView.version).not.toBe(staffView.version);
    expect((await getLookups([])).version).toBe(staffView.version);
    expect(staffView.version).toMatch(/^lk_[0-9a-f]{16}$/);
  });

  it('changes the version when payment methods or staff change', async () => {
    const before = (await getLookups([STAFF_LOOKUP_PERMISSION])).version;
    h.paymentMethods.mockResolvedValue([{ id: 'p1', name: 'Cash', sortOrder: 2 }]);
    const afterPayment = (await getLookups([STAFF_LOOKUP_PERMISSION])).version;
    expect(afterPayment).not.toBe(before);
    h.staff.mockResolvedValue([]);
    expect((await getLookups([STAFF_LOOKUP_PERMISSION])).version).not.toBe(afterPayment);
  });
});

describe('computeLookupVersion', () => {
  it('is deterministic for equal content', async () => {
    const lookups = await getLookups([]);
    const { version, ...payload } = lookups;
    expect(computeLookupVersion(payload)).toBe(version);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';

import { exportQuerySchema, isValidDateBoundary, isValidIsoDateTime, listQuerySchema } from './schemas';
import { expenseCreateSchema, incomeCreateSchema } from './schemas';

const UUID = '0197a3c2-7b1e-7a3a-8f0e-1c2d3e4f5a6b';
const parse = (query: Record<string, string | undefined>): ReturnType<typeof listQuerySchema.safeParse> =>
  listQuerySchema.safeParse(query);

describe('date boundaries', () => {
  it('accepts real dates and offset date-times', () => {
    expect(isValidDateBoundary('2028-02-29')).toBe(true);
    expect(isValidDateBoundary('2026-09-23T10:42:30+05:30')).toBe(true);
    expect(isValidDateBoundary('2026-09-23T10:42Z')).toBe(true);
  });

  it('rejects impossible calendar dates instead of rolling them over', () => {
    expect(isValidDateBoundary('2026-02-30')).toBe(false);
    expect(isValidDateBoundary('2026-13-01')).toBe(false);
    expect(isValidDateBoundary('2026-02-30T10:00:00Z')).toBe(false);
  });

  it('rejects date-times that match the pattern but are not instants', () => {
    expect(isValidIsoDateTime('2026-09-23T25:00:00Z')).toBe(false);
    expect(isValidIsoDateTime('2026-09-23T10:61:00Z')).toBe(false);
    expect(isValidIsoDateTime('2026-09-23T10:00:00')).toBe(false);
  });

  it('turns a bad dateFrom/dateTo into a validation failure (400), not a crash', () => {
    expect(parse({ dateFrom: '2026-02-30' }).success).toBe(false);
    expect(parse({ dateTo: '2026-09-23T25:00:00Z' }).success).toBe(false);
    expect(exportQuerySchema.safeParse({ format: 'csv', dateFrom: '2026-02-30' }).success).toBe(
      false,
    );
  });

  it('rejects dateFrom after dateTo and a preset combined with explicit dates', () => {
    expect(parse({ dateFrom: '2026-09-10', dateTo: '2026-09-01' }).success).toBe(false);
    expect(parse({ datePreset: 'today', dateFrom: '2026-09-01' }).success).toBe(false);
  });
});

describe('list query (list-pagination checklist)', () => {
  it('applies defaults and accepts custom paging', () => {
    const parsed = parse({});
    expect(parsed.success && [parsed.data.page, parsed.data.limit]).toEqual([1, 20]);
    const custom = parse({ page: '3', limit: '100' });
    expect(custom.success && [custom.data.page, custom.data.limit]).toEqual([3, 100]);
  });

  it('rejects out-of-range or malformed paging with a validation failure', () => {
    for (const bad of [{ page: '0' }, { limit: '0' }, { limit: '101' }, { page: 'x' }, { limit: '-1' }]) {
      expect(parse(bad).success).toBe(false);
    }
  });

  it('rejects a search that is too short and treats a blank one as absent', () => {
    expect(parse({ search: 'a' }).success).toBe(false);
    const blank = parse({ search: '   ' });
    expect(blank.success && blank.data.search).toBeUndefined();
    const ok = parse({ search: ' ab ' });
    expect(ok.success && ok.data.search).toBe('ab');
  });

  it('whitelists sortBy / sortOrder and unknown enum values', () => {
    for (const sortBy of ['occurredAt', 'total', 'createdAt', 'referenceNo']) {
      expect(parse({ sortBy, sortOrder: 'asc' }).success).toBe(true);
    }
    expect(parse({ sortBy: 'password' }).success).toBe(false);
    expect(parse({ sortOrder: 'sideways' }).success).toBe(false);
    expect(parse({ status: 'completed,bogus' }).success).toBe(false);
  });

  it('parses csv filters, validates uuids and caps the value count', () => {
    const ok = parse({ type: 'income,expense', categoryId: `${UUID},${UUID}` });
    expect(ok.success && ok.data.type).toEqual(['income', 'expense']);
    expect(parse({ categoryId: 'not-a-uuid' }).success).toBe(false);
    expect(parse({ type: '' }).success).toBe(false);
    const many = Array.from({ length: 101 }, () => UUID).join(',');
    expect(parse({ categoryId: many }).success).toBe(false);
  });

  it('parses refundable as a boolean and ignores unknown params', () => {
    const yes = parse({ refundable: 'true', foo: 'bar' });
    expect(yes.success && yes.data.refundable).toBe(true);
    const no = parse({ refundable: 'false' });
    expect(no.success && no.data.refundable).toBe(false);
    expect(parse({ refundable: 'maybe' }).success).toBe(false);
  });
});

describe('occurredAt', () => {
  const base = {
    type: 'income',
    categoryId: UUID,
    quantity: '1',
    unitPrice: '10.00',
    paymentMethodId: UUID,
  };
  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejects a future date beyond the tolerance and accepts one within it', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-23T10:00:00Z'));
    const within = incomeCreateSchema.safeParse({ ...base, occurredAt: '2026-09-23T10:04:00Z' });
    expect(within.success).toBe(true);
    const beyond = incomeCreateSchema.safeParse({ ...base, occurredAt: '2026-09-23T10:06:00Z' });
    expect(beyond.success).toBe(false);
  });

  it('rejects an impossible date-time', () => {
    expect(incomeCreateSchema.safeParse({ ...base, occurredAt: '2026-02-30T10:00:00Z' }).success).toBe(false);
  });
});

describe('expenseCreateSchema', () => {
  const base = { type: 'expense', amount: '120.00', paymentMethodId: UUID };

  it('accepts an expense with no category or subcategory', () => {
    expect(expenseCreateSchema.safeParse(base).success).toBe(true);
    expect(expenseCreateSchema.safeParse({ ...base, categoryId: null, subcategoryId: null }).success).toBe(true);
  });

  it('still requires a positive amount', () => {
    expect(expenseCreateSchema.safeParse({ ...base, amount: '0' }).success).toBe(false);
    expect(expenseCreateSchema.safeParse({ ...base, amount: undefined }).success).toBe(false);
  });
});

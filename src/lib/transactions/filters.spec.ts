import { describe, expect, it } from 'vitest';

import { resolveFilters } from './filters';
import type { IAccessGrant } from './scope.service';
import type { TListQuery } from './schemas';

const USER = '0197a3c2-7b1e-7a3a-8f0e-1c2d3e4f5a6b';
const OTHER = '0197a3c2-7b1e-7a3a-8f0e-1c2d3e4f5a6c';
const OWN: IAccessGrant[] = [{ types: ['income', 'refund'], ownerId: USER }];
const ALL: IAccessGrant[] = [{ types: ['income', 'refund'], ownerId: null }];
const query = (over: Partial<TListQuery> = {}): TListQuery =>
  ({ page: 1, limit: 20, ...over }) as TListQuery;

describe('resolveFilters scope', () => {
  it('pins an own-scope caller to their records and ignores recordedById', () => {
    const { filter, applied } = resolveFilters(query({ recordedById: [OTHER] }), OWN, USER, 'UTC');
    expect(filter.access).toEqual(OWN);
    expect(filter.recordedByIds).toBeUndefined();
    expect(applied['recordedById']).toEqual([USER]);
  });

  it('leaves an all-scope caller unrestricted and honours recordedById', () => {
    const { filter, applied } = resolveFilters(query({ recordedById: [OTHER] }), ALL, USER, 'UTC');
    expect(filter.access).toEqual(ALL);
    expect(filter.recordedByIds).toEqual([OTHER]);
    expect(applied['recordedById']).toEqual([OTHER]);
  });

  it('defaults statuses to everything but draft and sorts by occurredAt desc', () => {
    const { filter, sort, applied } = resolveFilters(query(), ALL, USER, 'UTC');
    expect(filter.statuses).not.toContain('draft');
    expect(applied['status']).toEqual(filter.statuses);
    expect(sort).toEqual({ sortBy: 'occurredAt', sortOrder: 'desc' });
  });
});

describe('resolveFilters refundable', () => {
  it('passes true and false through and echoes what is applied', () => {
    for (const refundable of [true, false]) {
      const { filter, applied } = resolveFilters(query({ refundable }), ALL, USER, 'UTC');
      expect(filter.refundable).toBe(refundable);
      expect(applied['refundable']).toBe(refundable);
    }
  });

  it('applies nothing when absent', () => {
    const { filter, applied } = resolveFilters(query(), ALL, USER, 'UTC');
    expect(filter.refundable).toBeUndefined();
    expect('refundable' in applied).toBe(false);
  });
});

describe('resolveFilters dates', () => {
  it('treats a date-only dateTo as inclusive of that local day', () => {
    const { filter } = resolveFilters(
      query({ dateFrom: '2026-09-01', dateTo: '2026-09-30' }),
      ALL,
      USER,
      'Asia/Kolkata',
    );
    expect(filter.from?.toISOString()).toBe('2026-08-31T18:30:00.000Z');
    expect(filter.toExclusive?.toISOString()).toBe('2026-09-30T18:30:00.000Z');
    expect(filter.toInclusive).toBeNull();
  });

  it('keeps an exact date-time dateTo inclusive', () => {
    const { filter } = resolveFilters(
      query({ dateTo: '2026-09-30T10:00:00Z' }),
      ALL,
      USER,
      'UTC',
    );
    expect(filter.toInclusive?.toISOString()).toBe('2026-09-30T10:00:00.000Z');
    expect(filter.toExclusive).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';

import { bucketLabel, bucketStarts, countBuckets, lastMonthKeys } from './buckets';

describe('buckets', () => {
  it('day buckets cover every day inclusive', () => {
    expect(bucketStarts('2026-02-27', '2026-03-02', 'day')).toEqual(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02']);
    expect(countBuckets('2026-02-27', '2026-03-02', 'day')).toBe(4);
  });

  it('leap day exists in 2028', () => {
    expect(bucketStarts('2028-02-28', '2028-03-01', 'day')).toContain('2028-02-29');
  });

  it('week buckets start on Monday, including the Monday before the range', () => {
    // 2026-09-23 is a Wednesday; its Monday is 2026-09-21.
    expect(bucketStarts('2026-09-01', '2026-09-23', 'week')).toEqual([
      '2026-08-31', '2026-09-07', '2026-09-14', '2026-09-21',
    ]);
    expect(countBuckets('2026-09-01', '2026-09-23', 'week')).toBe(4);
  });

  it('month and year buckets align to the first day', () => {
    expect(bucketStarts('2025-11-15', '2026-02-10', 'month')).toEqual(['2025-11-01', '2025-12-01', '2026-01-01', '2026-02-01']);
    expect(bucketStarts('2024-06-01', '2026-01-01', 'year')).toEqual(['2024-01-01', '2025-01-01', '2026-01-01']);
    expect(countBuckets('2025-11-15', '2026-02-10', 'month')).toBe(4);
    expect(countBuckets('2024-06-01', '2026-01-01', 'year')).toBe(3);
  });

  it('countBuckets agrees with bucketStarts', () => {
    for (const g of ['day', 'week', 'month', 'year'] as const) {
      expect(countBuckets('2024-12-30', '2026-03-05', g)).toBe(bucketStarts('2024-12-30', '2026-03-05', g).length);
    }
  });

  it('labels', () => {
    expect(bucketLabel('2026-09-01', 'day')).toBe('1 Sep');
    expect(bucketLabel('2026-09-01', 'month')).toBe('Sep 2026');
    expect(bucketLabel('2026-01-01', 'year')).toBe('2026');
  });

  it('lastMonthKeys returns 12 months ending now, across a year boundary', () => {
    const keys = lastMonthKeys({ year: 2026, month: 2, day: 10 }, 12);
    expect(keys).toHaveLength(12);
    expect(keys[0]).toBe('2025-03');
    expect(keys[11]).toBe('2026-02');
  });
});

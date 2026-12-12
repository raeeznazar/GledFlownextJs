import { describe, expect, it } from 'vitest';

import { resolveAnalyticsRanges } from './date-range';

const TZ = 'Asia/Kolkata';
// 2026-09-23 11:00 IST
const NOW = new Date('2026-09-23T05:30:00Z');

const resolve = (query: Parameters<typeof resolveAnalyticsRanges>[0], now = NOW) =>
  resolveAnalyticsRanges(query, TZ, now);

describe('resolveAnalyticsRanges', () => {
  it('this_month runs to today and compares the same elapsed days of last month (spec example)', () => {
    const { range, compareRange } = resolve({ datePreset: 'this_month', compare: 'previous_period' });
    expect([range.from, range.to, range.label, range.days]).toEqual(['2026-09-01', '2026-09-23', 'This month', 23]);
    expect([compareRange?.from, compareRange?.to, compareRange?.mode]).toEqual(['2026-08-01', '2026-08-23', 'previous_period']);
  });

  it('uses the business timezone for UTC boundaries', () => {
    const { range } = resolve({ datePreset: 'today', compare: 'none' });
    expect(range.fromInstant.toISOString()).toBe('2026-09-22T18:30:00.000Z');
    expect(range.toInstant.toISOString()).toBe('2026-09-23T18:30:00.000Z');
  });

  it('treats 00:30 IST as the new business day even though UTC is still yesterday', () => {
    const { range } = resolve({ datePreset: 'today', compare: 'none' }, new Date('2026-09-22T19:00:00Z'));
    expect(range.from).toBe('2026-09-23');
  });

  it('weeks start Monday and this_week is week-to-date', () => {
    const { range, compareRange } = resolve({ datePreset: 'this_week', compare: 'previous_period' });
    expect([range.from, range.to]).toEqual(['2026-09-21', '2026-09-23']);
    expect([compareRange?.from, compareRange?.to]).toEqual(['2026-09-14', '2026-09-16']);
  });

  it('last_month and last_year are whole calendar units', () => {
    expect(resolve({ datePreset: 'last_month', compare: 'none' }).range).toMatchObject({ from: '2026-08-01', to: '2026-08-31', days: 31 });
    expect(resolve({ datePreset: 'last_year', compare: 'none' }).range).toMatchObject({ from: '2025-01-01', to: '2025-12-31', days: 365 });
  });

  it('last_month in January rolls into the previous year', () => {
    const { range } = resolve({ datePreset: 'last_month', compare: 'none' }, new Date('2026-01-15T06:00:00Z'));
    expect([range.from, range.to]).toEqual(['2025-12-01', '2025-12-31']);
  });

  it('rolling presets compare with the equally long window before them', () => {
    const { range, compareRange } = resolve({ datePreset: 'last_30_days', compare: 'previous_period' });
    expect([range.from, range.to, range.days]).toEqual(['2026-08-25', '2026-09-23', 30]);
    expect([compareRange?.from, compareRange?.to, compareRange?.days]).toEqual(['2026-07-26', '2026-08-24', 30]);
  });

  it('previous_year shifts both ends and clamps 29 Feb', () => {
    const leap = resolve(
      { dateFrom: '2024-02-01', dateTo: '2024-02-29', compare: 'previous_year' },
      NOW,
    );
    expect([leap.compareRange?.from, leap.compareRange?.to]).toEqual(['2023-02-01', '2023-02-28']);
    expect(leap.range.days).toBe(29);
  });

  it('compare=none has no comparison window', () => {
    expect(resolve({ datePreset: 'today', compare: 'none' }).compareRange).toBeNull();
  });

  it('custom ranges are inclusive, labelled and clamped to today', () => {
    const { range } = resolve({ dateFrom: '2026-09-20', dateTo: '2026-12-31', compare: 'none' });
    expect([range.from, range.to, range.label, range.days]).toEqual(['2026-09-20', '2026-09-23', 'Custom range', 4]);
  });

  it('a custom range crossing a year boundary keeps the right day count', () => {
    expect(resolve({ dateFrom: '2025-12-30', dateTo: '2026-01-02', compare: 'none' }).range.days).toBe(4);
  });

  it('rejects an inverted range and a range starting in the future', () => {
    expect(() => resolve({ dateFrom: '2026-09-10', dateTo: '2026-09-01', compare: 'none' })).toThrow();
    expect(() => resolve({ dateFrom: '2026-10-01', dateTo: '2026-10-05', compare: 'none' })).toThrow();
  });

  it('defaults to this_month when nothing is sent', () => {
    expect(resolve({ compare: 'none' }).range.label).toBe('This month');
  });
  describe('29 February', () => {
    it('this_year on 29 Feb compares with 1 Jan to 28 Feb of the previous year', () => {
      const { range, compareRange } = resolve(
        { datePreset: 'this_year', compare: 'previous_period' },
        new Date('2028-02-29T06:00:00Z'),
      );
      expect([range.from, range.to, range.days]).toEqual(['2028-01-01', '2028-02-29', 60]);
      expect([compareRange?.from, compareRange?.to, compareRange?.days]).toEqual(['2027-01-01', '2027-02-28', 59]);
    });

    it('previous_year of a single 29 Feb day is 28 Feb, and of 28 Feb stays 28 Feb', () => {
      const leapDay = resolve({ dateFrom: '2028-02-29', dateTo: '2028-02-29', compare: 'previous_year' }, new Date('2028-03-05T06:00:00Z'));
      expect([leapDay.compareRange?.from, leapDay.compareRange?.to]).toEqual(['2027-02-28', '2027-02-28']);
      const plain = resolve({ dateFrom: '2027-02-28', dateTo: '2027-02-28', compare: 'previous_year' }, new Date('2027-03-05T06:00:00Z'));
      expect([plain.compareRange?.from, plain.compareRange?.to]).toEqual(['2026-02-28', '2026-02-28']);
    });

    it('this_month on 29-31 Mar compares with the same elapsed days, capped at the end of February', () => {
      const { compareRange } = resolve(
        { datePreset: 'this_month', compare: 'previous_period' },
        new Date('2028-03-31T06:00:00Z'),
      );
      expect([compareRange?.from, compareRange?.to]).toEqual(['2028-02-01', '2028-02-29']);
    });
  });

  describe('daylight saving and midnight', () => {
    const NY = 'America/New_York';
    const inNy = (query: Parameters<typeof resolveAnalyticsRanges>[0], now: Date) =>
      resolveAnalyticsRanges(query, NY, now);

    it('a spring-forward day is 23 hours long and starts at local midnight', () => {
      const { range } = inNy({ datePreset: 'today', compare: 'none' }, new Date('2026-03-08T17:00:00Z'));
      expect(range.fromInstant.toISOString()).toBe('2026-03-08T05:00:00.000Z');
      expect(range.toInstant.toISOString()).toBe('2026-03-09T04:00:00.000Z');
      expect(range.days).toBe(1);
    });

    it('a fall-back day is 25 hours long', () => {
      const { range } = inNy({ datePreset: 'today', compare: 'none' }, new Date('2026-11-01T17:00:00Z'));
      expect(range.toInstant.getTime() - range.fromInstant.getTime()).toBe(25 * 3_600_000);
    });

    it('a range across the change keeps whole business days and a contiguous comparison window', () => {
      const { range, compareRange } = inNy(
        { dateFrom: '2026-03-07', dateTo: '2026-03-09', compare: 'previous_period' },
        new Date('2026-03-20T12:00:00Z'),
      );
      expect(range.days).toBe(3);
      expect([compareRange?.from, compareRange?.to]).toEqual(['2026-03-04', '2026-03-06']);
      expect(compareRange?.toInstant.toISOString()).toBe(range.fromInstant.toISOString());
    });

    it('treats 23:30 local as the same business day as the preceding afternoon', () => {
      const lateEvening = new Date('2026-03-09T03:30:00Z'); // 23:30 EDT on 8 March
      expect(inNy({ datePreset: 'today', compare: 'none' }, lateEvening).range.from).toBe('2026-03-08');
    });
  });
});

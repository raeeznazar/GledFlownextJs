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
});

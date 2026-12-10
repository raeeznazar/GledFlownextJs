import { describe, expect, it } from 'vitest';

import { resolvePreset, startOfZonedDay, toZonedIso, yearInZone } from './date-range';

const KOLKATA = 'Asia/Kolkata';
// 2026-09-23 02:00 in Kolkata is still 2026-09-22 20:30 UTC.
const NOW = new Date('2026-09-22T21:00:00Z');

describe('date-range (business timezone)', () => {
  it('starts a day at the zone midnight', () => {
    expect(startOfZonedDay({ year: 2026, month: 9, day: 23 }, KOLKATA).toISOString()).toBe(
      '2026-09-22T18:30:00.000Z',
    );
  });

  it('resolves "today" in the business timezone, not UTC', () => {
    const range = resolvePreset('today', KOLKATA, NOW);
    expect(range.dateFrom).toBe('2026-09-23');
    expect(range.from?.toISOString()).toBe('2026-09-22T18:30:00.000Z');
    expect(range.toExclusive?.toISOString()).toBe('2026-09-23T18:30:00.000Z');
  });

  it('resolves weeks starting Monday', () => {
    const range = resolvePreset('this_week', KOLKATA, NOW); // Wed 23 Sep 2026
    expect([range.dateFrom, range.dateTo]).toEqual(['2026-09-21', '2026-09-27']);
    const last = resolvePreset('last_week', KOLKATA, NOW);
    expect([last.dateFrom, last.dateTo]).toEqual(['2026-09-14', '2026-09-20']);
  });

  it('resolves rolling and calendar presets', () => {
    const at = (preset: Parameters<typeof resolvePreset>[0]): string[] => {
      const range = resolvePreset(preset, KOLKATA, NOW);
      return [range.dateFrom ?? '', range.dateTo ?? ''];
    };
    expect(at('yesterday')).toEqual(['2026-09-22', '2026-09-22']);
    expect(at('last_7_days')).toEqual(['2026-09-17', '2026-09-23']);
    expect(at('last_30_days')).toEqual(['2026-08-25', '2026-09-23']);
    expect(at('this_month')).toEqual(['2026-09-01', '2026-09-30']);
    expect(at('last_month')).toEqual(['2026-08-01', '2026-08-31']);
    expect(at('this_year')).toEqual(['2026-01-01', '2026-12-31']);
    expect(at('last_year')).toEqual(['2025-01-01', '2025-12-31']);
  });

  it('wraps last_month across a year boundary', () => {
    const range = resolvePreset('last_month', KOLKATA, new Date('2026-01-15T00:00:00Z'));
    expect([range.dateFrom, range.dateTo]).toEqual(['2025-12-01', '2025-12-31']);
  });

  it('renders timestamps with the business-local offset', () => {
    expect(toZonedIso(new Date('2026-09-23T05:12:30Z'), KOLKATA)).toBe('2026-09-23T10:42:30+05:30');
    expect(toZonedIso(new Date('2026-09-23T05:12:30Z'), 'UTC')).toBe('2026-09-23T05:12:30+00:00');
  });

  it('uses the business-local year for references', () => {
    expect(yearInZone(new Date('2026-12-31T19:00:00Z'), KOLKATA)).toBe(2027);
  });
});

import { describe, expect, it } from 'vitest';

import {
  AnalyticsRange,
  analyticsRangeParams,
  customRangeLabel,
  granularityForCustomRange,
  resolveAnalyticsRangeFilter,
  trendGranularityFor,
  trendSubtitle,
} from './date-range-options';

// Fixed instant so day-math assertions never flap across runs.
const NOW = new Date(2026, 11, 15); // 2026-12-15, local time

describe('analyticsRangeParams', () => {
  it('maps the calendar options onto the backend datePreset values', () => {
    expect(analyticsRangeParams(AnalyticsRange.ThisWeek, NOW)).toEqual({ datePreset: 'this_week' });
    expect(analyticsRangeParams(AnalyticsRange.ThisMonth, NOW)).toEqual({ datePreset: 'this_month' });
    expect(analyticsRangeParams(AnalyticsRange.ThisYear, NOW)).toEqual({ datePreset: 'this_year' });
    expect(analyticsRangeParams(AnalyticsRange.Last7Days, NOW)).toEqual({ datePreset: 'last_7_days' });
    expect(analyticsRangeParams(AnalyticsRange.Last30Days, NOW)).toEqual({
      datePreset: 'last_30_days',
    });
  });

  it('computes an inclusive rolling window ending today for the options with no backend preset', () => {
    expect(analyticsRangeParams(AnalyticsRange.Last12Weeks, NOW)).toEqual({
      dateFrom: '2026-09-23',
      dateTo: '2026-12-15',
    });
    expect(analyticsRangeParams(AnalyticsRange.Last6Months, NOW)).toEqual({
      dateFrom: '2026-06-16',
      dateTo: '2026-12-15',
    });
    expect(analyticsRangeParams(AnalyticsRange.Last1Year, NOW)).toEqual({
      dateFrom: '2025-12-16',
      dateTo: '2026-12-15',
    });
    expect(analyticsRangeParams(AnalyticsRange.Last5Years, NOW)).toEqual({
      dateFrom: '2021-12-16',
      dateTo: '2026-12-15',
    });
  });
});

describe('trendGranularityFor', () => {
  it('picks a bucket size that keeps the chart readable for each option', () => {
    expect(trendGranularityFor(AnalyticsRange.ThisWeek)).toBe('day');
    expect(trendGranularityFor(AnalyticsRange.ThisMonth)).toBe('day');
    expect(trendGranularityFor(AnalyticsRange.Last7Days)).toBe('day');
    expect(trendGranularityFor(AnalyticsRange.Last30Days)).toBe('day');
    expect(trendGranularityFor(AnalyticsRange.Last12Weeks)).toBe('week');
    expect(trendGranularityFor(AnalyticsRange.ThisYear)).toBe('month');
    expect(trendGranularityFor(AnalyticsRange.Last6Months)).toBe('month');
    expect(trendGranularityFor(AnalyticsRange.Last1Year)).toBe('month');
    expect(trendGranularityFor(AnalyticsRange.Last5Years)).toBe('year');
  });
});

describe('trendSubtitle', () => {
  it('names the bucket size and the option label', () => {
    expect(trendSubtitle(AnalyticsRange.ThisWeek)).toBe('Daily totals for this week.');
    expect(trendSubtitle(AnalyticsRange.Last12Weeks)).toBe('Weekly totals for last 12 weeks.');
    expect(trendSubtitle(AnalyticsRange.ThisYear)).toBe('Monthly totals for this year.');
    expect(trendSubtitle(AnalyticsRange.Last5Years)).toBe('Yearly totals for last 5 years.');
  });
});

describe('granularityForCustomRange', () => {
  it('picks day/month/year the same way RPT-01 does', () => {
    expect(granularityForCustomRange('2026-12-01', '2026-12-15')).toBe('day'); // 15 days
    expect(granularityForCustomRange('2026-01-01', '2026-03-01')).toBe('month'); // 60 days
    expect(granularityForCustomRange('2020-01-01', '2026-12-15')).toBe('year'); // ~7 years
  });
});

describe('customRangeLabel', () => {
  it('formats both ends as short dates', () => {
    expect(customRangeLabel('2026-01-01', '2026-03-15')).toBe('1 Jan 2026 – 15 Mar 2026');
  });
});

describe('resolveAnalyticsRangeFilter', () => {
  it('resolves a preset exactly like analyticsRangeParams/trendGranularityFor', () => {
    expect(resolveAnalyticsRangeFilter({ custom: false, preset: AnalyticsRange.ThisWeek }, NOW)).toEqual({
      params: { datePreset: 'this_week' },
      granularity: 'day',
      periodLabel: 'this week',
    });
  });

  it('is null and unfetchable while a custom range is incomplete', () => {
    expect(resolveAnalyticsRangeFilter({ custom: true }, NOW).params).toBeNull();
    expect(resolveAnalyticsRangeFilter({ custom: true, from: '2026-01-01' }, NOW).params).toBeNull();
  });

  it('resolves a complete custom range to an explicit dateFrom/dateTo', () => {
    expect(
      resolveAnalyticsRangeFilter({ custom: true, from: '2026-01-01', to: '2026-01-15' }, NOW),
    ).toEqual({
      params: { dateFrom: '2026-01-01', dateTo: '2026-01-15' },
      granularity: 'day',
      periodLabel: '1 Jan 2026 – 15 Jan 2026',
    });
  });
});

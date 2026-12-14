/** The Analytics overview page's date-range filter: named options mapped to API query params. */

import type { AnalyticsRangeQueryParams, TrendGranularity } from '@/types/analytics';

const pad = (value: number): string => String(value).padStart(2, '0');

/** Local-time `YYYY-MM-DD` (never UTC: avoids shifting the day near midnight). */
const toDay = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export const AnalyticsRange = {
  ThisWeek: 'this_week',
  ThisMonth: 'this_month',
  ThisYear: 'this_year',
  Last7Days: 'last_7_days',
  Last30Days: 'last_30_days',
  Last12Weeks: 'last_12_weeks',
  Last6Months: 'last_6_months',
  Last1Year: 'last_1_year',
  Last5Years: 'last_5_years',
} as const;
export type TAnalyticsRange = (typeof AnalyticsRange)[keyof typeof AnalyticsRange];

export const ANALYTICS_RANGE_OPTIONS: { value: TAnalyticsRange; label: string }[] = [
  { value: AnalyticsRange.ThisWeek, label: 'This week' },
  { value: AnalyticsRange.ThisMonth, label: 'This month' },
  { value: AnalyticsRange.ThisYear, label: 'This year' },
  { value: AnalyticsRange.Last7Days, label: 'Last 7 days' },
  { value: AnalyticsRange.Last30Days, label: 'Last 30 days' },
  { value: AnalyticsRange.Last12Weeks, label: 'Last 12 weeks' },
  { value: AnalyticsRange.Last6Months, label: 'Last 6 months' },
  { value: AnalyticsRange.Last1Year, label: 'Last 1 year' },
  { value: AnalyticsRange.Last5Years, label: 'Last 5 years' },
];

export const DEFAULT_ANALYTICS_RANGE: TAnalyticsRange = AnalyticsRange.ThisMonth;

interface IRollingWindow {
  /** Calendar unit subtracted from today to get the inclusive start day. */
  readonly unit: 'days' | 'months' | 'years';
  readonly amount: number;
}

type TRangeConfig =
  | { readonly kind: 'preset'; readonly preset: string; readonly granularity: TrendGranularity }
  | { readonly kind: 'rolling'; readonly window: IRollingWindow; readonly granularity: TrendGranularity };

/**
 * `this_week`/`this_month`/`this_year`/`last_7_days`/`last_30_days` map onto the backend's own
 * `datePreset` enum. The remaining options have no backend preset, so this page sends an explicit
 * `dateFrom`/`dateTo` window ending today instead (the backend accepts either, spec ANL-01).
 */
const RANGE_CONFIG: Record<TAnalyticsRange, TRangeConfig> = {
  [AnalyticsRange.ThisWeek]: { kind: 'preset', preset: 'this_week', granularity: 'day' },
  [AnalyticsRange.ThisMonth]: { kind: 'preset', preset: 'this_month', granularity: 'day' },
  [AnalyticsRange.ThisYear]: { kind: 'preset', preset: 'this_year', granularity: 'month' },
  [AnalyticsRange.Last7Days]: { kind: 'preset', preset: 'last_7_days', granularity: 'day' },
  [AnalyticsRange.Last30Days]: { kind: 'preset', preset: 'last_30_days', granularity: 'day' },
  [AnalyticsRange.Last12Weeks]: {
    kind: 'rolling',
    window: { unit: 'days', amount: 12 * 7 - 1 },
    granularity: 'week',
  },
  [AnalyticsRange.Last6Months]: {
    kind: 'rolling',
    window: { unit: 'months', amount: 6 },
    granularity: 'month',
  },
  [AnalyticsRange.Last1Year]: {
    kind: 'rolling',
    window: { unit: 'years', amount: 1 },
    granularity: 'month',
  },
  [AnalyticsRange.Last5Years]: {
    kind: 'rolling',
    window: { unit: 'years', amount: 5 },
    granularity: 'year',
  },
};

function startOfRollingWindow(today: Date, window: IRollingWindow): Date {
  const start = new Date(today);
  if (window.unit === 'days') {
    start.setDate(start.getDate() - window.amount);
    return start;
  }
  if (window.unit === 'months') {
    start.setMonth(start.getMonth() - window.amount);
  } else {
    start.setFullYear(start.getFullYear() - window.amount);
  }
  start.setDate(start.getDate() + 1);
  return start;
}

/** Query params for `datePreset=...` or an explicit `dateFrom`/`dateTo`, given "today" (local time). */
export function analyticsRangeParams(option: TAnalyticsRange, now: Date): AnalyticsRangeQueryParams {
  const config = RANGE_CONFIG[option];
  if (config.kind === 'preset') {
    return { datePreset: config.preset };
  }
  return { dateFrom: toDay(startOfRollingWindow(now, config.window)), dateTo: toDay(now) };
}

/** The bucket size the "Revenue vs Expenses" chart should request for this option. */
export const trendGranularityFor = (option: TAnalyticsRange): TrendGranularity =>
  RANGE_CONFIG[option].granularity;

const CHART_UNIT_LABEL: Record<TrendGranularity, string> = {
  day: 'Daily',
  week: 'Weekly',
  month: 'Monthly',
  year: 'Yearly',
};

/** e.g. "Daily totals for this week." given an already lower-cased/ready-to-embed period label. */
export const subtitleFor = (granularity: TrendGranularity, periodLabel: string): string =>
  `${CHART_UNIT_LABEL[granularity]} totals for ${periodLabel}.`;

/** Subtitle for the "Revenue vs Expenses" chart, e.g. "Daily totals for this week." */
export function trendSubtitle(option: TAnalyticsRange): string {
  const label = ANALYTICS_RANGE_OPTIONS.find(o => o.value === option)?.label ?? '';
  return subtitleFor(trendGranularityFor(option), label.toLowerCase());
}

// ---- Custom (arbitrary) date ranges, the alternative to the named options above -------------

const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetweenYmd(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / DAY_MS) + 1;
}

/** Mirrors the backend's own RPT-01 automatic granularity (45 days, then 18 months, then year). */
export function granularityForCustomRange(from: string, to: string): TrendGranularity {
  const days = daysBetweenYmd(from, to);
  if (days <= 45) return 'day';
  if (days <= 18 * 31) return 'month';
  return 'year';
}

/** e.g. "1 Jan 2026 – 15 Mar 2026", for a custom range's stat-card description and chart subtitle. */
export function customRangeLabel(from: string, to: string): string {
  const format = (ymd: string): string => {
    const [year, month, day] = ymd.split('-').map(Number);
    return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(
      new Date(year as number, (month as number) - 1, day),
    );
  };
  return `${format(from)} – ${format(to)}`;
}

/** The toggle's two modes: a named option, or an explicit (possibly still incomplete) range. */
export type TAnalyticsRangeFilterState =
  | { readonly custom: false; readonly preset: TAnalyticsRange }
  | { readonly custom: true; readonly from?: string; readonly to?: string };

export const DEFAULT_ANALYTICS_RANGE_FILTER_STATE: TAnalyticsRangeFilterState = {
  custom: false,
  preset: DEFAULT_ANALYTICS_RANGE,
};

export interface IAnalyticsRangeResult {
  /** Null while "Custom range" is on but the user hasn't picked both ends yet: skip fetching. */
  readonly params: AnalyticsRangeQueryParams | null;
  readonly granularity: TrendGranularity;
  /** Ready to drop into a sentence, e.g. "this month" or "1 Jan 2026 – 15 Mar 2026". */
  readonly periodLabel: string;
}

/** Resolves the toggle's current state into what the page's queries and copy need. */
export function resolveAnalyticsRangeFilter(
  state: TAnalyticsRangeFilterState,
  now: Date,
): IAnalyticsRangeResult {
  if (!state.custom) {
    const label = ANALYTICS_RANGE_OPTIONS.find(o => o.value === state.preset)?.label ?? '';
    return {
      params: analyticsRangeParams(state.preset, now),
      granularity: trendGranularityFor(state.preset),
      periodLabel: label.toLowerCase(),
    };
  }
  if (!state.from || !state.to) {
    return { params: null, granularity: 'day', periodLabel: 'the selected range' };
  }
  return {
    params: { dateFrom: state.from, dateTo: state.to },
    granularity: granularityForCustomRange(state.from, state.to),
    periodLabel: customRangeLabel(state.from, state.to),
  };
}

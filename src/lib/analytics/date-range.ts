import { validationFailed } from '../common/errors';
import { DatePreset, type TDatePreset } from '../transactions/constants';
import {
  addDays,
  formatYmd,
  parseYmd,
  startOfZonedDay,
  todayInZone,
  type IYmd,
} from '../transactions/date-range';

import { CompareBy, type TCompareBy } from './constants';

const DAY_MS = 24 * 60 * 60 * 1000;

/** An inclusive business-calendar range plus the UTC instants used for database filtering. */
export interface IAnalyticsRange {
  /** Inclusive first business day (YYYY-MM-DD). */
  readonly from: string;
  /** Inclusive last business day (YYYY-MM-DD), never after today. */
  readonly to: string;
  /** Inclusive start instant. */
  readonly fromInstant: Date;
  /** Exclusive end instant (start of the day after `to`). */
  readonly toInstant: Date;
  /** Calendar days covered (`from`..`to` inclusive). */
  readonly days: number;
}

export interface IResolvedAnalyticsRanges {
  readonly range: IAnalyticsRange & { readonly label: string };
  readonly compareRange: (IAnalyticsRange & { readonly mode: TCompareBy }) | null;
}

export interface IRangeQuery {
  readonly datePreset?: TDatePreset;
  readonly dateFrom?: string;
  readonly dateTo?: string;
  readonly compare: TCompareBy;
}

export const PRESET_LABELS: Record<TDatePreset, string> = {
  [DatePreset.Today]: 'Today',
  [DatePreset.Yesterday]: 'Yesterday',
  [DatePreset.ThisWeek]: 'This week',
  [DatePreset.LastWeek]: 'Last week',
  [DatePreset.Last7Days]: 'Last 7 days',
  [DatePreset.ThisMonth]: 'This month',
  [DatePreset.LastMonth]: 'Last month',
  [DatePreset.Last30Days]: 'Last 30 days',
  [DatePreset.ThisYear]: 'This year',
  [DatePreset.LastYear]: 'Last year',
};

const CUSTOM_LABEL = 'Custom range';

const utcMs = (ymd: IYmd): number => Date.UTC(ymd.year, ymd.month - 1, ymd.day);

export const daysBetween = (from: IYmd, to: IYmd): number =>
  Math.round((utcMs(to) - utcMs(from)) / DAY_MS) + 1;

const lastDayOfMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Same month/day one year earlier; 29 Feb falls back to 28 Feb. */
const minusYears = (ymd: IYmd, years: number): IYmd => {
  const year = ymd.year - years;
  return { year, month: ymd.month, day: Math.min(ymd.day, lastDayOfMonth(year, ymd.month)) };
};

const minusMonths = (ymd: IYmd, months: number): IYmd => {
  const index = ymd.year * 12 + (ymd.month - 1) - months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return { year, month, day: Math.min(ymd.day, lastDayOfMonth(year, month)) };
};

const mondayOf = (ymd: IYmd): IYmd =>
  addDays(ymd, -((new Date(utcMs(ymd)).getUTCDay() + 6) % 7));

interface ICalendarPreset {
  readonly from: IYmd;
  readonly to: IYmd;
}

/** Natural (un-clamped) calendar window of a preset. */
function presetWindow(preset: TDatePreset, today: IYmd): ICalendarPreset {
  switch (preset) {
    case DatePreset.Today:
      return { from: today, to: today };
    case DatePreset.Yesterday:
      return { from: addDays(today, -1), to: addDays(today, -1) };
    case DatePreset.ThisWeek:
      return { from: mondayOf(today), to: today };
    case DatePreset.LastWeek: {
      const monday = addDays(mondayOf(today), -7);
      return { from: monday, to: addDays(monday, 6) };
    }
    case DatePreset.Last7Days:
      return { from: addDays(today, -6), to: today };
    case DatePreset.Last30Days:
      return { from: addDays(today, -29), to: today };
    case DatePreset.ThisMonth:
      return { from: { ...today, day: 1 }, to: today };
    case DatePreset.LastMonth: {
      const first = minusMonths({ ...today, day: 1 }, 1);
      return { from: first, to: { ...first, day: lastDayOfMonth(first.year, first.month) } };
    }
    case DatePreset.ThisYear:
      return { from: { year: today.year, month: 1, day: 1 }, to: today };
    case DatePreset.LastYear:
      return {
        from: { year: today.year - 1, month: 1, day: 1 },
        to: { year: today.year - 1, month: 12, day: 31 },
      };
    default:
      return { from: today, to: today };
  }
}

function toRange(from: IYmd, to: IYmd, timeZone: string): IAnalyticsRange {
  return {
    from: formatYmd(from),
    to: formatYmd(to),
    fromInstant: startOfZonedDay(from, timeZone),
    toInstant: startOfZonedDay(addDays(to, 1), timeZone),
    days: daysBetween(from, to),
  };
}

/**
 * The comparison window. Calendar-to-date presets (this week/month/year) compare with the same
 * elapsed days of the previous calendar unit (spec example: 1-23 Sep vs 1-23 Aug); every other
 * range is compared with the equally long window immediately before it.
 */
function previousPeriod(
  from: IYmd,
  to: IYmd,
  preset: TDatePreset | undefined,
): { from: IYmd; to: IYmd } {
  const elapsed = daysBetween(from, to);
  if (preset === DatePreset.ThisWeek) {
    const prevFrom = addDays(from, -7);
    return { from: prevFrom, to: addDays(prevFrom, elapsed - 1) };
  }
  if (preset === DatePreset.ThisMonth) {
    const prevFrom = minusMonths(from, 1);
    const prevLast = lastDayOfMonth(prevFrom.year, prevFrom.month);
    return { from: prevFrom, to: { ...prevFrom, day: Math.min(elapsed, prevLast) } };
  }
  if (preset === DatePreset.ThisYear) {
    const prevFrom = minusYears(from, 1);
    return { from: prevFrom, to: minusYears(to, 1) };
  }
  const prevTo = addDays(from, -1);
  return { from: addDays(prevTo, -(elapsed - 1)), to: prevTo };
}

/**
 * The one date-range resolver for every analytics endpoint (also used by the item detail and
 * insights services): resolves preset | dateFrom..dateTo in the business timezone, clamps the end
 * to today, and derives the comparison window.
 */
export function resolveAnalyticsRanges(
  query: IRangeQuery,
  timeZone: string,
  now: Date,
): IResolvedAnalyticsRanges {
  const today = todayInZone(now, timeZone);
  const todayKey = formatYmd(today);
  let from: IYmd;
  let to: IYmd;
  let label: string;
  const preset = query.datePreset;

  if (query.dateFrom && query.dateTo) {
    from = parseYmd(query.dateFrom);
    to = parseYmd(query.dateTo);
    label = CUSTOM_LABEL;
    if (query.dateFrom > query.dateTo) {
      throw validationFailed([
        { field: 'dateFrom', code: 'OUT_OF_RANGE', message: 'dateFrom must not be after dateTo.' },
      ]);
    }
    if (query.dateFrom > todayKey) {
      throw validationFailed([
        { field: 'dateFrom', code: 'IN_FUTURE', message: 'The range cannot start in the future.' },
      ]);
    }
    if (query.dateTo > todayKey) {
      to = today;
    }
  } else {
    const resolved = presetWindow(preset ?? DatePreset.ThisMonth, today);
    from = resolved.from;
    to = resolved.to;
    label = PRESET_LABELS[preset ?? DatePreset.ThisMonth];
  }

  const range = { ...toRange(from, to, timeZone), label };
  if (query.compare === CompareBy.None) {
    return { range, compareRange: null };
  }
  const previous =
    query.compare === CompareBy.PreviousYear
      ? { from: minusYears(from, 1), to: minusYears(to, 1) }
      : previousPeriod(from, to, query.dateFrom ? undefined : preset);
  return {
    range,
    compareRange: { ...toRange(previous.from, previous.to, timeZone), mode: query.compare },
  };
}

/** Wire shape for `range` / `compareRange` (dates only, no instants). */
export const rangeToJson = (
  range: IAnalyticsRange & { readonly label: string },
): { from: string; to: string; label: string } => ({
  from: range.from,
  to: range.to,
  label: range.label,
});

export const compareRangeToJson = (
  range: IAnalyticsRange & { readonly mode: TCompareBy },
): { from: string; to: string; mode: TCompareBy } => ({
  from: range.from,
  to: range.to,
  mode: range.mode,
});

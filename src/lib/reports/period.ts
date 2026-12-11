import { Granularity, type TGranularity } from '../analytics/constants';
import { addDays, parseYmd, type IYmd } from '../transactions/date-range';

import { AUTO_DAY_MAX_DAYS, AUTO_MONTH_MAX_MONTHS, MAX_REPORT_RANGE_YEARS } from './constants';
import { dateRangeTooLarge } from './errors';

/** The last day (inclusive) a range starting on `from` may reach after `months` calendar months. */
function lastDayWithin(from: IYmd, months: number): IYmd {
  // Date.UTC rolls an overflowing day (31 Jan + 1 month) into the next month; minus one day below.
  const limit = new Date(Date.UTC(from.year, from.month - 1 + months, from.day));
  return addDays(
    { year: limit.getUTCFullYear(), month: limit.getUTCMonth() + 1, day: limit.getUTCDate() },
    -1,
  );
}

const ymdKey = (ymd: IYmd): string =>
  `${ymd.year}-${String(ymd.month).padStart(2, '0')}-${String(ymd.day).padStart(2, '0')}`;

const within = (from: string, to: string, months: number): boolean =>
  to <= ymdKey(lastDayWithin(parseYmd(from), months));

/** RPT-01: a custom range may span at most three years (422 DATE_RANGE_TOO_LARGE). */
export function assertRangeWithinLimit(query: { dateFrom?: string; dateTo?: string }): void {
  if (query.dateFrom && query.dateTo && !within(query.dateFrom, query.dateTo, MAX_REPORT_RANGE_YEARS * 12)) {
    throw dateRangeTooLarge();
  }
}

/** Spec: up to 45 days -> day, up to 18 months -> month, longer -> year. */
export function autoGranularity(range: { from: string; to: string; days: number }): TGranularity {
  if (range.days <= AUTO_DAY_MAX_DAYS) {
    return Granularity.Day;
  }
  return within(range.from, range.to, AUTO_MONTH_MAX_MONTHS) ? Granularity.Month : Granularity.Year;
}

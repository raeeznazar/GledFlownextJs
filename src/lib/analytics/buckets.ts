import {
  addDays,
  formatYmd,
  parseYmd,
  type IYmd,
} from '../transactions/date-range';

import { Granularity, type TGranularity } from './constants';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

const mondayOf = (ymd: IYmd): IYmd =>
  addDays(ymd, -((new Date(Date.UTC(ymd.year, ymd.month - 1, ymd.day)).getUTCDay() + 6) % 7));

const nextStart = (start: IYmd, granularity: TGranularity): IYmd => {
  switch (granularity) {
    case Granularity.Day:
      return addDays(start, 1);
    case Granularity.Week:
      return addDays(start, 7);
    case Granularity.Month:
      return start.month === 12
        ? { year: start.year + 1, month: 1, day: 1 }
        : { year: start.year, month: start.month + 1, day: 1 };
    default:
      return { year: start.year + 1, month: 1, day: 1 };
  }
};

const firstStart = (from: IYmd, granularity: TGranularity): IYmd => {
  switch (granularity) {
    case Granularity.Day:
      return from;
    case Granularity.Week:
      return mondayOf(from);
    case Granularity.Month:
      return { ...from, day: 1 };
    default:
      return { year: from.year, month: 1, day: 1 };
  }
};

/** Number of buckets a range spans (computed without materialising them). */
export function countBuckets(from: string, to: string, granularity: TGranularity): number {
  const start = firstStart(parseYmd(from), granularity);
  const end = parseYmd(to);
  switch (granularity) {
    case Granularity.Day:
      return Math.round(
        (Date.UTC(end.year, end.month - 1, end.day) -
          Date.UTC(start.year, start.month - 1, start.day)) /
          86_400_000,
      ) + 1;
    case Granularity.Week:
      return (
        Math.floor(
          (Date.UTC(end.year, end.month - 1, end.day) -
            Date.UTC(start.year, start.month - 1, start.day)) /
            (7 * 86_400_000),
        ) + 1
      );
    case Granularity.Month:
      return (end.year - start.year) * 12 + (end.month - start.month) + 1;
    default:
      return end.year - start.year + 1;
  }
}

/** Every bucket start (YYYY-MM-DD, business calendar) covering from..to; weeks start Monday. */
export function bucketStarts(from: string, to: string, granularity: TGranularity): string[] {
  const end = formatYmd(parseYmd(to));
  const starts: string[] = [];
  let cursor = firstStart(parseYmd(from), granularity);
  while (formatYmd(cursor) <= end) {
    starts.push(formatYmd(cursor));
    cursor = nextStart(cursor, granularity);
  }
  return starts;
}

/** "1 Sep" for day/week, "Sep 2026" for month, "2026" for year. */
export function bucketLabel(start: string, granularity: TGranularity): string {
  const { year, month, day } = parseYmd(start);
  const monthName = MONTHS[month - 1] as string;
  switch (granularity) {
    case Granularity.Day:
    case Granularity.Week:
      return `${day} ${monthName}`;
    case Granularity.Month:
      return `${monthName} ${year}`;
    default:
      return String(year);
  }
}

export const monthLabel = (key: string): string => bucketLabel(`${key}-01`, Granularity.Month);

/** The 12 month keys (YYYY-MM) ending at `todayYmd`'s month, oldest first. */
export function lastMonthKeys(todayYmd: IYmd, count: number): string[] {
  const keys: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const index = todayYmd.year * 12 + (todayYmd.month - 1) - offset;
    const year = Math.floor(index / 12);
    const month = (index % 12) + 1;
    keys.push(`${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`);
  }
  return keys;
}

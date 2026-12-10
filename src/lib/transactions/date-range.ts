import { DatePreset, type TDatePreset } from './constants';

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export interface IResolvedRange {
  /** Inclusive start instant. */
  readonly from: Date | null;
  /** Exclusive end instant. */
  readonly toExclusive: Date | null;
  readonly dateFrom: string | null;
  readonly dateTo: string | null;
}

export interface IYmd {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const pad = (value: number, size = 2): string => String(value).padStart(size, '0');

export const formatYmd = ({ year, month, day }: IYmd): string =>
  `${pad(year, 4)}-${pad(month)}-${pad(day)}`;

export const parseYmd = (value: string): IYmd => {
  const [year, month, day] = value.split('-').map(Number);
  return { year: year as number, month: month as number, day: day as number };
};

/** Offset (ms) of `timeZone` from UTC at the given instant. */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const get = (type: string): number => Number(parts.find(part => part.type === type)?.value);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The instant at which the local calendar day `ymd` starts in `timeZone`. */
export function startOfZonedDay(ymd: IYmd, timeZone: string): Date {
  const utcMidnight = Date.UTC(ymd.year, ymd.month - 1, ymd.day);
  const firstGuess = utcMidnight - zoneOffsetMs(new Date(utcMidnight), timeZone);
  return new Date(utcMidnight - zoneOffsetMs(new Date(firstGuess), timeZone));
}

/** Today's calendar date in the business timezone. */
export function todayInZone(now: Date, timeZone: string): IYmd {
  const local = new Date(now.getTime() + zoneOffsetMs(now, timeZone));
  return { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate() };
}

export const addDays = (ymd: IYmd, days: number): IYmd => {
  const shifted = new Date(Date.UTC(ymd.year, ymd.month - 1, ymd.day) + days * DAY_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
};

const weekdayMondayZero = (ymd: IYmd): number =>
  (new Date(Date.UTC(ymd.year, ymd.month - 1, ymd.day)).getUTCDay() + 6) % 7;

const lastDayOfMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

function presetDates(preset: TDatePreset, today: IYmd): { from: IYmd; to: IYmd } {
  switch (preset) {
    case DatePreset.Today:
      return { from: today, to: today };
    case DatePreset.Yesterday: {
      const day = addDays(today, -1);
      return { from: day, to: day };
    }
    case DatePreset.ThisWeek: {
      const monday = addDays(today, -weekdayMondayZero(today));
      return { from: monday, to: addDays(monday, 6) };
    }
    case DatePreset.LastWeek: {
      const monday = addDays(today, -weekdayMondayZero(today) - 7);
      return { from: monday, to: addDays(monday, 6) };
    }
    case DatePreset.Last7Days:
      return { from: addDays(today, -6), to: today };
    case DatePreset.Last30Days:
      return { from: addDays(today, -29), to: today };
    case DatePreset.ThisMonth:
      return {
        from: { ...today, day: 1 },
        to: { ...today, day: lastDayOfMonth(today.year, today.month) },
      };
    case DatePreset.LastMonth: {
      const year = today.month === 1 ? today.year - 1 : today.year;
      const month = today.month === 1 ? 12 : today.month - 1;
      return {
        from: { year, month, day: 1 },
        to: { year, month, day: lastDayOfMonth(year, month) },
      };
    }
    case DatePreset.ThisYear:
      return {
        from: { year: today.year, month: 1, day: 1 },
        to: { year: today.year, month: 12, day: 31 },
      };
    case DatePreset.LastYear:
      return {
        from: { year: today.year - 1, month: 1, day: 1 },
        to: { year: today.year - 1, month: 12, day: 31 },
      };
    default:
      return { from: today, to: today };
  }
}

/** Resolves a date-only range (inclusive, business timezone) into instants. */
export function resolveDateOnlyRange(
  dateFrom: string | null,
  dateTo: string | null,
  timeZone: string,
): IResolvedRange {
  const from = dateFrom ? startOfZonedDay(parseYmd(dateFrom), timeZone) : null;
  const toExclusive = dateTo ? startOfZonedDay(addDays(parseYmd(dateTo), 1), timeZone) : null;
  return { from, toExclusive, dateFrom, dateTo };
}

/** Resolves a preset in the business timezone ("today" is the business day). */
export function resolvePreset(
  preset: TDatePreset,
  timeZone: string,
  now: Date = new Date(),
): IResolvedRange {
  const { from, to } = presetDates(preset, todayInZone(now, timeZone));
  return resolveDateOnlyRange(formatYmd(from), formatYmd(to), timeZone);
}

export const isDateOnly = (value: string): boolean => DATE_ONLY.test(value);

/** ISO-8601 string with the business-local offset (e.g. 2026-09-23T10:42:00+05:30). */
export function toZonedIso(instant: Date, timeZone: string): string {
  const offsetMs = zoneOffsetMs(instant, timeZone);
  const local = new Date(instant.getTime() + offsetMs);
  const sign = offsetMs < 0 ? '-' : '+';
  const abs = Math.abs(offsetMs);
  const hours = pad(Math.floor(abs / 3600000));
  const minutes = pad(Math.floor((abs % 3600000) / 60000));
  const year = pad(local.getUTCFullYear(), 4);
  const date = `${year}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}`;
  const clock = [local.getUTCHours(), local.getUTCMinutes(), local.getUTCSeconds()];
  const time = clock.map(part => pad(part)).join(':');
  return `${date}T${time}${sign}${hours}:${minutes}`;
}

/** Calendar year in the business timezone (used for reference numbers). */
export const yearInZone = (instant: Date, timeZone: string): number =>
  todayInZone(instant, timeZone).year;

import {
  addDays,
  formatYmd,
  parseYmd,
  startOfZonedDay,
  todayInZone,
  toZonedIso,
} from '../transactions/date-range';

import { CompareMode, type TCompareMode } from './constants';

export interface IWindow {
  /** Inclusive start. */
  readonly from: Date;
  /** Exclusive end. */
  readonly to: Date;
}

export interface ISummaryWindows {
  readonly date: string;
  readonly isToday: boolean;
  readonly current: IWindow;
  readonly previous: IWindow | null;
}

/**
 * Resolves the requested business day and its comparison window in UTC instants.
 * - The current window is the whole business day (a transaction dated later today still counts).
 * - For "today", the comparison window is cut at the same elapsed time so the morning arrow is
 *   not always red [D-37]; for a past date it is the whole comparison day.
 * Boundaries come from the business timezone, never the server's.
 */
export function resolveWindows(
  requestedDate: string | undefined,
  mode: TCompareMode,
  timeZone: string,
  now: Date,
): ISummaryWindows | { readonly error: 'FUTURE_DATE' } {
  const today = todayInZone(now, timeZone);
  const day = requestedDate ? parseYmd(requestedDate) : today;
  const dayKey = formatYmd(day);
  const todayKey = formatYmd(today);
  if (dayKey > todayKey) {
    return { error: 'FUTURE_DATE' };
  }
  const from = startOfZonedDay(day, timeZone);
  const current: IWindow = { from, to: startOfZonedDay(addDays(day, 1), timeZone) };
  const isToday = dayKey === todayKey;
  if (mode === CompareMode.None) {
    return { date: dayKey, isToday, current, previous: null };
  }
  const prevDay = addDays(day, mode === CompareMode.PreviousDay ? -1 : -7);
  const prevFrom = startOfZonedDay(prevDay, timeZone);
  const prevEnd = startOfZonedDay(addDays(prevDay, 1), timeZone);
  const elapsed = isToday ? Math.max(0, now.getTime() - from.getTime()) : Number.POSITIVE_INFINITY;
  const prevTo = new Date(Math.min(prevEnd.getTime(), prevFrom.getTime() + elapsed));
  return { date: dayKey, isToday, current, previous: { from: prevFrom, to: prevTo } };
}

export const windowToIso = (window: IWindow, timeZone: string): { from: string; to: string } => ({
  from: toZonedIso(window.from, timeZone),
  to: toZonedIso(window.to, timeZone),
});

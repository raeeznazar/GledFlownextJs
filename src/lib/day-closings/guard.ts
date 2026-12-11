import type { TOrmHost } from '../common/db-helpers';
import { formatYmd, todayInZone } from '../transactions/date-range';

import { dayClosed } from './errors';

/**
 * Closed days are immutable snapshots, so no transaction may be added to, changed on or cancelled
 * from a business day that already has a closing. The day is resolved in the business timezone,
 * the same way the closing itself was. Run inside the write's transaction.
 */
export async function assertBusinessDayOpen(
  host: TOrmHost,
  instant: Date,
  timeZone: string,
): Promise<void> {
  const closingDate = formatYmd(todayInZone(instant, timeZone));
  const closing = await host.orm.public.DayClosing.where({ closingDate }).first();
  if (closing) {
    throw dayClosed(closingDate);
  }
}

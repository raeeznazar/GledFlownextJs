import type { TOrmHost, TRawHost } from '../common/db-helpers';
import { formatYmd, todayInZone } from '../transactions/date-range';

import { dayClosed } from './errors';

/** A transaction client: the ORM plus the raw lane (needed for the advisory lock). */
export type TDayLockHost = TOrmHost & TRawHost;

const lockKey = (closingDate: string): string => `day-closing:${closingDate}`;

/**
 * Takes the transaction-scoped advisory lock for one business day. Writers hold it SHARED (they
 * never block each other) and `closeDay` holds it EXCLUSIVE, so a close waits for in-flight
 * writes to commit and a write that starts after the close sees the closing. Released
 * automatically at commit or rollback; must run inside a transaction.
 */
export async function lockBusinessDay(
  host: TRawHost,
  closingDate: string,
  mode: 'shared' | 'exclusive',
): Promise<void> {
  const key = lockKey(closingDate);
  const query =
    mode === 'exclusive'
      ? host.raw.sql`SELECT 1 AS locked
          FROM (SELECT pg_advisory_xact_lock(hashtext(${key}))) AS lock_row`
      : host.raw.sql`SELECT 1 AS locked
          FROM (SELECT pg_advisory_xact_lock_shared(hashtext(${key}))) AS lock_row`;
  await host.query(query.returnsRow({ locked: 'pg/int4@1' }).build());
}

/**
 * Closed days are immutable snapshots, so no transaction may be added to, changed on or cancelled
 * from a business day that already has a closing. The day is resolved in the business timezone,
 * the same way the closing itself was (business.service refuses timezone changes once a closing
 * exists, so the current timezone always equals every stored `businessTimezone`).
 *
 * MUST run inside the write's own transaction, before the write: it takes the shared day lock
 * (see `lockBusinessDay`) that serializes the write against `closeDay`.
 */
export async function assertBusinessDayOpen(
  host: TDayLockHost,
  instant: Date,
  timeZone: string,
): Promise<void> {
  const closingDate = formatYmd(todayInZone(instant, timeZone));
  await lockBusinessDay(host, closingDate, 'shared');
  const closing = await host.orm.public.DayClosing.where({ closingDate }).first();
  if (closing) {
    throw dayClosed(closingDate);
  }
}

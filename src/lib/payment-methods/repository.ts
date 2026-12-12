import { and, or } from '@prisma/orm-postgres/orm-client';

import type { Models } from '@/prisma/contract';

import { StatusFilter } from '../common/constants';
import {
  asFieldProxy,
  escapeLike,
  orderByColumn,
  type TCondition,
  type TOrmHost,
} from '../common/db-helpers';
import { DEFAULT_LIST_STATUSES } from '../transactions/constants';

import { CONFLICT_PROBE_LIMIT } from './constants';
import type { TPaymentMethodListQuery } from './schemas';

export type TPaymentMethodRow = Omit<
  Models.public_PaymentMethod,
  'dayClosingTotals' | 'transactions'
>;

export const findPaymentMethod = (host: TOrmHost, id: string): Promise<TPaymentMethodRow | null> =>
  host.orm.public.PaymentMethod.where({ id }).first();

/** Row lock for a read-modify-write; concurrent updates of one method queue up. */
export const lockPaymentMethod = (host: TOrmHost, id: string): Promise<TPaymentMethodRow | null> =>
  host.orm.public.PaymentMethod.where({ id }).forNoKeyUpdate().first();

/** Case-insensitive name probe (the unique index is on lower(name)). */
export async function findNameConflict(
  host: TOrmHost,
  name: string,
  excludeId?: string,
): Promise<TPaymentMethodRow | null> {
  const rows = await host.orm.public.PaymentMethod.where(method =>
    method.name.ilike(escapeLike(name)),
  )
    .limit(CONFLICT_PROBE_LIMIT)
    .all();
  return rows.find(row => row.id !== excludeId) ?? null;
}

export const findCodeConflict = (host: TOrmHost, code: string) =>
  host.orm.public.PaymentMethod.where({ code }).first();

/**
 * Transactions that reference each method. Every status except the reserved `draft` counts
 * (a cancelled or refunded sale still ties the method to history), mirroring the transaction
 * list's default. One grouped COUNT for the whole page; methods without transactions are absent
 * from the result and read as 0 by the caller.
 */
export async function countUsage(
  host: TOrmHost,
  paymentMethodIds: readonly string[],
): Promise<Map<string, number>> {
  if (paymentMethodIds.length === 0) {
    return new Map();
  }
  const rows = await host.orm.public.Transaction.where(row => {
    const transaction = asFieldProxy(row);
    return and(
      transaction['paymentMethodId'].in([...paymentMethodIds]),
      transaction['status'].in([...DEFAULT_LIST_STATUSES]),
    );
  })
    .groupBy('paymentMethodId')
    .aggregate(aggregate => ({ total: aggregate.count() }));
  return new Map(rows.map(row => [row.paymentMethodId, row.total]));
}

const listFilter =
  (query: TPaymentMethodListQuery) =>
  (row: object): TCondition => {
    const method = asFieldProxy(row);
    const conditions: TCondition[] = [];
    if (query.status !== StatusFilter.All) {
      conditions.push(method['status'].eq(query.status));
    }
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      conditions.push(
        // name OR code contains the search text (ILIKE, wildcards escaped)
        or(method['name'].ilike(pattern), method['code'].ilike(pattern)),
      );
    }
    return and(...conditions);
  };

export async function listPaymentMethodsPage(
  host: TOrmHost,
  query: TPaymentMethodListQuery,
  window: { limit: number; offset: number },
): Promise<{ rows: TPaymentMethodRow[]; total: number }> {
  const orm = host.orm.public;
  const where = listFilter(query);
  const [rows, count] = await Promise.all([
    orm.PaymentMethod.where(where)
      .orderBy(orderByColumn(query.sortBy, query.sortOrder))
      .limit(window.limit)
      .offset(window.offset)
      .all(),
    orm.PaymentMethod.where(where).aggregate(aggregate => ({ total: aggregate.count() })),
  ]);
  return { rows, total: count.total };
}

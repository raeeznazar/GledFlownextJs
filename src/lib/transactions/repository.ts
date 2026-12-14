import { and, or } from '@prisma/orm-postgres/orm-client';

import type { Models } from '@/prisma/contract';

import {
  asFieldProxy,
  escapeLike,
  orderByColumn,
  type TCondition,
  type TFieldProxy,
  type TOrmHost,
  type TRawHost,
} from '../common/db-helpers';
import type { TSortOrder } from '../common/pagination';

import {
  SortField,
  TransactionStatus,
  TransactionType,
  type TTransactionStatus,
  type TTransactionType,
} from './constants';
import { toDecimal, ZERO, type TDecimal } from './money';
import type { IAccessGrant } from './scope.service';

export interface ITransactionFilter {
  /** The slices the caller may read (per type, own or all); at least one. */
  readonly access: readonly IAccessGrant[];
  readonly search?: string;
  readonly types?: readonly TTransactionType[];
  readonly statuses: readonly TTransactionStatus[];
  readonly from?: Date | null;
  readonly toExclusive?: Date | null;
  readonly toInclusive?: Date | null;
  readonly categoryIds?: readonly string[];
  readonly subcategoryIds?: readonly string[];
  readonly itemIds?: readonly string[];
  readonly customerIds?: readonly string[];
  readonly paymentMethodIds?: readonly string[];
  readonly recordedByIds?: readonly string[];
  readonly refundable?: boolean;
}

export interface ITransactionSort {
  readonly sortBy: (typeof SortField)[keyof typeof SortField];
  readonly sortOrder: TSortOrder;
}

const NUMERIC_SEARCH = /^\d+(\.\d{1,2})?$/;

/** Builds the shared predicate used by the list (TXN-01) and export (TXN-07) queries. */
export function buildWhere(filter: ITransactionFilter): (row: object) => TCondition {
  return (row: object): TCondition => {
    const t = asFieldProxy(row);
    const conditions: TCondition[] = [t['status'].in([...filter.statuses])];
    const equalsAny = (field: string, values?: readonly string[]): void => {
      if (values && values.length > 0) {
        conditions.push(t[field].in([...values]));
      }
    };

    const slices = filter.access.map(grant =>
      grant.ownerId
        ? and(t['type'].in([...grant.types]), t['recordedById'].eq(grant.ownerId))
        : t['type'].in([...grant.types]),
    );
    conditions.push(slices.length === 1 ? (slices[0] as TCondition) : or(...slices));
    equalsAny('type', filter.types);
    equalsAny('categoryId', filter.categoryIds);
    equalsAny('subcategoryId', filter.subcategoryIds);
    equalsAny('itemId', filter.itemIds);
    equalsAny('customerId', filter.customerIds);
    equalsAny('paymentMethodId', filter.paymentMethodIds);
    equalsAny('recordedById', filter.recordedByIds);

    if (filter.from) {
      conditions.push(t['occurredAt'].gte(filter.from));
    }
    if (filter.toExclusive) {
      conditions.push(t['occurredAt'].lt(filter.toExclusive));
    }
    if (filter.toInclusive) {
      conditions.push(t['occurredAt'].lte(filter.toInclusive));
    }
    if (filter.refundable !== undefined) {
      // Only incomes can be refunded. Refundable = still open (completed / partially refunded)
      // with a positive total; a refunded or cancelled income and a zero-value one are not.
      conditions.push(t['type'].eq(TransactionType.Income));
      const open = and(
        t['status'].in([TransactionStatus.Completed, TransactionStatus.PartiallyRefunded]),
        t['total'].gt('0.00'),
      );
      conditions.push(
        filter.refundable
          ? open
          : or(
              t['status'].in([
                TransactionStatus.Refunded,
                TransactionStatus.Cancelled,
                TransactionStatus.Draft,
              ]),
              t['total'].lte('0.00'),
            ),
      );
    }
    if (filter.search) {
      const pattern = `%${escapeLike(filter.search)}%`;
      const matches: TCondition[] = [
        t['referenceNo'].ilike(pattern),
        t['payeeName'].ilike(pattern),
        t['remarks'].ilike(pattern),
        t['customer'].some((c: TFieldProxy) =>
          or(c['name'].ilike(pattern), c['phone'].ilike(pattern)),
        ),
        t['item'].some((i: TFieldProxy) => i['name'].ilike(pattern)),
      ];
      if (NUMERIC_SEARCH.test(filter.search)) {
        matches.push(t['total'].eq(toDecimal(filter.search).toFixed(2)));
      }
      conditions.push(or(...matches));
    }
    return and(...conditions);
  };
}

const SORT_COLUMNS = {
  [SortField.OccurredAt]: 'occurredAt',
  [SortField.Total]: 'total',
  [SortField.CreatedAt]: 'createdAt',
  [SortField.ReferenceNo]: 'referenceNo',
} as const;

/**
 * Reads a transaction with every relation the detail/list mappers need (no secrets). The return
 * type is left to inference: `TTransactionRow` below is derived from it.
 */
export function transactionQuery(host: TOrmHost) {
  return host.orm.public.Transaction.include('category', c => c.select('id', 'name', 'status'))
    .include('subcategory', s => s.select('id', 'name', 'status'))
    .include('item', i => i.select('id', 'name', 'itemType', 'status'))
    .include('customer', c => c.select('id', 'name', 'phone'))
    .include('paymentMethod', p => p.select('id', 'name'))
    .include('recordedBy', u => u.select('id', 'name'))
    .include('updatedBy', u => u.select('id', 'name'))
    .include('cancelledBy', u => u.select('id', 'name'))
    .include('originalTransaction', o => o.select('id', 'referenceNo', 'total', 'occurredAt'));
}

/** Scalar columns only: a plain `first()` / `all()` row carries no relations. */
export type TTransactionScalarRow = Omit<
  Models.public_Transaction,
  | 'category'
  | 'subcategory'
  | 'item'
  | 'customer'
  | 'paymentMethod'
  | 'recordedBy'
  | 'updatedBy'
  | 'cancelledBy'
  | 'originalTransaction'
  | 'refunds'
>;

export type TTransactionRow = NonNullable<
  Awaited<ReturnType<ReturnType<typeof transactionQuery>['first']>>
>;

export async function findDetailById(host: TOrmHost, id: string): Promise<TTransactionRow | null> {
  return transactionQuery(host).where({ id }).first();
}

/** Row lock without blocking foreign-key checks from child inserts (refunds reference it). */
export async function lockById(host: TOrmHost, id: string): Promise<TTransactionScalarRow | null> {
  return host.orm.public.Transaction.where({ id }).forNoKeyUpdate().first();
}

export async function listRefundsOf(
  host: TOrmHost,
  originalId: string,
): Promise<TTransactionScalarRow[]> {
  return host.orm.public.Transaction.where({ originalTransactionId: originalId })
    .orderBy(t => t.occurredAt.asc())
    .all();
}

export interface IRefundTotals {
  readonly refundedAmount: TDecimal;
  readonly activeCount: number;
}

type TSummedHost = TOrmHost & TRawHost;

/** Sums non-cancelled refunds in SQL (exact numeric, no rows loaded). */
export async function sumActiveRefunds(
  host: TSummedHost,
  originalId: string,
): Promise<IRefundTotals> {
  const rows = await host.query(
    host.raw.sql`
      SELECT COALESCE(SUM(total), 0)::text AS refunded, COUNT(*)::int AS active_count
      FROM transactions
      WHERE original_transaction_id = ${originalId}::uuid AND status <> 'cancelled'`
      .returnsRow({
        refunded: { codecId: 'pg/text@1', nullable: false },
        active_count: { codecId: 'pg/int4@1', nullable: false },
      })
      .build(),
  );
  const [row] = rows as Array<{ refunded: string; active_count: number }>;
  return {
    refundedAmount: toDecimal(row?.refunded ?? '0'),
    activeCount: row?.active_count ?? 0,
  };
}

/**
 * Removes the idempotency rows whose stored create response is one of the given transactions
 * (an income/expense create stores `{ id }`, a refund create stores `{ refund: { id } }`), so a
 * deleted transaction cannot be replayed from its old key. Ids travel as one text parameter.
 */
export async function deleteIdempotencyKeysFor(
  host: TRawHost,
  transactionIds: readonly string[],
): Promise<void> {
  if (transactionIds.length === 0) {
    return;
  }
  const idList = transactionIds.join(',');
  await host.query(
    host.raw.sql`
      DELETE FROM idempotency_keys
      WHERE response_body->>'id' = ANY(string_to_array(${idList}, ','))
        OR response_body->'refund'->>'id' = ANY(string_to_array(${idList}, ','))
      RETURNING 1 AS removed`
      .returnsRow({ removed: 'pg/int4@1' })
      .build(),
  );
}

/** Date of the earliest non-cancelled refund of an income, or null when there is none. */
export async function earliestActiveRefundAt(
  host: TOrmHost,
  originalId: string,
): Promise<Date | null> {
  const first = await host.orm.public.Transaction.where(t =>
    and(t.originalTransactionId.eq(originalId), t.status.neq(TransactionStatus.Cancelled)),
  )
    .orderBy(t => t.occurredAt.asc())
    .first();
  return first?.occurredAt ?? null;
}

export async function countEdits(
  host: TOrmHost,
  transactionId: string,
  action: string,
): Promise<number> {
  const result = await host.orm.public.AuditLog.where(a =>
    and(a.entityId.eq(transactionId), a.action.eq(action)),
  ).aggregate(aggregate => ({ edits: aggregate.count() }));
  return result.edits;
}

export async function fetchRows(
  host: TOrmHost,
  filter: ITransactionFilter,
  sort: ITransactionSort,
  offset: number,
  limit: number,
): Promise<TTransactionRow[]> {
  const column = SORT_COLUMNS[sort.sortBy];
  return transactionQuery(host)
    .where(buildWhere(filter))
    .orderBy(orderByColumn(column, sort.sortOrder))
    .limit(limit)
    .offset(offset)
    .all();
}

/** Position of the last row already read, for keyset paging over (sort column, id). */
export interface IKeysetCursor {
  readonly value: unknown;
  readonly id: string;
}

/**
 * Sort columns whose JS value round-trips exactly through the driver. `createdAt` defaults to a
 * microsecond `now()`, which a JS Date truncates, so equality on it would skip rows: it pages
 * by offset instead.
 */
export const supportsKeyset = (sort: ITransactionSort): boolean =>
  sort.sortBy !== SortField.CreatedAt;

/** The row key a keyset cursor is taken from. */
export const cursorOf = (row: TTransactionRow, sort: ITransactionSort): IKeysetCursor => ({
  value: row[SORT_COLUMNS[sort.sortBy]],
  id: row.id,
});

/** `buildWhere` plus "strictly after the cursor" in (column, id) order. */
export function buildKeysetWhere(
  filter: ITransactionFilter,
  sort: ITransactionSort,
  cursor: IKeysetCursor | null,
): (row: object) => TCondition {
  const base = buildWhere(filter);
  if (!cursor) {
    return base;
  }
  return (row: object): TCondition => {
    const t = asFieldProxy(row);
    const column = t[SORT_COLUMNS[sort.sortBy]];
    const id = t['id'];
    const ascending = sort.sortOrder === 'asc';
    const beyond = ascending ? column.gt(cursor.value) : column.lt(cursor.value);
    const tie = ascending ? id.gt(cursor.id) : id.lt(cursor.id);
    return and(base(row), or(beyond, and(column.eq(cursor.value), tie)));
  };
}

/** One export page after `cursor` (null = first page), ordered by (sort column, id). */
export async function fetchRowsAfter(
  host: TOrmHost,
  filter: ITransactionFilter,
  sort: ITransactionSort,
  cursor: IKeysetCursor | null,
  limit: number,
): Promise<TTransactionRow[]> {
  return transactionQuery(host)
    .where(buildKeysetWhere(filter, sort, cursor))
    .orderBy(orderByColumn(SORT_COLUMNS[sort.sortBy], sort.sortOrder))
    .limit(limit)
    .all();
}

export async function listPage(
  host: TOrmHost,
  filter: ITransactionFilter,
  sort: ITransactionSort,
  page: number,
  limit: number,
): Promise<{ items: TTransactionRow[]; total: number }> {
  const [items, total] = await Promise.all([
    fetchRows(host, filter, sort, (page - 1) * limit, limit),
    countMatching(host, filter),
  ]);
  return { items, total };
}

/**
 * Net total (totals minus refunds) of the rows of one type the filter matches, summed in SQL.
 * Only open rows count: cancelled, draft and fully refunded ones earned or cost nothing.
 */
export async function sumNetTotal(
  host: TOrmHost,
  filter: ITransactionFilter,
  type: TTransactionType,
): Promise<TDecimal> {
  const openStatuses: readonly TTransactionStatus[] = [
    TransactionStatus.Completed,
    TransactionStatus.PartiallyRefunded,
  ];
  const statuses = filter.statuses.filter(status => openStatuses.includes(status));
  if ((filter.types && !filter.types.includes(type)) || statuses.length === 0) {
    return ZERO;
  }
  const typedFilter: ITransactionFilter = { ...filter, types: [type], statuses };
  const result = await host.orm.public.Transaction.where(buildWhere(typedFilter)).aggregate(
    aggregate => ({
      gross: aggregate.sum('total'),
      refunded: aggregate.sum('refundedAmount'),
    }),
  );
  // String() keeps the exact decimal whether the driver returns text or a number.
  return toDecimal(String(result.gross ?? 0)).minus(toDecimal(String(result.refunded ?? 0)));
}

export async function countMatching(host: TOrmHost, filter: ITransactionFilter): Promise<number> {
  const result = await host.orm.public.Transaction.where(buildWhere(filter)).aggregate(
    aggregate => ({ total: aggregate.count() }),
  );
  return result.total;
}

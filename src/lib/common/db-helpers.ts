import type { Condition } from '@prisma/orm-postgres/orm-client';

import type { db } from '@/prisma/db';

import type { TSortOrder } from './pagination';

/** The transaction-scoped client handed to `db.transaction(...)` callbacks. */
export type TTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Anything that exposes the ORM: the root client or a transaction client. */
export type TOrmHost = { readonly orm: typeof db.orm };

/** The root client or a transaction client: both expose the raw lane and `query`. */
export type TRawHost = Pick<typeof db, 'raw' | 'query'>;

export type TCondition = Condition;

/** Sort direction accepted by `orderBy` (the proxy exposes `asc()` / `desc()`). */
export type TSortDirection = TSortOrder;

/**
 * One column of the ORM's typed field proxy, addressed structurally: filters and sorts are
 * assembled dynamically by column name, so the generated per-model proxy cannot be used.
 */
export interface IFieldColumn {
  eq(value: unknown): TCondition;
  gt(value: unknown): TCondition;
  gte(value: unknown): TCondition;
  lt(value: unknown): TCondition;
  lte(value: unknown): TCondition;
  in(values: readonly unknown[]): TCondition;
  ilike(pattern: string): TCondition;
  some(predicate: (row: TFieldProxy) => TCondition): TCondition;
  asc(): unknown;
  desc(): unknown;
}

export type TFieldProxy = { readonly [column: string]: IFieldColumn };

/**
 * Views the ORM's per-model accessor as a structural field proxy. The generated accessor is
 * exact per model, but filters/sorts here are built from column names at runtime, so the
 * accessor's static shape cannot be used; this is the single place that cast is made.
 */
export const asFieldProxy = (accessor: object): TFieldProxy => accessor as unknown as TFieldProxy;

/**
 * `ORDER BY <column> <direction>, id <direction>` (stable tie-break) for `.orderBy(...)`.
 * Typed `never` because the ORM's `orderBy` typing cannot express dynamically chosen columns.
 */
export const orderByColumn = (column: string, direction: TSortDirection): never =>
  [
    (row: object): unknown => asFieldProxy(row)[column][direction](),
    (row: object): unknown => asFieldProxy(row)['id'][direction](),
  ] as never;

/** Escapes LIKE wildcards so user input is matched literally. */
export const escapeLike = (value: string): string =>
  value.replace(/[\\%_]/g, match => `\\${match}`);

const collectErrorText = (error: unknown, depth = 0): string => {
  if (!error || typeof error !== 'object' || depth > 4) {
    return '';
  }
  const { message, cause, code, constraint } = error as Record<string, unknown>;
  const own = [message, code, constraint].filter(part => typeof part === 'string').join(' ');
  return `${own} ${collectErrorText(cause, depth + 1)}`;
};

/** True when Postgres refused a DELETE because a row still references the target (23503). */
export const isForeignKeyViolation = (error: unknown): boolean =>
  /23503|foreign key/i.test(collectErrorText(error));

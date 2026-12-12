import type { TOrmHost, TRawHost } from '../common/db-helpers';

import type { IAnalyticsRange } from './date-range';
import type { TGranularity } from './constants';

/*
 * Every analytics number comes from these PostgreSQL aggregations (SUM ... FILTER, NUMERIC cast to
 * text so money never passes through a JS float). Shared rules, identical in every query:
 *  - qualifying rows: status is neither cancelled nor draft;
 *  - a refund is dated by its own occurred_at, its amount is the refund row's `total`
 *    (refunds store refunded_amount = 0; that column belongs to the original income);
 *  - a refund takes its category / subcategory / item from the ORIGINAL income transaction.
 */

const TEXT = { codecId: 'pg/text@1', nullable: false } as const;
const NULLABLE_TEXT = { codecId: 'pg/text@1', nullable: true } as const;
const INT = { codecId: 'pg/int4@1', nullable: false } as const;

type TRow = Record<string, string | number | null>;

/** The window an aggregation reads; `null` previous means "no comparison" (matches no rows). */
export interface IWindowPair {
  readonly current: Pick<IAnalyticsRange, 'fromInstant' | 'toInstant'>;
  readonly previous: Pick<IAnalyticsRange, 'fromInstant' | 'toInstant'> | null;
}

interface IWindowParams {
  readonly cf: string;
  readonly ct: string;
  readonly pf: string;
  readonly pt: string;
}

function windowParams(windows: IWindowPair): IWindowParams {
  // An empty previous window (from == to) never matches a row.
  const previous = windows.previous ?? {
    fromInstant: windows.current.fromInstant,
    toInstant: windows.current.fromInstant,
  };
  return {
    cf: windows.current.fromInstant.toISOString(),
    ct: windows.current.toInstant.toISOString(),
    pf: previous.fromInstant.toISOString(),
    pt: previous.toInstant.toISOString(),
  };
}

export interface ITotalsRow {
  readonly income: string;
  readonly refund: string;
  readonly expense: string;
  readonly incomeCount: number;
}

/** ANL-01 core: gross revenue, refunds, expenses and income count for one window. */
export async function aggregateTotals(
  host: TRawHost,
  range: Pick<IAnalyticsRange, 'fromInstant' | 'toInstant'>,
): Promise<ITotalsRow> {
  const from = range.fromInstant.toISOString();
  const to = range.toInstant.toISOString();
  const rows = (await host.query(
    host.raw.sql`
      SELECT
        COALESCE(SUM(t.total) FILTER (WHERE t.type = 'income'), 0)::text AS income,
        COALESCE(SUM(t.total) FILTER (WHERE t.type = 'refund'), 0)::text AS refund,
        COALESCE(SUM(t.total) FILTER (WHERE t.type = 'expense'), 0)::text AS expense,
        (COUNT(*) FILTER (WHERE t.type = 'income'))::int AS income_count
      FROM transactions t
      WHERE t.status NOT IN ('cancelled', 'draft')
        AND t.occurred_at >= ${from}::timestamptz AND t.occurred_at < ${to}::timestamptz`
      .returnsRow({ income: TEXT, refund: TEXT, expense: TEXT, income_count: INT })
      .build(),
  )) as TRow[];
  const row = rows[0] as TRow;
  return {
    income: row['income'] as string,
    refund: row['refund'] as string,
    expense: row['expense'] as string,
    incomeCount: row['income_count'] as number,
  };
}

export interface ILargestExpenseRow {
  readonly amount: string;
  readonly categoryId: string | null;
  readonly categoryName: string | null;
  readonly occurredOn: string;
}

export async function findLargestExpense(
  host: TRawHost,
  range: Pick<IAnalyticsRange, 'fromInstant' | 'toInstant'>,
  timeZone: string,
): Promise<ILargestExpenseRow | null> {
  const from = range.fromInstant.toISOString();
  const to = range.toInstant.toISOString();
  const rows = (await host.query(
    host.raw.sql`
      SELECT t.total::text AS amount, c.id::text AS category_id, c.name AS category_name,
             to_char(t.occurred_at AT TIME ZONE ${timeZone}::text, 'YYYY-MM-DD') AS occurred_on
      FROM transactions t
      LEFT JOIN categories c ON c.id = t.category_id
      WHERE t.type = 'expense' AND t.status NOT IN ('cancelled', 'draft')
        AND t.occurred_at >= ${from}::timestamptz AND t.occurred_at < ${to}::timestamptz
      ORDER BY t.total DESC, t.occurred_at ASC, t.id ASC
      LIMIT 1`
      .returnsRow({
        amount: TEXT,
        category_id: NULLABLE_TEXT,
        category_name: NULLABLE_TEXT,
        occurred_on: TEXT,
      })
      .build(),
  )) as TRow[];
  const row = rows[0];
  return row
    ? {
        amount: row['amount'] as string,
        categoryId: row['category_id'] as string | null,
        categoryName: row['category_name'] as string | null,
        occurredOn: row['occurred_on'] as string,
      }
    : null;
}

export interface ILargestExpenseListRow extends ILargestExpenseRow {
  readonly subcategoryName: string | null;
  readonly payeeName: string | null;
}

/** Top-N individual expenses of a window (Reports only). Exposes no transaction id. */
export async function findLargestExpenses(
  host: TRawHost,
  range: Pick<IAnalyticsRange, 'fromInstant' | 'toInstant'>,
  timeZone: string,
  limit: number,
): Promise<ILargestExpenseListRow[]> {
  const from = range.fromInstant.toISOString();
  const to = range.toInstant.toISOString();
  const rows = (await host.query(
    host.raw.sql`
      SELECT t.total::text AS amount, c.id::text AS category_id, c.name AS category_name,
             s.name AS subcategory_name, t.payee_name AS payee_name,
             to_char(t.occurred_at AT TIME ZONE ${timeZone}::text, 'YYYY-MM-DD') AS occurred_on
      FROM transactions t
      LEFT JOIN categories c ON c.id = t.category_id
      LEFT JOIN subcategories s ON s.id = t.subcategory_id
      WHERE t.type = 'expense' AND t.status NOT IN ('cancelled', 'draft')
        AND t.occurred_at >= ${from}::timestamptz AND t.occurred_at < ${to}::timestamptz
      ORDER BY t.total DESC, t.occurred_at ASC, t.id ASC
      LIMIT ${limit}::int`
      .returnsRow({
        amount: TEXT,
        category_id: NULLABLE_TEXT,
        category_name: NULLABLE_TEXT,
        subcategory_name: NULLABLE_TEXT,
        payee_name: NULLABLE_TEXT,
        occurred_on: TEXT,
      })
      .build(),
  )) as TRow[];
  return rows.map(row => ({
    amount: row['amount'] as string,
    categoryId: row['category_id'] as string | null,
    categoryName: row['category_name'] as string | null,
    subcategoryName: row['subcategory_name'] as string | null,
    payeeName: row['payee_name'] as string | null,
    occurredOn: row['occurred_on'] as string,
  }));
}

export interface ITrendRow {
  /** First day of the bucket in the business timezone (YYYY-MM-DD). */
  readonly bucket: string;
  readonly income: string;
  readonly refund: string;
  readonly expense: string;
}

/**
 * ANL-02 / ANL-05 series: one row per non-empty bucket. `date_trunc('week', ...)` starts on
 * Monday. `itemId` ('' = all) restricts to one item, refunds attributed through the original.
 */
export async function aggregateTrend(
  host: TRawHost,
  range: Pick<IAnalyticsRange, 'fromInstant' | 'toInstant'>,
  granularity: TGranularity,
  timeZone: string,
  itemId: string,
): Promise<ITrendRow[]> {
  const from = range.fromInstant.toISOString();
  const to = range.toInstant.toISOString();
  const rows = (await host.query(
    host.raw.sql`
      SELECT to_char(date_trunc(${granularity}::text, t.occurred_at AT TIME ZONE ${timeZone}::text),
                     'YYYY-MM-DD') AS bucket,
        COALESCE(SUM(t.total) FILTER (WHERE t.type = 'income'), 0)::text AS income,
        COALESCE(SUM(t.total) FILTER (WHERE t.type = 'refund'), 0)::text AS refund,
        COALESCE(SUM(t.total) FILTER (WHERE t.type = 'expense'), 0)::text AS expense
      FROM transactions t
      LEFT JOIN transactions o ON o.id = t.original_transaction_id
      WHERE t.status NOT IN ('cancelled', 'draft')
        AND t.occurred_at >= ${from}::timestamptz AND t.occurred_at < ${to}::timestamptz
        AND (${itemId}::text = ''
             OR (CASE WHEN t.type = 'refund' THEN o.item_id ELSE t.item_id END)
                = NULLIF(${itemId}::text, '')::uuid)
      GROUP BY 1
      ORDER BY 1`
      .returnsRow({ bucket: TEXT, income: TEXT, refund: TEXT, expense: TEXT })
      .build(),
  )) as TRow[];
  return rows.map(row => ({
    bucket: row['bucket'] as string,
    income: row['income'] as string,
    refund: row['refund'] as string,
    expense: row['expense'] as string,
  }));
}

export interface IBreakdownRow {
  readonly key: string | null;
  readonly label: string | null;
  readonly value: string;
  readonly count: number;
  readonly previous: string;
}

export interface IBreakdownParams {
  readonly type: string;
  readonly dimension: string;
  /** '' when absent; required (non-empty) for dimension=subcategory. */
  readonly categoryId: string;
  readonly timeZone: string;
}

/** ANL-03: totals per dimension key for the current window, with the previous window alongside. */
export async function aggregateBreakdown(
  host: TRawHost,
  windows: IWindowPair,
  params: IBreakdownParams,
): Promise<IBreakdownRow[]> {
  const { cf, ct, pf, pt } = windowParams(windows);
  const { type, dimension, categoryId, timeZone } = params;
  const rows = (await host.query(
    host.raw.sql`
      WITH f AS (
        SELECT t.total, t.occurred_at, t.payment_method_id,
          CASE WHEN t.type = 'refund' THEN o.category_id ELSE t.category_id END AS category_id,
          CASE WHEN t.type = 'refund' THEN o.subcategory_id ELSE t.subcategory_id END AS subcategory_id,
          (t.occurred_at >= ${cf}::timestamptz AND t.occurred_at < ${ct}::timestamptz) AS cur,
          (t.occurred_at >= ${pf}::timestamptz AND t.occurred_at < ${pt}::timestamptz) AS prev
        FROM transactions t
        LEFT JOIN transactions o ON o.id = t.original_transaction_id
        WHERE t.type = ${type}::text AND t.status NOT IN ('cancelled', 'draft')
          AND ((t.occurred_at >= ${cf}::timestamptz AND t.occurred_at < ${ct}::timestamptz)
            OR (t.occurred_at >= ${pf}::timestamptz AND t.occurred_at < ${pt}::timestamptz))
      ), k AS (
        SELECT f.total, f.cur, f.prev,
          CASE ${dimension}::text
            WHEN 'category' THEN f.category_id::text
            WHEN 'subcategory' THEN f.subcategory_id::text
            WHEN 'paymentMethod' THEN f.payment_method_id::text
            WHEN 'dayOfWeek' THEN (extract(isodow FROM f.occurred_at AT TIME ZONE ${timeZone}::text))::int::text
            WHEN 'month' THEN to_char(f.occurred_at AT TIME ZONE ${timeZone}::text, 'YYYY-MM')
            WHEN 'hourOfDay' THEN (extract(hour FROM f.occurred_at AT TIME ZONE ${timeZone}::text))::int::text
          END AS key
        FROM f
        WHERE (${dimension}::text <> 'subcategory'
               OR f.category_id = NULLIF(${categoryId}::text, '')::uuid)
      )
      SELECT k.key,
        CASE ${dimension}::text
          WHEN 'category' THEN c.name
          WHEN 'subcategory' THEN s.name
          WHEN 'paymentMethod' THEN pm.name
          ELSE k.key
        END AS label,
        COALESCE(SUM(k.total) FILTER (WHERE k.cur), 0)::text AS cur_value,
        (COUNT(*) FILTER (WHERE k.cur))::int AS cur_count,
        COALESCE(SUM(k.total) FILTER (WHERE k.prev), 0)::text AS prev_value
      FROM k
      LEFT JOIN categories c ON ${dimension}::text = 'category' AND c.id::text = k.key
      LEFT JOIN subcategories s ON ${dimension}::text = 'subcategory' AND s.id::text = k.key
      LEFT JOIN payment_methods pm ON ${dimension}::text = 'paymentMethod' AND pm.id::text = k.key
      GROUP BY k.key, c.name, s.name, pm.name
      HAVING COUNT(*) FILTER (WHERE k.cur) > 0
      ORDER BY k.key`
      .returnsRow({
        key: NULLABLE_TEXT,
        label: NULLABLE_TEXT,
        cur_value: TEXT,
        cur_count: INT,
        prev_value: TEXT,
      })
      .build(),
  )) as TRow[];
  return rows.map(row => ({
    key: row['key'] as string | null,
    label: row['label'] as string | null,
    value: row['cur_value'] as string,
    count: row['cur_count'] as number,
    previous: row['prev_value'] as string,
  }));
}

export interface IExpenseSubcategoryRow {
  readonly categoryName: string | null;
  readonly subcategoryName: string | null;
  readonly value: string;
  readonly previous: string;
  /** Current-window total of the whole category (all its subcategories, before the LIMIT). */
  readonly categoryValue: string;
}

/**
 * Reports: expenses grouped by (category, subcategory) in ONE query, with the previous window
 * alongside and each row's category total. Categories come biggest first, then their
 * subcategories; `limit` caps the rows. Expenses without a category are not listed.
 */
export async function aggregateExpenseSubcategories(
  host: TRawHost,
  windows: IWindowPair,
  limit: number,
): Promise<IExpenseSubcategoryRow[]> {
  const { cf, ct, pf, pt } = windowParams(windows);
  const rows = (await host.query(
    host.raw.sql`
      WITH f AS (
        SELECT t.total, t.category_id, t.subcategory_id,
          (t.occurred_at >= ${cf}::timestamptz AND t.occurred_at < ${ct}::timestamptz) AS cur,
          (t.occurred_at >= ${pf}::timestamptz AND t.occurred_at < ${pt}::timestamptz) AS prev
        FROM transactions t
        WHERE t.type = 'expense' AND t.status NOT IN ('cancelled', 'draft')
          AND t.category_id IS NOT NULL
          AND ((t.occurred_at >= ${cf}::timestamptz AND t.occurred_at < ${ct}::timestamptz)
            OR (t.occurred_at >= ${pf}::timestamptz AND t.occurred_at < ${pt}::timestamptz))
      ), g AS (
        SELECT f.category_id, f.subcategory_id,
          COALESCE(SUM(f.total) FILTER (WHERE f.cur), 0) AS cur_value,
          COALESCE(SUM(f.total) FILTER (WHERE f.prev), 0) AS prev_value
        FROM f
        GROUP BY f.category_id, f.subcategory_id
        HAVING COUNT(*) FILTER (WHERE f.cur) > 0
      ), r AS (
        SELECT g.*, SUM(g.cur_value) OVER (PARTITION BY g.category_id) AS category_value
        FROM g
      )
      SELECT c.name AS category_name, s.name AS subcategory_name,
        r.cur_value::text AS cur_value, r.prev_value::text AS prev_value,
        r.category_value::text AS category_value
      FROM r
      LEFT JOIN categories c ON c.id = r.category_id
      LEFT JOIN subcategories s ON s.id = r.subcategory_id
      ORDER BY r.category_value DESC, c.name ASC, r.category_id ASC,
        r.cur_value DESC, s.name ASC NULLS LAST, r.subcategory_id ASC NULLS LAST
      LIMIT ${limit}::int`
      .returnsRow({
        category_name: NULLABLE_TEXT,
        subcategory_name: NULLABLE_TEXT,
        cur_value: TEXT,
        prev_value: TEXT,
        category_value: TEXT,
      })
      .build(),
  )) as TRow[];
  return rows.map(row => ({
    categoryName: row['category_name'] as string | null,
    subcategoryName: row['subcategory_name'] as string | null,
    value: row['cur_value'] as string,
    previous: row['prev_value'] as string,
    categoryValue: row['category_value'] as string,
  }));
}

export interface IItemAggregateRow {
  /** null = sales/refunds that carry no item (the "Unassigned" row). */
  readonly itemId: string | null;
  readonly name: string | null;
  readonly itemType: string | null;
  readonly categoryName: string | null;
  readonly gross: string;
  readonly refund: string;
  readonly quantity: string;
  readonly cost: string;
  /** Income rows in the window with no unit_cost snapshot (cost is incomplete when > 0). */
  readonly uncostedRows: number;
  readonly grossPrev: string;
  readonly refundPrev: string;
  readonly quantityPrev: string;
  readonly costPrev: string;
  readonly uncostedRowsPrev: number;
}

export interface IItemFilter {
  /** '' = every item. */
  readonly itemId: string;
  readonly itemType: string;
  readonly categoryId: string;
}

/**
 * ANL-04 / ANL-05: per-item totals for both windows in one pass.
 * Quantity and cost come from income rows only: a refund is an amount, not a returned quantity.
 * Items appear when they have activity in the current window; sales without an item are one
 * row with a null itemId so the rows reconcile with ANL-01.
 */
export async function aggregateItems(
  host: TRawHost,
  windows: IWindowPair,
  filter: IItemFilter,
): Promise<IItemAggregateRow[]> {
  const { cf, ct, pf, pt } = windowParams(windows);
  const { itemId, itemType, categoryId } = filter;
  const rows = (await host.query(
    host.raw.sql`
      WITH f AS (
        SELECT CASE WHEN t.type = 'refund' THEN o.item_id ELSE t.item_id END AS item_id,
          t.type, t.total, t.quantity, t.unit_cost,
          (t.occurred_at >= ${cf}::timestamptz AND t.occurred_at < ${ct}::timestamptz) AS cur,
          (t.occurred_at >= ${pf}::timestamptz AND t.occurred_at < ${pt}::timestamptz) AS prev
        FROM transactions t
        LEFT JOIN transactions o ON o.id = t.original_transaction_id
        WHERE t.type IN ('income', 'refund') AND t.status NOT IN ('cancelled', 'draft')
          AND ((t.occurred_at >= ${cf}::timestamptz AND t.occurred_at < ${ct}::timestamptz)
            OR (t.occurred_at >= ${pf}::timestamptz AND t.occurred_at < ${pt}::timestamptz))
      )
      SELECT f.item_id::text AS item_id, i.name AS name, i.item_type AS item_type,
        c.name AS category_name,
        COALESCE(SUM(f.total) FILTER (WHERE f.cur AND f.type = 'income'), 0)::text AS gross,
        COALESCE(SUM(f.total) FILTER (WHERE f.cur AND f.type = 'refund'), 0)::text AS refund,
        COALESCE(SUM(f.quantity) FILTER (WHERE f.cur AND f.type = 'income'), 0)::text AS quantity,
        COALESCE(SUM(f.quantity * f.unit_cost) FILTER (WHERE f.cur AND f.type = 'income'), 0)::text AS cost,
        (COUNT(*) FILTER (WHERE f.cur AND f.type = 'income' AND f.unit_cost IS NULL))::int AS uncosted,
        COALESCE(SUM(f.total) FILTER (WHERE f.prev AND f.type = 'income'), 0)::text AS gross_prev,
        COALESCE(SUM(f.total) FILTER (WHERE f.prev AND f.type = 'refund'), 0)::text AS refund_prev,
        COALESCE(SUM(f.quantity) FILTER (WHERE f.prev AND f.type = 'income'), 0)::text AS quantity_prev,
        COALESCE(SUM(f.quantity * f.unit_cost) FILTER (WHERE f.prev AND f.type = 'income'), 0)::text AS cost_prev,
        (COUNT(*) FILTER (WHERE f.prev AND f.type = 'income' AND f.unit_cost IS NULL))::int AS uncosted_prev
      FROM f
      LEFT JOIN items i ON i.id = f.item_id
      LEFT JOIN categories c ON c.id = i.category_id
      WHERE (${itemId}::text = '' OR f.item_id = NULLIF(${itemId}::text, '')::uuid)
        AND (${itemType}::text = '' OR i.item_type = ${itemType}::text)
        AND (${categoryId}::text = '' OR i.category_id = NULLIF(${categoryId}::text, '')::uuid)
      GROUP BY f.item_id, i.name, i.item_type, c.name
      HAVING COUNT(*) FILTER (WHERE f.cur) > 0`
      .returnsRow({
        item_id: NULLABLE_TEXT,
        name: NULLABLE_TEXT,
        item_type: NULLABLE_TEXT,
        category_name: NULLABLE_TEXT,
        gross: TEXT,
        refund: TEXT,
        quantity: TEXT,
        cost: TEXT,
        uncosted: INT,
        gross_prev: TEXT,
        refund_prev: TEXT,
        quantity_prev: TEXT,
        cost_prev: TEXT,
        uncosted_prev: INT,
      })
      .build(),
  )) as TRow[];
  return rows.map(row => ({
    itemId: row['item_id'] as string | null,
    name: row['name'] as string | null,
    itemType: row['item_type'] as string | null,
    categoryName: row['category_name'] as string | null,
    gross: row['gross'] as string,
    refund: row['refund'] as string,
    quantity: row['quantity'] as string,
    cost: row['cost'] as string,
    uncostedRows: row['uncosted'] as number,
    grossPrev: row['gross_prev'] as string,
    refundPrev: row['refund_prev'] as string,
    quantityPrev: row['quantity_prev'] as string,
    costPrev: row['cost_prev'] as string,
    uncostedRowsPrev: row['uncosted_prev'] as number,
  }));
}

export const ItemSlice = { DayOfWeek: 'dayOfWeek', Month: 'month' } as const;
export type TItemSlice = (typeof ItemSlice)[keyof typeof ItemSlice];

export interface IItemSliceRow {
  readonly key: string;
  readonly netRevenue: string;
  readonly count: number;
}

/** ANL-05 byDayOfWeek / byMonth: net revenue (income - refunds) of one item per slice key. */
export async function aggregateItemSlices(
  host: TRawHost,
  itemId: string,
  range: Pick<IAnalyticsRange, 'fromInstant' | 'toInstant'>,
  slice: TItemSlice,
  timeZone: string,
): Promise<IItemSliceRow[]> {
  const from = range.fromInstant.toISOString();
  const to = range.toInstant.toISOString();
  const rows = (await host.query(
    host.raw.sql`
      SELECT CASE ${slice}::text
               WHEN 'dayOfWeek' THEN (extract(isodow FROM t.occurred_at AT TIME ZONE ${timeZone}::text))::int::text
               ELSE to_char(t.occurred_at AT TIME ZONE ${timeZone}::text, 'YYYY-MM')
             END AS key,
        COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.total ELSE -t.total END), 0)::text AS net,
        (COUNT(*) FILTER (WHERE t.type = 'income'))::int AS cnt
      FROM transactions t
      LEFT JOIN transactions o ON o.id = t.original_transaction_id
      WHERE t.type IN ('income', 'refund') AND t.status NOT IN ('cancelled', 'draft')
        AND t.occurred_at >= ${from}::timestamptz AND t.occurred_at < ${to}::timestamptz
        AND (CASE WHEN t.type = 'refund' THEN o.item_id ELSE t.item_id END) = ${itemId}::uuid
      GROUP BY 1
      ORDER BY 1`
      .returnsRow({ key: TEXT, net: TEXT, cnt: INT })
      .build(),
  )) as TRow[];
  return rows.map(row => ({
    key: row['key'] as string,
    netRevenue: row['net'] as string,
    count: row['cnt'] as number,
  }));
}

export interface ITopCustomerRow {
  readonly customerId: string;
  readonly name: string;
  readonly netRevenue: string;
  readonly transactionCount: number;
}

export async function findTopCustomers(
  host: TRawHost,
  itemId: string,
  range: Pick<IAnalyticsRange, 'fromInstant' | 'toInstant'>,
  limit: number,
): Promise<ITopCustomerRow[]> {
  const from = range.fromInstant.toISOString();
  const to = range.toInstant.toISOString();
  const rows = (await host.query(
    host.raw.sql`
      SELECT cu.id::text AS customer_id, cu.name AS name,
        SUM(CASE WHEN t.type = 'income' THEN t.total ELSE -t.total END)::text AS net,
        (COUNT(*) FILTER (WHERE t.type = 'income'))::int AS cnt
      FROM transactions t
      JOIN customers cu ON cu.id = t.customer_id
      LEFT JOIN transactions o ON o.id = t.original_transaction_id
      WHERE t.type IN ('income', 'refund') AND t.status NOT IN ('cancelled', 'draft')
        AND t.occurred_at >= ${from}::timestamptz AND t.occurred_at < ${to}::timestamptz
        AND (CASE WHEN t.type = 'refund' THEN o.item_id ELSE t.item_id END) = ${itemId}::uuid
      GROUP BY cu.id, cu.name
      ORDER BY SUM(CASE WHEN t.type = 'income' THEN t.total ELSE -t.total END) DESC, cu.name ASC, cu.id ASC
      LIMIT ${limit}::int`
      .returnsRow({ customer_id: TEXT, name: TEXT, net: TEXT, cnt: INT })
      .build(),
  )) as TRow[];
  return rows.map(row => ({
    customerId: row['customer_id'] as string,
    name: row['name'] as string,
    netRevenue: row['net'] as string,
    transactionCount: row['cnt'] as number,
  }));
}

/** First business day with a qualifying transaction (null on an empty ledger). */
export async function findFirstActivityDate(
  host: TRawHost,
  timeZone: string,
): Promise<string | null> {
  const rows = (await host.query(
    host.raw.sql`
      SELECT to_char(MIN(t.occurred_at) AT TIME ZONE ${timeZone}::text, 'YYYY-MM-DD') AS first_day
      FROM transactions t
      WHERE t.status NOT IN ('cancelled', 'draft')`
      .returnsRow({ first_day: NULLABLE_TEXT })
      .build(),
  )) as TRow[];
  return (rows[0]?.['first_day'] as string | null | undefined) ?? null;
}

export const findCategoryRef = (host: TOrmHost, id: string) =>
  host.orm.public.Category.where({ id }).first();

export const findItemRef = (host: TOrmHost, id: string) =>
  host.orm.public.Item.include('category', c => c.select('id', 'name'))
    .where({ id })
    .first();

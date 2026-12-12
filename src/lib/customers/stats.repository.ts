import { type TStatusFilter } from "../common/constants";
import { escapeLike, type TRawHost } from "../common/db-helpers";
import type { TSortOrder } from "../common/pagination";

import { MIN_PHONE_SEARCH_DIGITS, type TCustomerSortField } from "./constants";

export interface ICustomerFilter {
  readonly id: string | null;
  readonly status: TStatusFilter;
  readonly search: string | null;
}

export interface ICustomerSort {
  readonly sortBy: TCustomerSortField;
  readonly sortOrder: TSortOrder;
}

export interface ICustomerStatsRow {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly company: string | null;
  readonly notes: string | null;
  readonly status: string;
  readonly createdById: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  /** Exact decimal text with 2 places, computed in PostgreSQL (never a JS number). */
  readonly totalPurchases: string;
  readonly transactionCount: number;
  readonly firstPurchaseAt: Date | null;
  readonly lastPurchaseAt: Date | null;
}

/** Search terms: name/email substring, plus a digits-only substring for phone numbers. */
function searchParams(search: string | null): { text: string; phone: string } {
  if (!search) {
    return { text: "", phone: "" };
  }
  const digits = search.replace(/\D/g, "");
  return {
    text: `%${escapeLike(search)}%`,
    phone: digits.length >= MIN_PHONE_SEARCH_DIGITS ? `%${digits}%` : "",
  };
}

/**
 * THE customer statistics definition, used by both the list (CUS-01) and the detail (CUS-03).
 *
 *   totalPurchases   = SUM(non-cancelled income totals)
 *                      - SUM(non-cancelled refunds against those non-cancelled incomes)
 *   transactionCount = COUNT(non-cancelled income transactions); refunds and expenses excluded
 *   first/lastPurchaseAt = MIN/MAX(occurred_at) of those income transactions
 *
 * Aggregation happens in PostgreSQL over the filtered customer set only (no N+1, no in-memory
 * totals); pagination (LIMIT/OFFSET) is applied after the stats are joined, so it cannot
 * change them.
 */
export async function queryCustomerRows(
  host: TRawHost,
  filter: ICustomerFilter,
  sort: ICustomerSort,
  limit: number,
  offset: number,
): Promise<ICustomerStatsRow[]> {
  const tx = host;
  const { text, phone } = searchParams(filter.search);
  const idText = filter.id ?? "";
  const { sortBy, sortOrder } = sort;
  const rows = await tx.query(
    tx.raw.sql`
      WITH filtered AS (
        SELECT c.*
        FROM customers c
        WHERE (${idText}::text = '' OR c.id::text = ${idText}::text)
          AND (${filter.status}::text = 'all' OR c.status = ${filter.status}::text)
          AND (${text}::text = ''
               OR c.name ILIKE ${text}::text ESCAPE '\\'
               OR c.email ILIKE ${text}::text ESCAPE '\\'
               OR (${phone}::text <> '' AND c.phone LIKE ${phone}::text))
      ),
      inc AS (
        SELECT t.customer_id,
               SUM(t.total) AS gross,
               COUNT(*)::int AS cnt,
               MIN(t.occurred_at) AS first_at,
               MAX(t.occurred_at) AS last_at
        FROM transactions t
        WHERE t.type = 'income' AND t.status <> 'cancelled'
          AND t.customer_id IN (SELECT id FROM filtered)
        GROUP BY t.customer_id
      ),
      ref AS (
        SELECT i.customer_id, SUM(r.total) AS refunded
        FROM transactions r
        JOIN transactions i ON i.id = r.original_transaction_id
        WHERE r.type = 'refund' AND r.status <> 'cancelled'
          AND i.type = 'income' AND i.status <> 'cancelled'
          AND i.customer_id IN (SELECT id FROM filtered)
        GROUP BY i.customer_id
      )
      SELECT f.id::text AS id, f.name, f.phone, f.email, f.company, f.notes, f.status,
             f.created_by::text AS created_by,
             to_char(f.created_at AT TIME ZONE 'UTC',
               'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
             to_char(f.updated_at AT TIME ZONE 'UTC',
               'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at,
             (COALESCE(inc.gross, 0) - COALESCE(ref.refunded, 0))::numeric(14,2)::text
                AS total_purchases,
             COALESCE(inc.cnt, 0) AS transaction_count,
             to_char(inc.first_at AT TIME ZONE 'UTC',
               'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS first_purchase_at,
             to_char(inc.last_at AT TIME ZONE 'UTC',
               'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS last_purchase_at
      FROM filtered f
      LEFT JOIN inc ON inc.customer_id = f.id
      LEFT JOIN ref ON ref.customer_id = f.id
      ORDER BY
        CASE WHEN ${sortBy}::text = 'name' AND ${sortOrder}::text = 'asc'
          THEN lower(f.name) END ASC,
        CASE WHEN ${sortBy}::text = 'name' AND ${sortOrder}::text = 'desc'
          THEN lower(f.name) END DESC,
        CASE WHEN ${sortBy}::text = 'totalPurchases' AND ${sortOrder}::text = 'asc'
             THEN COALESCE(inc.gross, 0) - COALESCE(ref.refunded, 0) END ASC,
        CASE WHEN ${sortBy}::text = 'totalPurchases' AND ${sortOrder}::text = 'desc'
             THEN COALESCE(inc.gross, 0) - COALESCE(ref.refunded, 0) END DESC,
        CASE WHEN ${sortBy}::text = 'transactionCount' AND ${sortOrder}::text = 'asc'
             THEN COALESCE(inc.cnt, 0) END ASC,
        CASE WHEN ${sortBy}::text = 'transactionCount' AND ${sortOrder}::text = 'desc'
             THEN COALESCE(inc.cnt, 0) END DESC,
        CASE WHEN ${sortBy}::text = 'lastPurchaseAt' AND ${sortOrder}::text = 'asc'
          THEN inc.last_at END ASC NULLS LAST,
        CASE WHEN ${sortBy}::text = 'lastPurchaseAt' AND ${sortOrder}::text = 'desc'
          THEN inc.last_at END DESC NULLS LAST,
        f.id ASC
      LIMIT ${limit}::int OFFSET ${offset}::int`
      .returnsRow({
        id: { codecId: "pg/text@1", nullable: false },
        name: { codecId: "pg/text@1", nullable: false },
        phone: { codecId: "pg/text@1", nullable: true },
        email: { codecId: "pg/text@1", nullable: true },
        company: { codecId: "pg/text@1", nullable: true },
        notes: { codecId: "pg/text@1", nullable: true },
        status: { codecId: "pg/text@1", nullable: false },
        created_by: { codecId: "pg/text@1", nullable: true },
        created_at: { codecId: "pg/text@1", nullable: false },
        updated_at: { codecId: "pg/text@1", nullable: false },
        total_purchases: { codecId: "pg/text@1", nullable: false },
        transaction_count: { codecId: "pg/int4@1", nullable: false },
        first_purchase_at: { codecId: "pg/text@1", nullable: true },
        last_purchase_at: { codecId: "pg/text@1", nullable: true },
      })
      .build(),
  );
  const toDate = (value: string | null): Date | null =>
    value ? new Date(value) : null;
  return (rows as Array<Record<string, string | number | null>>).map((row) => ({
    id: row["id"] as string,
    name: row["name"] as string,
    phone: row["phone"] as string | null,
    email: row["email"] as string | null,
    company: row["company"] as string | null,
    notes: row["notes"] as string | null,
    status: row["status"] as string,
    createdById: row["created_by"] as string | null,
    createdAt: new Date(row["created_at"] as string),
    updatedAt: new Date(row["updated_at"] as string),
    totalPurchases: row["total_purchases"] as string,
    transactionCount: row["transaction_count"] as number,
    firstPurchaseAt: toDate(row["first_purchase_at"] as string | null),
    lastPurchaseAt: toDate(row["last_purchase_at"] as string | null),
  }));
}

/** Total rows matching the list filter (independent of page and of the statistics). */
export async function countCustomers(
  host: TRawHost,
  filter: ICustomerFilter,
): Promise<number> {
  const tx = host;
  const { text, phone } = searchParams(filter.search);
  const rows = await tx.query(
    tx.raw.sql`
      SELECT COUNT(*)::int AS total
      FROM customers c
      WHERE (${filter.status}::text = 'all' OR c.status = ${filter.status}::text)
        AND (${text}::text = ''
             OR c.name ILIKE ${text}::text ESCAPE '\\'
             OR c.email ILIKE ${text}::text ESCAPE '\\'
             OR (${phone}::text <> '' AND c.phone LIKE ${phone}::text))`
      .returnsRow({ total: { codecId: "pg/int4@1", nullable: false } })
      .build(),
  );
  return (rows as Array<{ total: number }>)[0]?.total ?? 0;
}

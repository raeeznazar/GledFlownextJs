import type { TRawHost } from '../common/db-helpers';
import type { TListScope } from '../transactions/constants';

import type { IWindow } from './windows';

/** One row per payment method that has qualifying activity in either window. */
export interface IMethodRow {
  readonly paymentMethodId: string;
  readonly paymentMethodName: string;
  readonly activity: {
    readonly transactionCount: number;
    readonly incomeCount: number;
    readonly expenseCount: number;
    readonly refundCount: number;
    readonly recordedByMeCount: number;
  };
  // Exact decimal text from PostgreSQL; never a JS number.
  readonly current: { readonly income: string; readonly refund: string; readonly expense: string };
  readonly previous: { readonly income: string; readonly refund: string; readonly expense: string };
}

const TEXT = { codecId: 'pg/text@1', nullable: false } as const;
const INT = { codecId: 'pg/int4@1', nullable: false } as const;

/**
 * Single aggregation pass over the (type, status, occurred_at) index range of the two day windows,
 * grouped by payment method with conditional aggregates. Nothing is loaded row by row.
 *
 * - Qualifying = status is neither cancelled nor draft.
 * - Activity counts honour the caller's scope (own = recorded_by the caller); the money sums are
 *   unscoped because the service only reads them for callers that hold transaction:view_all.
 * - A refund is counted on its own occurred_at, never on the original sale's date.
 * - The previous window may be empty (compare = none): it then matches no rows.
 */
export async function aggregateWindows(
  host: TRawHost,
  windows: { current: IWindow; previous: IWindow },
  scope: { readonly kind: TListScope | null; readonly userId: string },
): Promise<IMethodRow[]> {
  const cf = windows.current.from.toISOString();
  const ct = windows.current.to.toISOString();
  const pf = windows.previous.from.toISOString();
  const pt = windows.previous.to.toISOString();
  const scopeUser = scope.kind === 'own' ? scope.userId : '';
  // No transaction read permission at all: the activity counts must stay zero and unused.
  const activityAllowed = scope.kind === null ? 'f' : 't';
  const me = scope.userId;

  const rows = await host.query(
    host.raw.sql`
      SELECT pm.id::text AS pm_id, pm.name AS pm_name,
        COUNT(*) FILTER (WHERE c.cur AND c.scoped)::int AS cnt_all,
        COUNT(*) FILTER (WHERE c.cur AND c.scoped AND t.type = 'income')::int AS cnt_income,
        COUNT(*) FILTER (WHERE c.cur AND c.scoped AND t.type = 'expense')::int AS cnt_expense,
        COUNT(*) FILTER (WHERE c.cur AND c.scoped AND t.type = 'refund')::int AS cnt_refund,
        COUNT(*) FILTER (
          WHERE c.cur AND c.scoped AND t.recorded_by::text = ${me}::text)::int AS cnt_me,
        COALESCE(SUM(t.total) FILTER (WHERE c.cur AND t.type = 'income'), 0)::text AS cur_income,
        COALESCE(SUM(t.total) FILTER (WHERE c.cur AND t.type = 'refund'), 0)::text AS cur_refund,
        COALESCE(SUM(t.total) FILTER (WHERE c.cur AND t.type = 'expense'), 0)::text AS cur_expense,
        COALESCE(SUM(t.total) FILTER (WHERE c.prev AND t.type = 'income'), 0)::text AS prev_income,
        COALESCE(SUM(t.total) FILTER (WHERE c.prev AND t.type = 'refund'), 0)::text AS prev_refund,
        COALESCE(SUM(t.total) FILTER (WHERE c.prev AND t.type = 'expense'), 0)::text AS prev_expense
      FROM transactions t
      JOIN payment_methods pm ON pm.id = t.payment_method_id
      CROSS JOIN LATERAL (
        SELECT (t.occurred_at >= ${cf}::timestamptz AND t.occurred_at < ${ct}::timestamptz) AS cur,
               (t.occurred_at >= ${pf}::timestamptz AND t.occurred_at < ${pt}::timestamptz) AS prev,
               (${activityAllowed}::text = 't'
                 AND (${scopeUser}::text = ''
                       OR t.recorded_by::text = ${scopeUser}::text)) AS scoped
      ) c
      WHERE t.status NOT IN ('cancelled', 'draft')
        AND ((t.occurred_at >= ${cf}::timestamptz AND t.occurred_at < ${ct}::timestamptz)
          OR (t.occurred_at >= ${pf}::timestamptz AND t.occurred_at < ${pt}::timestamptz))
      GROUP BY pm.id, pm.name
      ORDER BY pm.name, pm.id`
      .returnsRow({
        pm_id: TEXT,
        pm_name: TEXT,
        cnt_all: INT,
        cnt_income: INT,
        cnt_expense: INT,
        cnt_refund: INT,
        cnt_me: INT,
        cur_income: TEXT,
        cur_refund: TEXT,
        cur_expense: TEXT,
        prev_income: TEXT,
        prev_refund: TEXT,
        prev_expense: TEXT,
      })
      .build(),
  );

  return (rows as Array<Record<string, string | number>>).map(row => ({
    paymentMethodId: row['pm_id'] as string,
    paymentMethodName: row['pm_name'] as string,
    activity: {
      transactionCount: row['cnt_all'] as number,
      incomeCount: row['cnt_income'] as number,
      expenseCount: row['cnt_expense'] as number,
      refundCount: row['cnt_refund'] as number,
      recordedByMeCount: row['cnt_me'] as number,
    },
    current: {
      income: row['cur_income'] as string,
      refund: row['cur_refund'] as string,
      expense: row['cur_expense'] as string,
    },
    previous: {
      income: row['prev_income'] as string,
      refund: row['prev_refund'] as string,
      expense: row['prev_expense'] as string,
    },
  }));
}

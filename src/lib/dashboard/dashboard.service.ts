import { db } from '@/prisma/db';

import { validationFailed } from '../common/errors';
import type { TListScope } from '../transactions/constants';
import { toZonedIso } from '../transactions/date-range';
import { type TDecimal } from '../transactions/money';
import { resolveScope } from '../transactions/scope.service';

import { collectionToJson, getCollection, type ICollection } from '../analytics/collection';

import { canSeeFinancials } from './access';
import { CompareMode } from './constants';
import { buildMetric, sum, type IMetric } from './metrics';
import { aggregateWindows, type IMethodRow } from './repository';
import type { TSummaryQuery } from './schemas';
import { cachedSummary, summaryCacheKey } from './summary-cache';
import { resolveWindows, windowToIso } from './windows';

export interface ISummaryActor {
  readonly userId: string;
  readonly permissions: readonly string[];
  readonly timeZone: string;
}

export interface IActivity {
  readonly transactionCount: number;
  readonly incomeCount: number;
  readonly expenseCount: number;
  readonly refundCount: number;
  readonly recordedByMeCount: number;
}

export interface IFinancials {
  readonly sales: IMetric;
  readonly refunds: IMetric;
  readonly netRevenue: IMetric;
  readonly expenses: IMetric;
  /** Estimated: cost of goods is not included (no cost source until D-15 is confirmed). */
  readonly profit: IMetric;
  readonly collection: {
    readonly total: string;
    readonly byPaymentMethod: ReadonlyArray<{
      readonly paymentMethod: { readonly id: string; readonly name: string };
      readonly amount: string;
    }>;
  };
}

export interface IDashboardSummary {
  readonly date: string;
  readonly asOf: string;
  readonly scope: TListScope | null;
  readonly activity?: IActivity;
  readonly financials?: IFinancials;
  readonly comparison: {
    readonly mode: string;
    readonly previousRange: { readonly from: string; readonly to: string } | null;
  };
}

/** Re-exported: the rule now lives in `./access` so reports can share it without this module. */
export { canSeeFinancials };

interface IPair {
  readonly current: TDecimal;
  readonly previous: TDecimal;
}

function totals(rows: readonly IMethodRow[], field: 'income' | 'refund' | 'expense'): IPair {
  return {
    current: sum(rows.map(row => row.current[field])),
    previous: sum(rows.map(row => row.previous[field])),
  };
}

export function buildFinancials(
  rows: readonly IMethodRow[],
  hasPrevious: boolean,
  collection: ICollection,
): IFinancials {
  const income = totals(rows, 'income');
  const refund = totals(rows, 'refund');
  const expense = totals(rows, 'expense');
  const net: IPair = {
    current: income.current.minus(refund.current),
    previous: income.previous.minus(refund.previous),
  };
  const profit: IPair = {
    current: net.current.minus(expense.current),
    previous: net.previous.minus(expense.previous),
  };
  const metric = (pair: IPair): IMetric =>
    buildMetric(pair.current, hasPrevious ? pair.previous : null);

  return {
    sales: metric(income),
    refunds: metric(refund),
    netRevenue: metric(net),
    expenses: metric(expense),
    profit: metric(profit),
    // Spec 10: one shared formula (analytics/collection.ts), also behind ANL-03.
    collection: collectionToJson(collection),
  };
}

export async function getDashboardSummary(
  actor: ISummaryActor,
  query: TSummaryQuery,
  now: Date = new Date(),
): Promise<IDashboardSummary> {
  const windows = resolveWindows(query.date, query.compare, actor.timeZone, now);
  if ('error' in windows) {
    throw validationFailed([
      { field: 'date', code: 'IN_FUTURE', message: 'The dashboard date cannot be in the future.' },
    ]);
  }
  const scope = resolveScope(actor.permissions);
  const financials = canSeeFinancials(actor.permissions);
  const key = summaryCacheKey({
    userId: actor.userId,
    date: windows.date,
    compare: query.compare,
    scope: scope ?? 'none',
    financials,
    timeZone: actor.timeZone,
  });

  const summary = await cachedSummary(key, async () => {
    // An empty previous window (compare = none) matches nothing.
    const previous = windows.previous ?? { from: windows.current.from, to: windows.current.from };
    // Accepted: these two reads run on separate connections, so they are not one snapshot. A
    // transaction committed between them can show in one figure and not the other until the
    // next refresh (the summary cache is invalidated on every transaction write).
    const [rows, collection] = await Promise.all([
      aggregateWindows(
        db,
        { current: windows.current, previous },
        { kind: scope, userId: actor.userId },
      ),
      financials
        ? getCollection(
            db,
            { fromInstant: windows.current.from, toInstant: windows.current.to },
            actor.timeZone,
          )
        : Promise.resolve(null),
    ]);

    const activity: IActivity | undefined = scope
      ? {
          transactionCount: rows.reduce((n, r) => n + r.activity.transactionCount, 0),
          incomeCount: rows.reduce((n, r) => n + r.activity.incomeCount, 0),
          expenseCount: rows.reduce((n, r) => n + r.activity.expenseCount, 0),
          refundCount: rows.reduce((n, r) => n + r.activity.refundCount, 0),
          recordedByMeCount: rows.reduce((n, r) => n + r.activity.recordedByMeCount, 0),
        }
      : undefined;

    return {
      date: windows.date,
      asOf: toZonedIso(now, actor.timeZone),
      scope,
      ...(activity ? { activity } : {}),
      ...(collection
        ? { financials: buildFinancials(rows, windows.previous !== null, collection) }
        : {}),
      comparison: {
        mode: query.compare,
        previousRange:
          windows.previous && query.compare !== CompareMode.None
            ? windowToIso(windows.previous, actor.timeZone)
            : null,
      },
    };
  });
  // A cache hit keeps the numbers of its computation time; asOf is always the response time.
  // (For "today" the comparison cut-off inside the cached numbers is at most the TTL old.)
  return { ...summary, asOf: toZonedIso(now, actor.timeZone) };
}

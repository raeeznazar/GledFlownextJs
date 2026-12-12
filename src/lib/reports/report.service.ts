import { db } from '@/prisma/db';

import {
  getBreakdown,
  getItemRankings,
  getSummary,
  getTrends,
  type IAnalyticsActor,
} from '../analytics/analytics.service';
import {
  BreakdownDimension,
  CompareBy,
  ItemRankBy,
  SummaryMetric,
  TrendMetric,
  UNCATEGORISED_LABEL,
  type TGranularity,
  type TSummaryMetric,
  type TTrendMetric,
} from '../analytics/constants';
import { resolveAnalyticsRanges, type IResolvedAnalyticsRanges } from '../analytics/date-range';
import type { IItemRowJson } from '../analytics/item-metrics';
import { changePercent, marginOf, percentOf } from '../analytics/metrics';
import { aggregateExpenseSubcategories, findLargestExpenses } from '../analytics/repository';
import type {
  IBreakdownJson,
  ISummaryResult,
  ITrendsResult,
  TSummaryMetricValue,
} from '../analytics/types';
import { readAnalyticsConfig } from '../common/config';
import { toZonedIso } from '../transactions/date-range';
import { formatMoney, toDecimal } from '../transactions/money';

import { assertCanViewReport } from './access';
import {
  REPORT_CATEGORY_LIMIT,
  REPORT_ITEM_TABLE_MAX,
  REPORT_LARGEST_EXPENSES_LIMIT,
  REPORT_SUBCATEGORY_ROWS,
  REPORT_TITLES,
  REPORT_TOP_ITEMS_LIMIT,
  ReportErrorCode,
  ReportType,
  type TReportType,
} from './constants';
import { assertRangeWithinLimit, autoGranularity } from './period';
import type { TReportQuery } from './schemas';
import type { IReportDocument, IReportSection, TCell } from './types';

export interface IReportActor extends IAnalyticsActor {
  readonly userId: string;
  /** Effective permissions; gate which report types the caller may build (see ./access). */
  readonly permissions: readonly string[];
}

/** The query handed to every analytics service: same range, comparison and clock as the report. */
interface IAnalyticsArgs {
  readonly datePreset?: TReportQuery['datePreset'];
  readonly dateFrom?: string;
  readonly dateTo?: string;
  readonly compare: TReportQuery['compare'];
}

interface IBuildContext {
  readonly actor: IAnalyticsActor;
  readonly args: IAnalyticsArgs;
  readonly granularity: TGranularity;
  readonly now: Date;
  readonly timeZone: string;
  readonly range: { fromInstant: Date; toInstant: Date };
  readonly compareRange: IResolvedAnalyticsRanges['compareRange'];
}

interface IBuilt {
  readonly summary: Record<string, unknown>;
  readonly sections: IReportSection[];
}

const ZERO_MONEY = formatMoney(toDecimal('0'));
const NO_SUBCATEGORY_LABEL = 'No subcategory';

/** `[Category, Amount, Share %, Change %]` rows of an ANL-03 result, plus an "Other" remainder. */
function breakdownRows(data: IBreakdownJson, withCount = false): TCell[][] {
  const rows: TCell[][] = data.rows.map(row =>
    withCount
      ? [row.label, row.value, row.count, row.sharePct]
      : [row.label, row.value, row.sharePct, row.changePct],
  );
  if (data.otherValue !== ZERO_MONEY) {
    rows.push(['Other', data.otherValue, null, null]);
  }
  return rows;
}

const bucketRows = (data: ITrendsResult, metrics: readonly TTrendMetric[]): TCell[][] =>
  data.buckets.map(bucket => [bucket.start, ...metrics.map(metric => bucket[metric] ?? null)]);

const itemRow = (item: IItemRowJson): TCell[] => [
  item.item.name,
  item.item.itemType,
  item.quantity,
  item.netRevenue,
  item.revenueSharePct,
  item.growthPct,
];

const pickMetrics = (
  summary: ISummaryResult,
  keys: readonly TSummaryMetric[],
): Record<string, TSummaryMetricValue | undefined> =>
  Object.fromEntries(keys.map(key => [key, summary.metrics[key]]));

// ---- Revenue --------------------------------------------------------------------------------

async function buildRevenue(ctx: IBuildContext): Promise<IBuilt> {
  const { actor, args, now } = ctx;
  const [summary, byCategory, items, series, refunds] = await Promise.all([
    getSummary(
      actor,
      {
        ...args,
        metrics: [SummaryMetric.GrossRevenue, SummaryMetric.Refunds, SummaryMetric.NetRevenue],
      },
      now,
    ),
    getBreakdown(
      actor,
      {
        ...args,
        type: 'income',
        dimension: BreakdownDimension.Category,
        limit: REPORT_CATEGORY_LIMIT,
      },
      now,
    ),
    getItemRankings(
      actor,
      {
        ...args,
        rankBy: ItemRankBy.Revenue,
        sortOrder: 'desc',
        limit: REPORT_TOP_ITEMS_LIMIT,
        page: 1,
      },
      now,
    ),
    getTrends(
      actor,
      {
        ...args,
        granularity: ctx.granularity,
        metrics: [TrendMetric.GrossRevenue, TrendMetric.Refunds, TrendMetric.NetRevenue],
      },
      now,
    ),
    getBreakdown(
      actor,
      {
        ...args,
        type: 'refund',
        dimension: BreakdownDimension.Category,
        limit: REPORT_CATEGORY_LIMIT,
      },
      now,
    ),
  ]);
  return {
    summary: pickMetrics(summary, ['grossRevenue', 'refunds', 'netRevenue']),
    sections: [
      {
        key: 'byCategory',
        title: 'Revenue by category',
        columns: ['Category', 'Amount', 'Share %', 'Change %'],
        rows: breakdownRows(byCategory),
      },
      {
        key: 'topItems',
        title: 'Top products and services',
        columns: ['Item', 'Type', 'Quantity', 'Net revenue', 'Share %', 'Growth %'],
        rows: items.items.map(itemRow),
      },
      {
        key: 'series',
        title: 'Revenue over time',
        columns: ['Period', 'Gross revenue', 'Refunds', 'Net revenue'],
        rows: bucketRows(series, [
          TrendMetric.GrossRevenue,
          TrendMetric.Refunds,
          TrendMetric.NetRevenue,
        ]),
      },
      {
        key: 'refunds',
        title: 'Refunds by category',
        columns: ['Category', 'Refunded', 'Count', 'Share %'],
        rows: breakdownRows(refunds, true),
      },
    ],
  };
}

// ---- Expense --------------------------------------------------------------------------------

async function buildExpense(ctx: IBuildContext): Promise<IBuilt> {
  const { actor, args, now } = ctx;
  const expense = { ...args, type: 'expense' } as const;
  const [summary, byCategory, subcategories, series, largest] = await Promise.all([
    getSummary(
      actor,
      { ...args, metrics: [SummaryMetric.Expenses, SummaryMetric.AverageDailyExpense] },
      now,
    ),
    getBreakdown(
      actor,
      { ...expense, dimension: BreakdownDimension.Category, limit: REPORT_CATEGORY_LIMIT },
      now,
    ),
    // One grouped query (category x subcategory) instead of one ANL-03 call per category.
    aggregateExpenseSubcategories(
      db,
      { current: ctx.range, previous: ctx.compareRange },
      REPORT_SUBCATEGORY_ROWS,
    ),
    getTrends(
      actor,
      { ...args, granularity: ctx.granularity, metrics: [TrendMetric.Expenses] },
      now,
    ),
    findLargestExpenses(db, ctx.range, ctx.timeZone, REPORT_LARGEST_EXPENSES_LIMIT),
  ]);
  const subRows: TCell[][] = subcategories.map(row => {
    const value = toDecimal(row.value);
    return [
      row.categoryName ?? UNCATEGORISED_LABEL,
      row.subcategoryName ?? NO_SUBCATEGORY_LABEL,
      formatMoney(value),
      percentOf(value, toDecimal(row.categoryValue)),
      ctx.compareRange ? changePercent(value, toDecimal(row.previous)) : null,
    ];
  });
  const largestExpense = summary.largestExpense ?? null;
  return {
    summary: {
      expenses: summary.metrics.expenses,
      averageDailyExpense: summary.metrics.averageDailyExpense?.value ?? null,
      largestExpense: largestExpense
        ? {
            amount: largestExpense.amount,
            category: largestExpense.category?.name ?? null,
            occurredOn: largestExpense.occurredOn,
          }
        : null,
    },
    sections: [
      {
        key: 'byCategory',
        title: 'Expenses by category',
        columns: ['Category', 'Amount', 'Share %', 'Change %'],
        rows: breakdownRows(byCategory),
      },
      {
        key: 'bySubcategory',
        title: 'Expenses by subcategory',
        columns: ['Category', 'Subcategory', 'Amount', 'Share of category %', 'Change %'],
        rows: subRows,
      },
      {
        key: 'series',
        title: 'Expenses over time',
        columns: ['Period', 'Amount'],
        rows: bucketRows(series, [TrendMetric.Expenses]),
      },
      {
        key: 'largestExpenses',
        title: 'Largest expenses',
        columns: ['Date', 'Category', 'Subcategory', 'Payee', 'Amount'],
        rows: largest.map(row => [
          row.occurredOn,
          row.categoryName,
          row.subcategoryName,
          row.payeeName,
          formatMoney(toDecimal(row.amount)),
        ]),
      },
    ],
  };
}

// ---- Profitability --------------------------------------------------------------------------

const ITEM_PAGE = 100;

interface IItemTable {
  readonly rows: TCell[][];
  /** Items that exist beyond the cap (0 when the table is complete). */
  readonly omitted: number;
}

async function itemProfitRows(ctx: IBuildContext): Promise<IItemTable> {
  const rows: TCell[][] = [];
  let total = 0;
  for (let page = 1; rows.length < REPORT_ITEM_TABLE_MAX; page += 1) {
    const { items, meta } = await getItemRankings(
      ctx.actor,
      { ...ctx.args, rankBy: ItemRankBy.Revenue, sortOrder: 'desc', limit: ITEM_PAGE, page },
      ctx.now,
    );
    total = meta.total;
    for (const item of items) {
      rows.push([
        item.item.name,
        item.item.itemType,
        item.quantity,
        item.netRevenue,
        item.cost,
        item.profit,
        item.marginPct,
      ]);
    }
    if (page >= meta.totalPages) {
      break;
    }
  }
  return { rows, omitted: Math.max(0, total - rows.length) };
}

async function buildProfitability(ctx: IBuildContext): Promise<IBuilt> {
  const { actor, args, now } = ctx;
  // [D-15] Item cost is only real when cost snapshots are approved; never estimated here.
  const costAvailable = readAnalyticsConfig().costEnabled;
  const [summary, series, itemTable] = await Promise.all([
    getSummary(
      actor,
      {
        ...args,
        metrics: [
          SummaryMetric.GrossRevenue,
          SummaryMetric.Refunds,
          SummaryMetric.NetRevenue,
          SummaryMetric.Expenses,
          SummaryMetric.Profit,
          SummaryMetric.Margin,
        ],
      },
      now,
    ),
    getTrends(
      actor,
      {
        ...args,
        granularity: ctx.granularity,
        metrics: [TrendMetric.NetRevenue, TrendMetric.Profit],
      },
      now,
    ),
    costAvailable
      ? itemProfitRows(ctx)
      : Promise.resolve<IItemTable>({ rows: [], omitted: 0 }),
  ]);
  const marginTrend: TCell[][] = series.buckets.map(bucket => [
    bucket.start,
    bucket.netRevenue ?? ZERO_MONEY,
    bucket.profit ?? ZERO_MONEY,
    marginOf(toDecimal(bucket.profit ?? '0'), toDecimal(bucket.netRevenue ?? '0')),
  ]);
  const itemSection: IReportSection = {
    key: 'itemProfitability',
    title: 'Profitability by product and service',
    columns: ['Item', 'Type', 'Quantity', 'Net revenue', 'Cost', 'Profit', 'Margin %'],
    rows: itemTable.rows,
    ...(itemTable.omitted > 0
      ? {
          truncated: {
            shown: itemTable.rows.length,
            total: itemTable.rows.length + itemTable.omitted,
            message: `Showing the top ${itemTable.rows.length} of ${
              itemTable.rows.length + itemTable.omitted
            } items by net revenue; the rest are not listed.`,
          },
        }
      : {}),
    ...(costAvailable
      ? {}
      : {
          unavailable: {
            code: ReportErrorCode.CostDataUnavailable,
            message:
              'Item cost data is not available, so per-item profit and margin are not reported.',
          },
        }),
  };
  return {
    summary: {
      ...pickMetrics(summary, [
        'grossRevenue',
        'refunds',
        'netRevenue',
        'expenses',
        'profit',
        'margin',
      ]),
      costAvailable,
    },
    sections: [
      {
        key: 'waterfall',
        title: 'Profitability waterfall',
        columns: ['Step', 'Amount'],
        rows: (summary.waterfall ?? []).map(step => [step.step, step.value]),
      },
      itemSection,
      {
        key: 'marginTrend',
        title: 'Margin trend',
        columns: ['Period', 'Net revenue', 'Profit', 'Margin %'],
        rows: marginTrend,
      },
    ],
  };
}

const BUILDERS: Record<TReportType, (ctx: IBuildContext) => Promise<IBuilt>> = {
  [ReportType.Revenue]: buildRevenue,
  [ReportType.Expense]: buildExpense,
  [ReportType.Profitability]: buildProfitability,
};

/**
 * The single report generator behind RPT-01 (JSON preview) and RPT-02 (exports). It owns no
 * financial calculation: every figure comes from the analytics services (ANL-01..ANL-04), so a
 * report and the analytics screens always agree for the same filters.
 */
export async function generateReport(
  actor: IReportActor,
  reportType: TReportType,
  query: TReportQuery,
  now: Date = new Date(),
): Promise<IReportDocument> {
  assertCanViewReport(actor.permissions, reportType);
  assertRangeWithinLimit(query);
  const args: IAnalyticsArgs = {
    ...(query.datePreset ? { datePreset: query.datePreset } : {}),
    ...(query.dateFrom ? { dateFrom: query.dateFrom, dateTo: query.dateTo } : {}),
    compare: query.compare ?? CompareBy.PreviousPeriod,
  };
  const ranges = resolveAnalyticsRanges(args, actor.timeZone, now);
  const granularity = query.granularity ?? autoGranularity(ranges.range);

  const [business, user, built] = await Promise.all([
    db.orm.public.BusinessSettings.first(),
    db.orm.public.User.where({ id: actor.userId }).first(),
    BUILDERS[reportType]({
      actor,
      args,
      granularity,
      now,
      timeZone: actor.timeZone,
      range: ranges.range,
      compareRange: ranges.compareRange,
    }),
  ]);
  return {
    reportType,
    title: REPORT_TITLES[reportType],
    business: { name: business?.name ?? '', currency: business?.currency ?? 'INR' },
    range: { from: ranges.range.from, to: ranges.range.to, label: ranges.range.label },
    compareRange: ranges.compareRange
      ? {
          from: ranges.compareRange.from,
          to: ranges.compareRange.to,
          mode: ranges.compareRange.mode,
        }
      : null,
    granularity,
    generatedAt: toZonedIso(now, actor.timeZone),
    generatedBy: { id: actor.userId, name: user?.name ?? '' },
    summary: built.summary,
    sections: built.sections,
  };
}

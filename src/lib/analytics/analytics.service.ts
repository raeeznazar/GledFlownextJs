import { db } from '@/prisma/db';

import { readAnalyticsConfig } from '../common/config';
import { paginate, type IPageMeta } from '../common/pagination';
import {
  addDays,
  formatYmd,
  startOfZonedDay,
  todayInZone,
  toZonedIso,
} from '../transactions/date-range';
import { formatMoney, toDecimal, ZERO, type TDecimal } from '../transactions/money';

import {
  bucketLabel,
  bucketStarts,
  countBuckets,
  lastMonthKeys,
  monthLabel,
  WEEKDAYS,
} from './buckets';
import { cachedAnalytics } from './cache';
import {
  ANALYTICS_CACHE_TTL_MS,
  BreakdownDimension,
  INSIGHTS_CACHE_TTL_MS,
  InsightKind,
  ITEM_MONTHLY_WINDOW,
  ItemRankBy,
  MAX_TREND_BUCKETS,
  RANKED_DIMENSIONS,
  SummaryMetric,
  TOP_CUSTOMERS_LIMIT,
  TrendMetric,
  UNCATEGORISED_LABEL,
  type TGranularity,
  type TSummaryMetric,
  type TTrendMetric,
} from './constants';
import {
  compareRangeToJson,
  rangeToJson,
  resolveAnalyticsRanges,
  type IAnalyticsRange,
  type IResolvedAnalyticsRanges,
} from './date-range';
import { costDataUnavailable, invalidField, itemNotFound, tooManyBuckets } from './errors';
import {
  hasEnoughHistory,
  historyDays,
  itemInsight,
  periodPhrase,
  runInsightRules,
  type IExpenseCategoryChange,
  type IInsightContext,
} from './insights';
import { buildItemMetrics, toItemRowJson, type IItemMetrics } from './item-metrics';
import {
  averagePerDay,
  buildMetric,
  buildNumberMetric,
  buildQuantityMetric,
  changePercent,
  computeFigures,
  marginOf,
  money,
  negatedMoney,
  percentOf,
  type IFigures,
} from './metrics';
import {
  ItemSlice,
  aggregateBreakdown,
  aggregateItemSlices,
  aggregateItems,
  aggregateTotals,
  aggregateTrend,
  findCategoryRef,
  findFirstActivityDate,
  findItemRef,
  findLargestExpense,
  findTopCustomers,
  type IBreakdownRow,
  type ITrendRow,
} from './repository';
import type {
  TBreakdownQuery,
  TInsightsQuery,
  TItemDetailQuery,
  TItemsQuery,
  TSummaryQuery,
  TTrendsQuery,
} from './schemas';

export interface IAnalyticsActor {
  readonly timeZone: string;
}

const ALL_SUMMARY_METRICS = Object.values(SummaryMetric);
const ALL_TREND_METRICS = Object.values(TrendMetric);
const WATERFALL_METRICS: readonly TSummaryMetric[] = [
  SummaryMetric.GrossRevenue,
  SummaryMetric.Refunds,
  SummaryMetric.NetRevenue,
  SummaryMetric.Expenses,
  SummaryMetric.Profit,
];

const windowsOf = (ranges: IResolvedAnalyticsRanges) => ({
  current: ranges.range,
  previous: ranges.compareRange,
});

const rangeKey = (ranges: IResolvedAnalyticsRanges): string =>
  [
    ranges.range.from,
    ranges.range.to,
    ranges.compareRange
      ? `${ranges.compareRange.mode}:${ranges.compareRange.from}:${ranges.compareRange.to}`
      : 'none',
  ].join('|');

// ---- ANL-01 ---------------------------------------------------------------------------------

export async function getSummary(
  actor: IAnalyticsActor,
  query: TSummaryQuery,
  now: Date = new Date(),
): Promise<Record<string, unknown>> {
  const ranges = resolveAnalyticsRanges(query, actor.timeZone, now);
  const requested = query.metrics ?? ALL_SUMMARY_METRICS;
  return cachedAnalytics(
    'summary',
    [actor.timeZone, rangeKey(ranges), requested.join(',')],
    ANALYTICS_CACHE_TTL_MS,
    async () => {
      const wants = (metric: TSummaryMetric): boolean => requested.includes(metric);
      const [currentTotals, previousTotals, largest] = await Promise.all([
        aggregateTotals(db, ranges.range),
        ranges.compareRange ? aggregateTotals(db, ranges.compareRange) : Promise.resolve(null),
        !query.metrics || wants(SummaryMetric.Expenses)
          ? findLargestExpense(db, ranges.range, actor.timeZone)
          : Promise.resolve(null),
      ]);
      const current = computeFigures(currentTotals);
      const previous = previousTotals ? computeFigures(previousTotals) : null;
      const hasComparison = previous !== null;

      const moneyMetric = (pick: (figures: IFigures) => TDecimal) =>
        buildMetric(pick(current), previous ? pick(previous) : null);
      const catalogue: Record<TSummaryMetric, () => unknown> = {
        grossRevenue: () => moneyMetric(f => f.grossRevenue),
        refunds: () => moneyMetric(f => f.refunds),
        netRevenue: () => moneyMetric(f => f.netRevenue),
        expenses: () => moneyMetric(f => f.expenses),
        profit: () => moneyMetric(f => f.profit),
        margin: () =>
          buildNumberMetric(
            marginOf(current.profit, current.netRevenue),
            previous ? marginOf(previous.profit, previous.netRevenue) : null,
            hasComparison,
          ),
        incomeCount: () =>
          buildNumberMetric(
            current.incomeCount,
            previous ? previous.incomeCount : null,
            hasComparison,
          ),
        averageDailyExpense: () =>
          buildMetric(
            averagePerDay(current.expenses, ranges.range.days),
            previous && ranges.compareRange
              ? averagePerDay(previous.expenses, ranges.compareRange.days)
              : null,
          ),
      };
      const metrics: Record<string, unknown> = {};
      for (const metric of requested) {
        metrics[metric] = catalogue[metric]();
      }

      const data: Record<string, unknown> = {
        range: rangeToJson(ranges.range),
        compareRange: ranges.compareRange ? compareRangeToJson(ranges.compareRange) : null,
        metrics,
      };
      if (largest) {
        data['largestExpense'] = {
          amount: formatMoney(largest.amount),
          category: largest.categoryId
            ? { id: largest.categoryId, name: largest.categoryName }
            : null,
          occurredOn: largest.occurredOn,
        };
      } else if (!query.metrics || wants(SummaryMetric.Expenses)) {
        data['largestExpense'] = null;
      }
      if (WATERFALL_METRICS.every(wants)) {
        data['waterfall'] = [
          { step: 'grossRevenue', value: money(current.grossRevenue) },
          { step: 'refunds', value: negatedMoney(current.refunds) },
          { step: 'netRevenue', value: money(current.netRevenue) },
          { step: 'expenses', value: negatedMoney(current.expenses) },
          { step: 'profit', value: money(current.profit) },
        ];
      }
      return data;
    },
  );
}

// ---- ANL-02 ---------------------------------------------------------------------------------

function assertBucketLimit(range: IAnalyticsRange, granularity: TGranularity): void {
  const buckets = countBuckets(range.from, range.to, granularity);
  if (buckets > MAX_TREND_BUCKETS) {
    throw tooManyBuckets(buckets, MAX_TREND_BUCKETS);
  }
}

/** Zero-filled buckets for one range; `pick` maps a DB row to the metric values to expose. */
function fillBuckets(
  range: IAnalyticsRange,
  granularity: TGranularity,
  rows: readonly ITrendRow[],
  metrics: readonly TTrendMetric[],
): Array<Record<string, string>> {
  const byBucket = new Map(rows.map(row => [row.bucket, row]));
  return bucketStarts(range.from, range.to, granularity).map(start => {
    const row = byBucket.get(start);
    const gross = toDecimal(row?.income ?? '0');
    const refunds = toDecimal(row?.refund ?? '0');
    const expenses = toDecimal(row?.expense ?? '0');
    const net = gross.minus(refunds);
    const values: Record<TTrendMetric, TDecimal> = {
      grossRevenue: gross,
      refunds,
      netRevenue: net,
      expenses,
      profit: net.minus(expenses),
    };
    const bucket: Record<string, string> = { start, label: bucketLabel(start, granularity) };
    for (const metric of metrics) {
      bucket[metric] = formatMoney(values[metric]);
    }
    return bucket;
  });
}

export async function getTrends(
  actor: IAnalyticsActor,
  query: TTrendsQuery,
  now: Date = new Date(),
): Promise<Record<string, unknown>> {
  const ranges = resolveAnalyticsRanges(query, actor.timeZone, now);
  assertBucketLimit(ranges.range, query.granularity);
  const metrics = query.metrics ?? ALL_TREND_METRICS;
  return cachedAnalytics(
    'trends',
    [actor.timeZone, rangeKey(ranges), query.granularity, metrics.join(',')],
    ANALYTICS_CACHE_TTL_MS,
    async () => {
      const [currentRows, previousRows] = await Promise.all([
        aggregateTrend(db, ranges.range, query.granularity, actor.timeZone, ''),
        ranges.compareRange
          ? aggregateTrend(db, ranges.compareRange, query.granularity, actor.timeZone, '')
          : Promise.resolve(null),
      ]);
      const data: Record<string, unknown> = {
        granularity: query.granularity,
        buckets: fillBuckets(ranges.range, query.granularity, currentRows, metrics),
      };
      if (ranges.compareRange && previousRows) {
        data['compareBuckets'] = fillBuckets(
          ranges.compareRange,
          query.granularity,
          previousRows,
          metrics,
        );
      }
      return data;
    },
  );
}

// ---- ANL-03 ---------------------------------------------------------------------------------

interface IBreakdownResult {
  readonly total: TDecimal;
  readonly rows: ReadonlyArray<{
    readonly key: string | null;
    readonly label: string;
    readonly value: TDecimal;
    readonly count: number;
    readonly previous: TDecimal | null;
    readonly changePct: number | null;
    readonly sharePct: number | null;
  }>;
  readonly otherValue: TDecimal;
}

const NULL_KEY_LABELS: Record<string, string> = {
  [BreakdownDimension.Category]: UNCATEGORISED_LABEL,
  [BreakdownDimension.Subcategory]: 'No subcategory',
};

function rowLabel(dimension: string, row: IBreakdownRow): string {
  switch (dimension) {
    case BreakdownDimension.DayOfWeek:
      return WEEKDAYS[Number(row.key) - 1] ?? String(row.key);
    case BreakdownDimension.HourOfDay:
      return `${String(row.key).padStart(2, '0')}:00`;
    case BreakdownDimension.Month:
      return monthLabel(String(row.key));
    default:
      return row.label ?? NULL_KEY_LABELS[dimension] ?? String(row.key);
  }
}

/** Shared by ANL-03 and ANL-06: groups, ranks, shares and compares one dimension. */
async function computeBreakdown(
  ranges: IResolvedAnalyticsRanges,
  timeZone: string,
  query: { type: string; dimension: string; categoryId?: string; limit: number },
): Promise<IBreakdownResult> {
  const dbRows = await aggregateBreakdown(db, windowsOf(ranges), {
    type: query.type,
    dimension: query.dimension,
    categoryId: query.categoryId ?? '',
    timeZone,
  });
  const hasComparison = ranges.compareRange !== null;
  // Month keys differ between the two windows, so a month-by-month comparison is meaningless.
  const comparable = hasComparison && query.dimension !== BreakdownDimension.Month;

  let source = dbRows;
  if (
    query.dimension === BreakdownDimension.DayOfWeek ||
    query.dimension === BreakdownDimension.HourOfDay
  ) {
    // Fixed axes (heatmap): every weekday / hour is present, zero when empty.
    const keys =
      query.dimension === BreakdownDimension.DayOfWeek
        ? [1, 2, 3, 4, 5, 6, 7]
        : Array.from({ length: 24 }, (_, hour) => hour);
    const present = new Map(dbRows.map(row => [row.key, row]));
    source = keys.map(
      key =>
        present.get(String(key)) ?? {
          key: String(key),
          label: null,
          value: '0',
          count: 0,
          previous: '0',
        },
    );
  }
  const total = source.reduce((sum, row) => sum.plus(toDecimal(row.value)), ZERO);
  const ranked = (RANKED_DIMENSIONS as readonly string[]).includes(query.dimension);
  const ordered = ranked
    ? [...source].sort(
        (a, b) =>
          toDecimal(b.value).comparedTo(toDecimal(a.value)) ||
          rowLabel(query.dimension, a).localeCompare(rowLabel(query.dimension, b)) ||
          String(a.key).localeCompare(String(b.key)),
      )
    : [...source].sort((a, b) =>
        String(a.key).localeCompare(String(b.key), undefined, { numeric: true }),
      );
  const shown = ranked ? ordered.slice(0, query.limit) : ordered;
  const shownTotal = shown.reduce((sum, row) => sum.plus(toDecimal(row.value)), ZERO);

  return {
    total,
    rows: shown.map(row => {
      const value = toDecimal(row.value);
      const previous = comparable ? toDecimal(row.previous) : null;
      return {
        key: row.key,
        label: rowLabel(query.dimension, row),
        value,
        count: row.count,
        previous,
        changePct: previous ? changePercent(value, previous) : null,
        sharePct: percentOf(value, total),
      };
    }),
    otherValue: total.minus(shownTotal),
  };
}

export async function getBreakdown(
  actor: IAnalyticsActor,
  query: TBreakdownQuery,
  now: Date = new Date(),
): Promise<Record<string, unknown>> {
  const ranges = resolveAnalyticsRanges(query, actor.timeZone, now);
  if (query.categoryId) {
    const category = await findCategoryRef(db, query.categoryId);
    if (!category) {
      throw invalidField('categoryId', 'NOT_FOUND_OR_INACTIVE', 'Category not found.');
    }
    const expected = query.type === 'expense' ? 'expense' : 'income';
    if (category.kind !== expected) {
      throw invalidField(
        'categoryId',
        'MISMATCH',
        `A ${expected} category is required for type=${query.type}.`,
      );
    }
  }
  return cachedAnalytics(
    'breakdown',
    [actor.timeZone, rangeKey(ranges), query.type, query.dimension, query.categoryId, query.limit],
    ANALYTICS_CACHE_TTL_MS,
    async () => {
      const result = await computeBreakdown(ranges, actor.timeZone, query);
      return {
        type: query.type,
        dimension: query.dimension,
        total: formatMoney(result.total),
        rows: result.rows.map(row => ({
          key: row.key,
          label: row.label,
          value: formatMoney(row.value),
          count: row.count,
          sharePct: row.sharePct,
          previous: row.previous ? formatMoney(row.previous) : null,
          changePct: row.changePct,
        })),
        otherValue: formatMoney(result.otherValue),
      };
    },
  );
}

// ---- ANL-04 ---------------------------------------------------------------------------------

const rankValue = (metrics: IItemMetrics, rankBy: string): TDecimal | null => {
  switch (rankBy) {
    case ItemRankBy.Quantity:
      return metrics.quantity;
    case ItemRankBy.Profit:
      return metrics.profit;
    case ItemRankBy.Margin:
      return metrics.marginPct === null ? null : toDecimal(String(metrics.marginPct));
    case ItemRankBy.Growth:
      return metrics.growthPct === null ? null : toDecimal(String(metrics.growthPct));
    default:
      return metrics.netRevenue;
  }
};

/** Ranked order: missing values last in both directions, then name, then id (deterministic). */
export function sortItemMetrics(
  rows: readonly IItemMetrics[],
  rankBy: string,
  sortOrder: 'asc' | 'desc',
): IItemMetrics[] {
  const direction = sortOrder === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const left = rankValue(a, rankBy);
    const right = rankValue(b, rankBy);
    if (left === null && right !== null) return 1;
    if (left !== null && right === null) return -1;
    const primary = left && right ? left.comparedTo(right) * direction : 0;
    return (
      primary || a.name.localeCompare(b.name) || String(a.itemId).localeCompare(String(b.itemId))
    );
  });
}

/** Shared by ANL-04 and ANL-06. */
async function computeItemMetrics(
  ranges: IResolvedAnalyticsRanges,
  filter: { itemId?: string; itemType?: string; categoryId?: string },
): Promise<{ rows: IItemMetrics[]; costAvailable: boolean; figures: IFigures }> {
  const costAvailable = readAnalyticsConfig().costEnabled;
  const [rows, totals] = await Promise.all([
    aggregateItems(db, windowsOf(ranges), {
      itemId: filter.itemId ?? '',
      itemType: filter.itemType ?? '',
      categoryId: filter.categoryId ?? '',
    }),
    aggregateTotals(db, ranges.range),
  ]);
  const figures = computeFigures(totals);
  return {
    rows: rows.map(row =>
      buildItemMetrics(row, {
        costEnabled: costAvailable,
        hasComparison: ranges.compareRange !== null,
        totalNetRevenue: figures.netRevenue,
      }),
    ),
    costAvailable,
    figures,
  };
}

export async function getItemRankings(
  actor: IAnalyticsActor,
  query: TItemsQuery,
  now: Date = new Date(),
): Promise<{ items: Record<string, unknown>[]; meta: IPageMeta }> {
  const costEnabled = readAnalyticsConfig().costEnabled;
  if (!costEnabled && (query.rankBy === ItemRankBy.Profit || query.rankBy === ItemRankBy.Margin)) {
    throw costDataUnavailable();
  }
  const ranges = resolveAnalyticsRanges(query, actor.timeZone, now);
  if (query.rankBy === ItemRankBy.Growth && ranges.compareRange === null) {
    throw invalidField(
      'compare',
      'NOT_ALLOWED',
      'rankBy=growth needs a comparison (compare is none).',
    );
  }
  const cached = await cachedAnalytics(
    'items',
    [
      actor.timeZone,
      rangeKey(ranges),
      query.rankBy,
      query.sortOrder,
      query.itemType,
      query.categoryId,
      costEnabled ? 'cost' : 'nocost',
    ],
    ANALYTICS_CACHE_TTL_MS,
    async () => {
      const { rows } = await computeItemMetrics(ranges, query);
      return sortItemMetrics(rows, query.rankBy, query.sortOrder).map(toItemRowJson);
    },
  );
  const { items, meta } = await paginate(
    { page: query.page, limit: query.limit },
    async window => ({
      items: cached.slice(window.offset, window.offset + window.limit),
      total: cached.length,
    }),
  );
  return { items, meta: { ...meta, costAvailable: costEnabled } };
}

// ---- ANL-05 ---------------------------------------------------------------------------------

const UNKNOWN_DAY_VALUE = '0';

export async function getItemDetail(
  actor: IAnalyticsActor,
  itemId: string,
  query: TItemDetailQuery,
  now: Date = new Date(),
): Promise<Record<string, unknown>> {
  const item = await findItemRef(db, itemId);
  if (!item) {
    throw itemNotFound();
  }
  const ranges = resolveAnalyticsRanges(query, actor.timeZone, now);
  assertBucketLimit(ranges.range, query.granularity);
  return cachedAnalytics(
    'item-detail',
    [
      actor.timeZone,
      itemId,
      rangeKey(ranges),
      query.granularity,
      readAnalyticsConfig().costEnabled ? 'cost' : 'nocost',
    ],
    ANALYTICS_CACHE_TTL_MS,
    async () => {
      const today = todayInZone(now, actor.timeZone);
      const monthKeys = lastMonthKeys(today, ITEM_MONTHLY_WINDOW);
      const [firstKey] = monthKeys as [string];
      const monthsWindow = {
        fromInstant: startOfZonedDay(
          { year: Number(firstKey.slice(0, 4)), month: Number(firstKey.slice(5)), day: 1 },
          actor.timeZone,
        ),
        toInstant: startOfZonedDay(addDays(today, 1), actor.timeZone),
      };
      const [{ rows, costAvailable }, trendRows, dayRows, monthRows, customers] = await Promise.all(
        [
          computeItemMetrics(ranges, { itemId }),
          aggregateTrend(db, ranges.range, query.granularity, actor.timeZone, itemId),
          aggregateItemSlices(db, itemId, ranges.range, ItemSlice.DayOfWeek, actor.timeZone),
          aggregateItemSlices(db, itemId, monthsWindow, ItemSlice.Month, actor.timeZone),
          findTopCustomers(db, itemId, ranges.range, TOP_CUSTOMERS_LIMIT),
        ],
      );
      const hasComparison = ranges.compareRange !== null;
      const metrics =
        rows[0] ??
        buildItemMetrics(
          {
            itemId,
            name: item.name,
            itemType: item.itemType,
            categoryName: item.category?.name ?? null,
            gross: '0',
            refund: '0',
            quantity: '0',
            cost: '0',
            uncostedRows: 0,
            grossPrev: '0',
            refundPrev: '0',
            quantityPrev: '0',
            costPrev: '0',
            uncostedRowsPrev: 0,
          },
          { costEnabled: costAvailable, hasComparison, totalNetRevenue: ZERO },
        );
      const previousOrNull = <T>(value: T): T | null => (hasComparison ? value : null);
      const marginPrev =
        metrics.profitPrev === null ? null : marginOf(metrics.profitPrev, metrics.netRevenuePrev);

      const trendByBucket = new Map(trendRows.map(row => [row.bucket, row]));
      const buckets = bucketStarts(ranges.range.from, ranges.range.to, query.granularity).map(
        start => {
          const row = trendByBucket.get(start);
          const net = toDecimal(row?.income ?? '0').minus(toDecimal(row?.refund ?? '0'));
          return {
            start,
            label: bucketLabel(start, query.granularity),
            netRevenue: formatMoney(net),
          };
        },
      );
      const dayByKey = new Map(dayRows.map(row => [row.key, row]));
      const monthByKey = new Map(monthRows.map(row => [row.key, row]));

      return {
        item: {
          id: item.id,
          name: item.name,
          itemType: item.itemType,
          category: item.category?.name ?? null,
          status: item.status,
        },
        range: rangeToJson(ranges.range),
        compareRange: ranges.compareRange ? compareRangeToJson(ranges.compareRange) : null,
        metrics: {
          netRevenue: buildMetric(metrics.netRevenue, previousOrNull(metrics.netRevenuePrev)),
          quantity: buildQuantityMetric(metrics.quantity, previousOrNull(metrics.quantityPrev)),
          profit:
            metrics.profit === null
              ? { value: null, previous: null, changePct: null, direction: null }
              : buildMetric(metrics.profit, previousOrNull(metrics.profitPrev)),
          margin: buildNumberMetric(metrics.marginPct, marginPrev, hasComparison),
        },
        costAvailable,
        trend: { granularity: query.granularity, buckets },
        byDayOfWeek: WEEKDAYS.map((label, index) => {
          const row = dayByKey.get(String(index + 1));
          return {
            dayOfWeek: index + 1,
            label,
            netRevenue: formatMoney(row?.netRevenue ?? UNKNOWN_DAY_VALUE),
            transactionCount: row?.count ?? 0,
          };
        }),
        byMonth: monthKeys.map(key => {
          const row = monthByKey.get(key);
          return {
            month: key,
            label: monthLabel(key),
            netRevenue: formatMoney(row?.netRevenue ?? UNKNOWN_DAY_VALUE),
            transactionCount: row?.count ?? 0,
          };
        }),
        topCustomers: customers.map(customer => ({
          customer: { id: customer.customerId, name: customer.name },
          netRevenue: formatMoney(customer.netRevenue),
          transactionCount: customer.transactionCount,
        })),
        insight: itemInsight(metrics, hasComparison, periodPhrase(ranges.range.label)),
      };
    },
  );
}

// ---- ANL-06 ---------------------------------------------------------------------------------

export async function getInsights(
  actor: IAnalyticsActor,
  query: TInsightsQuery,
  now: Date = new Date(),
): Promise<Record<string, unknown>> {
  const ranges = resolveAnalyticsRanges(query, actor.timeZone, now);
  const costEnabled = readAnalyticsConfig().costEnabled;
  const payload = await cachedAnalytics(
    'insights',
    [actor.timeZone, rangeKey(ranges), costEnabled ? 'cost' : 'nocost'],
    INSIGHTS_CACHE_TTL_MS,
    async () => {
      const generatedAt = toZonedIso(now, actor.timeZone);
      const firstDay = await findFirstActivityDate(db, actor.timeZone);
      const today = formatYmd(todayInZone(now, actor.timeZone));
      if (!hasEnoughHistory(historyDays(firstDay, today))) {
        return { generatedAt, insufficientData: true, insights: [], opportunities: [] };
      }
      const [items, expense, weekdays] = await Promise.all([
        computeItemMetrics(ranges, {}),
        computeBreakdown(ranges, actor.timeZone, {
          type: 'expense',
          dimension: 'category',
          limit: 100,
        }),
        computeBreakdown(ranges, actor.timeZone, {
          type: 'income',
          dimension: 'dayOfWeek',
          limit: 7,
        }),
      ]);
      const previousNet = ranges.compareRange
        ? computeFigures(await aggregateTotals(db, ranges.compareRange)).netRevenue
        : null;
      const context: IInsightContext = {
        period: periodPhrase(ranges.range.label),
        hasComparison: ranges.compareRange !== null,
        revenueChangePct: changePercent(items.figures.netRevenue, previousNet),
        items: items.rows,
        costAvailable: items.costAvailable,
        expenseCategories: expense.rows
          .filter(row => row.key !== null)
          .map((row): IExpenseCategoryChange => ({
            categoryId: row.key as string,
            name: row.label,
            value: row.value.toNumber(),
            previous: (row.previous ?? ZERO).toNumber(),
            changePct: row.changePct,
          })),
        weekdays: weekdays.rows.map(row => ({
          dayOfWeek: Number(row.key),
          value: row.value.toNumber(),
        })),
      };
      return { generatedAt, insufficientData: false, ...runInsightRules(context) };
    },
  );
  const { insights, opportunities } = payload as {
    insights: unknown[];
    opportunities: unknown[];
  };
  return {
    ...payload,
    insights: query.kind === InsightKind.Opportunity ? [] : insights.slice(0, query.limit),
    opportunities: query.kind === InsightKind.Insight ? [] : opportunities.slice(0, query.limit),
  };
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const repo = vi.hoisted(() => ({
  ItemSlice: { DayOfWeek: 'dayOfWeek', Month: 'month' },
  aggregateBreakdown: vi.fn(),
  aggregateItemSlices: vi.fn(),
  aggregateItems: vi.fn(),
  aggregateTotals: vi.fn(),
  aggregateTrend: vi.fn(),
  findCategoryRef: vi.fn(),
  findFirstActivityDate: vi.fn(),
  findItemRef: vi.fn(),
  findLargestExpense: vi.fn(),
  findTopCustomers: vi.fn(),
}));
const cache = vi.hoisted(() => ({
  cachedAnalytics: vi.fn((...args: unknown[]) => (args[3] as () => Promise<unknown>)()),
}));
const dbMock = vi.hoisted(() => ({ db: { marker: 'db' } }));

vi.mock('@/prisma/db', () => dbMock);
vi.mock('./repository', () => repo);
vi.mock('./cache', () => cache);

import { ApiError } from '../common/errors';
import { toDecimal } from '../transactions/money';

import { WEEKDAYS } from './buckets';
import {
  ANALYTICS_CACHE_TTL_MS,
  INSIGHTS_CACHE_TTL_MS,
  ItemRankBy,
  TOP_CUSTOMERS_LIMIT,
  type TCompareBy,
  type TGranularity,
} from './constants';
import {
  getBreakdown,
  getInsights,
  getItemDetail,
  getItemRankings,
  getSummary,
  getTrends,
  sortItemMetrics,
} from './analytics.service';
import type { IItemMetrics } from './item-metrics';
import type { IBreakdownRow, IItemAggregateRow } from './repository';
import type {
  TBreakdownQuery,
  TInsightsQuery,
  TItemDetailQuery,
  TItemsQuery,
  TSummaryQuery,
  TTrendsQuery,
} from './schemas';

const actor = { timeZone: 'UTC' };
const now = new Date('2026-09-23T12:00:00.000Z');
const ITEM_ID = '11111111-1111-4111-8111-111111111111';
const CATEGORY_ID = '22222222-2222-4222-8222-222222222222';

/** Custom 10-day range; previous_period compares with 2026-08-22..2026-08-31. */
const custom = (compare: TCompareBy = 'none') => ({
  dateFrom: '2026-09-01',
  dateTo: '2026-09-10',
  compare,
});

const summaryQuery = (overrides: Partial<TSummaryQuery> = {}): TSummaryQuery => ({
  ...custom(),
  metrics: undefined,
  ...overrides,
});
const trendsQuery = (overrides: Partial<TTrendsQuery> = {}): TTrendsQuery => ({
  ...custom(),
  metrics: undefined,
  granularity: 'day',
  ...overrides,
});
const breakdownQuery = (overrides: Partial<TBreakdownQuery> = {}): TBreakdownQuery => ({
  ...custom(),
  type: 'income',
  dimension: 'category',
  limit: 10,
  ...overrides,
});
const itemsQuery = (overrides: Partial<TItemsQuery> = {}): TItemsQuery => ({
  ...custom(),
  rankBy: 'revenue',
  sortOrder: 'desc',
  limit: 10,
  page: 1,
  ...overrides,
});
const detailQuery = (overrides: Partial<TItemDetailQuery> = {}): TItemDetailQuery => ({
  ...custom(),
  granularity: 'day',
  ...overrides,
});
const insightsQuery = (overrides: Partial<TInsightsQuery> = {}): TInsightsQuery => ({
  dateFrom: '2026-09-01',
  dateTo: '2026-09-20',
  compare: 'previous_period',
  limit: 10,
  ...overrides,
});

const totals = (income: string, refund: string, expense: string, incomeCount: number) => ({
  income,
  refund,
  expense,
  incomeCount,
});

const itemRow = (overrides: Partial<IItemAggregateRow> = {}): IItemAggregateRow => ({
  itemId: ITEM_ID,
  name: 'Tea',
  itemType: 'product',
  categoryName: 'Drinks',
  gross: '500.00',
  refund: '0.00',
  quantity: '10',
  cost: '200.00',
  uncostedRows: 0,
  grossPrev: '250.00',
  refundPrev: '0.00',
  quantityPrev: '5',
  costPrev: '100.00',
  uncostedRowsPrev: 0,
  ...overrides,
});

const breakdownRow = (overrides: Partial<IBreakdownRow> = {}): IBreakdownRow => ({
  key: 'c1',
  label: 'Food',
  value: '100.00',
  count: 1,
  previous: '50.00',
  ...overrides,
});

const metricsOf = (overrides: Partial<IItemMetrics> = {}): IItemMetrics => ({
  itemId: 'a',
  name: 'Alpha',
  itemType: 'product',
  category: null,
  quantity: toDecimal('1'),
  quantityPrev: toDecimal('0'),
  netRevenue: toDecimal('100'),
  netRevenuePrev: toDecimal('0'),
  cost: null,
  costPrev: null,
  profit: null,
  profitPrev: null,
  marginPct: null,
  revenueSharePct: null,
  growthPct: null,
  ...overrides,
});

const rejection = async (work: Promise<unknown>): Promise<ApiError> => {
  try {
    await work;
  } catch (error) {
    return error as ApiError;
  }
  throw new Error('Expected the call to reject.');
};

const cacheCall = (index = 0): unknown[] => cache.cachedAnalytics.mock.calls[index] ?? [];

beforeEach(() => {
  vi.clearAllMocks();
  repo.aggregateTotals.mockResolvedValue(totals('0', '0', '0', 0));
  repo.aggregateTrend.mockResolvedValue([]);
  repo.aggregateBreakdown.mockResolvedValue([]);
  repo.aggregateItems.mockResolvedValue([]);
  repo.aggregateItemSlices.mockResolvedValue([]);
  repo.findTopCustomers.mockResolvedValue([]);
  repo.findLargestExpense.mockResolvedValue(null);
  repo.findFirstActivityDate.mockResolvedValue('2026-01-01');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('getSummary', () => {
  it('returns every metric when none is requested', async () => {
    const data = await getSummary(actor, summaryQuery(), now);
    expect(Object.keys(data['metrics'] as object)).toEqual([
      'grossRevenue',
      'refunds',
      'netRevenue',
      'expenses',
      'profit',
      'margin',
      'incomeCount',
      'averageDailyExpense',
    ]);
  });

  it('computes exact money figures from the totals', async () => {
    repo.aggregateTotals.mockResolvedValue(totals('1000.00', '100.00', '300.00', 4));
    const data = await getSummary(actor, summaryQuery(), now);
    const metrics = data['metrics'] as Record<string, { value: unknown }>;
    expect(metrics['grossRevenue']?.value).toBe('1000.00');
    expect(metrics['netRevenue']?.value).toBe('900.00');
    expect(metrics['profit']?.value).toBe('600.00');
    expect(metrics['margin']?.value).toBe(66.7);
    expect(metrics['incomeCount']?.value).toBe(4);
  });

  it('averages the daily expense over the days of the range', async () => {
    repo.aggregateTotals.mockResolvedValue(totals('0', '0', '300.00', 0));
    const data = await getSummary(actor, summaryQuery(), now);
    const metrics = data['metrics'] as Record<string, { value: unknown }>;
    expect(metrics['averageDailyExpense']?.value).toBe('30.00');
  });

  it('returns null comparison fields and queries once when compare is none', async () => {
    const data = await getSummary(actor, summaryQuery(), now);
    const metrics = data['metrics'] as Record<string, { previous: unknown; direction: unknown }>;
    expect(data['compareRange']).toBeNull();
    expect(repo.aggregateTotals).toHaveBeenCalledTimes(1);
    expect(metrics['netRevenue']?.previous).toBeNull();
    expect(metrics['netRevenue']?.direction).toBeNull();
  });

  it('queries the previous period and reports the change when compare is on', async () => {
    repo.aggregateTotals.mockImplementation(async (_host: unknown, range: { from: string }) =>
      range.from === '2026-09-01' ? totals('200.00', '0', '0', 2) : totals('100.00', '0', '0', 1),
    );
    const data = await getSummary(actor, summaryQuery(custom('previous_period')), now);
    const metrics = data['metrics'] as Record<
      string,
      { previous: unknown; changePct: unknown; direction: unknown }
    >;
    expect(data['compareRange']).toEqual({
      from: '2026-08-22',
      to: '2026-08-31',
      mode: 'previous_period',
    });
    expect(metrics['grossRevenue']).toMatchObject({
      previous: '100.00',
      changePct: 100,
      direction: 'up',
    });
  });

  it('compares with the same dates one year earlier for previous_year', async () => {
    const data = await getSummary(actor, summaryQuery(custom('previous_year')), now);
    expect(data['compareRange']).toEqual({
      from: '2025-09-01',
      to: '2025-09-10',
      mode: 'previous_year',
    });
  });

  it('clamps a range ending in the future to today', async () => {
    const data = await getSummary(
      actor,
      summaryQuery({ dateFrom: '2026-09-20', dateTo: '2026-12-31' }),
      now,
    );
    expect(data['range']).toMatchObject({ from: '2026-09-20', to: '2026-09-23' });
  });

  it('defaults to this month when no range is given', async () => {
    const data = await getSummary(
      actor,
      summaryQuery({ dateFrom: undefined, dateTo: undefined }),
      now,
    );
    expect(data['range']).toEqual({ from: '2026-09-01', to: '2026-09-23', label: 'This month' });
  });

  it('resolves today in the business time zone', async () => {
    const lateEvening = new Date('2026-09-23T20:00:00.000Z');
    const data = await getSummary(
      { timeZone: 'Asia/Kolkata' },
      summaryQuery({ datePreset: 'today', dateFrom: undefined, dateTo: undefined }),
      lateEvening,
    );
    expect(data['range']).toMatchObject({ from: '2026-09-24', to: '2026-09-24' });
  });

  it('adds a waterfall with negated refunds and expenses when all steps are requested', async () => {
    repo.aggregateTotals.mockResolvedValue(totals('1000.00', '100.00', '300.00', 4));
    const data = await getSummary(actor, summaryQuery(), now);
    expect(data['waterfall']).toEqual([
      { step: 'grossRevenue', value: '1000.00' },
      { step: 'refunds', value: '-100.00' },
      { step: 'netRevenue', value: '900.00' },
      { step: 'expenses', value: '-300.00' },
      { step: 'profit', value: '600.00' },
    ]);
  });

  it('omits the waterfall when only some metrics are requested', async () => {
    const data = await getSummary(actor, summaryQuery({ metrics: ['netRevenue'] }), now);
    expect(data['waterfall']).toBeUndefined();
    expect(Object.keys(data['metrics'] as object)).toEqual(['netRevenue']);
  });

  it('skips the largest-expense lookup when expenses are not requested', async () => {
    const data = await getSummary(actor, summaryQuery({ metrics: ['grossRevenue'] }), now);
    expect(repo.findLargestExpense).not.toHaveBeenCalled();
    expect('largestExpense' in data).toBe(false);
  });

  it('reports a null largest expense when expenses are requested but none exist', async () => {
    const data = await getSummary(actor, summaryQuery(), now);
    expect(data['largestExpense']).toBeNull();
  });

  it('shapes the largest expense with its category', async () => {
    repo.findLargestExpense.mockResolvedValue({
      amount: '75',
      categoryId: 'c1',
      categoryName: 'Rent',
      occurredOn: '2026-09-02',
    });
    const data = await getSummary(actor, summaryQuery(), now);
    expect(data['largestExpense']).toEqual({
      amount: '75.00',
      category: { id: 'c1', name: 'Rent' },
      occurredOn: '2026-09-02',
    });
  });

  it('reports a null category for an uncategorised largest expense', async () => {
    repo.findLargestExpense.mockResolvedValue({
      amount: '75',
      categoryId: null,
      categoryName: null,
      occurredOn: '2026-09-02',
    });
    const data = await getSummary(actor, summaryQuery(), now);
    expect(data['largestExpense']).toMatchObject({ category: null });
  });

  it('rejects a range whose start is after its end', async () => {
    const error = await rejection(
      getSummary(actor, summaryQuery({ dateFrom: '2026-09-10', dateTo: '2026-09-01' }), now),
    );
    expect(error.status).toBe(422);
    expect(error.details).toEqual([
      expect.objectContaining({ field: 'dateFrom', code: 'OUT_OF_RANGE' }),
    ]);
  });

  it('rejects a range that starts in the future', async () => {
    const error = await rejection(
      getSummary(actor, summaryQuery({ dateFrom: '2026-10-01', dateTo: '2026-10-05' }), now),
    );
    expect(error.details).toEqual([expect.objectContaining({ code: 'IN_FUTURE' })]);
  });

  it('does not touch the database when validation fails', async () => {
    await rejection(
      getSummary(actor, summaryQuery({ dateFrom: '2026-09-10', dateTo: '2026-09-01' }), now),
    );
    expect(repo.aggregateTotals).not.toHaveBeenCalled();
  });

  it('caches under the summary endpoint with the 60 s TTL', async () => {
    await getSummary(actor, summaryQuery({ metrics: ['netRevenue'] }), now);
    expect(cacheCall()[0]).toBe('summary');
    expect(cacheCall()[2]).toBe(ANALYTICS_CACHE_TTL_MS);
  });

  it('keys the cache on time zone, resolved range, comparison and metrics', async () => {
    await getSummary(actor, summaryQuery(custom('previous_period')), now);
    const keyParts = cacheCall()[1] as string[];
    expect(keyParts[0]).toBe('UTC');
    expect(keyParts[1]).toBe('2026-09-01|2026-09-10|previous_period:2026-08-22:2026-08-31');
  });

  it('keys the cache with "none" when there is no comparison', async () => {
    await getSummary(actor, summaryQuery(), now);
    expect((cacheCall()[1] as string[])[1]).toBe('2026-09-01|2026-09-10|none');
  });

  it('passes the database handle to the repository', async () => {
    await getSummary(actor, summaryQuery(), now);
    expect(repo.aggregateTotals.mock.calls[0]?.[0]).toBe(dbMock.db);
  });
});

describe('getTrends', () => {
  it('zero-fills buckets with no activity', async () => {
    repo.aggregateTrend.mockResolvedValue([
      { bucket: '2026-09-02', income: '100.00', refund: '10.00', expense: '20.00' },
    ]);
    const data = await getTrends(
      actor,
      trendsQuery({ dateFrom: '2026-09-01', dateTo: '2026-09-03' }),
      now,
    );
    const buckets = data['buckets'] as Array<Record<string, string>>;
    expect(buckets.map(bucket => bucket['start'])).toEqual([
      '2026-09-01',
      '2026-09-02',
      '2026-09-03',
    ]);
    expect(buckets[0]?.['netRevenue']).toBe('0.00');
    expect(buckets[1]).toMatchObject({
      label: '2 Sep',
      grossRevenue: '100.00',
      refunds: '10.00',
      netRevenue: '90.00',
      expenses: '20.00',
      profit: '70.00',
    });
  });

  it('exposes only the requested metrics on each bucket', async () => {
    const data = await getTrends(actor, trendsQuery({ metrics: ['profit'] }), now);
    const buckets = data['buckets'] as Array<Record<string, string>>;
    expect(Object.keys(buckets[0] ?? {})).toEqual(['start', 'label', 'profit']);
  });

  it('echoes the granularity and groups by it', async () => {
    const data = await getTrends(actor, trendsQuery({ granularity: 'month' }), now);
    expect(data['granularity']).toBe('month');
    expect(repo.aggregateTrend.mock.calls[0]?.[2]).toBe('month');
  });

  it('queries without an item filter and with the business time zone', async () => {
    await getTrends({ timeZone: 'Asia/Kolkata' }, trendsQuery(), now);
    expect(repo.aggregateTrend.mock.calls[0]?.[3]).toBe('Asia/Kolkata');
    expect(repo.aggregateTrend.mock.calls[0]?.[4]).toBe('');
  });

  it('omits compareBuckets when compare is none', async () => {
    const data = await getTrends(actor, trendsQuery(), now);
    expect('compareBuckets' in data).toBe(false);
    expect(repo.aggregateTrend).toHaveBeenCalledTimes(1);
  });

  it('adds zero-filled compareBuckets for the comparison window', async () => {
    repo.aggregateTrend.mockImplementation(async (_host: unknown, range: { from: string }) =>
      range.from === '2026-08-22'
        ? [{ bucket: '2026-08-22', income: '40.00', refund: '0', expense: '0' }]
        : [],
    );
    const data = await getTrends(actor, trendsQuery(custom('previous_period')), now);
    const compare = data['compareBuckets'] as Array<Record<string, string>>;
    expect(compare).toHaveLength(10);
    expect(compare[0]).toMatchObject({ start: '2026-08-22', grossRevenue: '40.00' });
  });

  it('rejects a range that would produce more than 400 buckets', async () => {
    const error = await rejection(
      getTrends(actor, trendsQuery({ dateFrom: '2025-01-01', dateTo: '2026-09-10' }), now),
    );
    expect(error.status).toBe(422);
    expect(error.code).toBe('TOO_MANY_BUCKETS');
    expect(repo.aggregateTrend).not.toHaveBeenCalled();
  });

  it.each<[TGranularity]>([['week'], ['month'], ['year']])(
    'accepts the same long range at %s granularity',
    async granularity => {
      await getTrends(
        actor,
        trendsQuery({ dateFrom: '2025-01-01', dateTo: '2026-09-10', granularity }),
        now,
      );
      expect(repo.aggregateTrend).toHaveBeenCalledTimes(1);
    },
  );

  it('accepts exactly 400 buckets', async () => {
    const data = await getTrends(
      actor,
      trendsQuery({ dateFrom: '2025-08-20', dateTo: '2026-09-23' }),
      now,
    );
    expect((data['buckets'] as unknown[]).length).toBe(400);
  });

  it('rejects 401 buckets', async () => {
    const error = await rejection(
      getTrends(actor, trendsQuery({ dateFrom: '2025-08-19', dateTo: '2026-09-23' }), now),
    );
    expect(error.code).toBe('TOO_MANY_BUCKETS');
  });

  it('keys the cache on granularity and metrics', async () => {
    await getTrends(actor, trendsQuery({ granularity: 'week', metrics: ['profit'] }), now);
    expect(cacheCall()[0]).toBe('trends');
    expect(cacheCall()[1]).toEqual(['UTC', '2026-09-01|2026-09-10|none', 'week', 'profit']);
  });
});

describe('getBreakdown', () => {
  it('rejects a category that does not exist or is inactive', async () => {
    repo.findCategoryRef.mockResolvedValue(null);
    const error = await rejection(
      getBreakdown(
        actor,
        breakdownQuery({ dimension: 'subcategory', categoryId: CATEGORY_ID }),
        now,
      ),
    );
    expect(error.status).toBe(422);
    expect(error.details).toEqual([
      expect.objectContaining({ field: 'categoryId', code: 'NOT_FOUND_OR_INACTIVE' }),
    ]);
    expect(repo.aggregateBreakdown).not.toHaveBeenCalled();
  });

  it('rejects an income category used with type=expense', async () => {
    repo.findCategoryRef.mockResolvedValue({ id: CATEGORY_ID, kind: 'income' });
    const error = await rejection(
      getBreakdown(
        actor,
        breakdownQuery({ type: 'expense', dimension: 'subcategory', categoryId: CATEGORY_ID }),
        now,
      ),
    );
    expect(error.details).toEqual([expect.objectContaining({ code: 'MISMATCH' })]);
  });

  it('requires an income category for type=refund', async () => {
    repo.findCategoryRef.mockResolvedValue({ id: CATEGORY_ID, kind: 'expense' });
    const error = await rejection(
      getBreakdown(
        actor,
        breakdownQuery({ type: 'refund', dimension: 'subcategory', categoryId: CATEGORY_ID }),
        now,
      ),
    );
    expect(error.details).toEqual([expect.objectContaining({ code: 'MISMATCH' })]);
  });

  it('accepts a matching category and forwards the filter', async () => {
    repo.findCategoryRef.mockResolvedValue({ id: CATEGORY_ID, kind: 'expense' });
    await getBreakdown(
      actor,
      breakdownQuery({ type: 'expense', dimension: 'subcategory', categoryId: CATEGORY_ID }),
      now,
    );
    expect(repo.aggregateBreakdown.mock.calls[0]?.[2]).toMatchObject({
      type: 'expense',
      dimension: 'subcategory',
      categoryId: CATEGORY_ID,
      timeZone: 'UTC',
    });
  });

  it('does not look up a category when none is sent', async () => {
    await getBreakdown(actor, breakdownQuery(), now);
    expect(repo.findCategoryRef).not.toHaveBeenCalled();
    expect(repo.aggregateBreakdown.mock.calls[0]?.[2]).toMatchObject({ categoryId: '' });
  });

  it('ranks by value, shares against the full total and reports the rest as otherValue', async () => {
    repo.aggregateBreakdown.mockResolvedValue([
      breakdownRow({ key: 'a', label: 'A', value: '10.00' }),
      breakdownRow({ key: 'b', label: 'B', value: '60.00' }),
      breakdownRow({ key: 'c', label: 'C', value: '30.00' }),
    ]);
    const data = await getBreakdown(actor, breakdownQuery({ limit: 2 }), now);
    const rows = data['rows'] as Array<Record<string, unknown>>;
    expect(rows.map(row => row['label'])).toEqual(['B', 'C']);
    expect(rows.map(row => row['sharePct'])).toEqual([60, 30]);
    expect(data['total']).toBe('100.00');
    expect(data['otherValue']).toBe('10.00');
  });

  it('breaks value ties by label', async () => {
    repo.aggregateBreakdown.mockResolvedValue([
      breakdownRow({ key: 'z', label: 'Zeta', value: '5.00' }),
      breakdownRow({ key: 'a', label: 'Alpha', value: '5.00' }),
    ]);
    const data = await getBreakdown(actor, breakdownQuery(), now);
    const rows = data['rows'] as Array<Record<string, unknown>>;
    expect(rows.map(row => row['label'])).toEqual(['Alpha', 'Zeta']);
  });

  it('labels a null category key as Uncategorised', async () => {
    repo.aggregateBreakdown.mockResolvedValue([breakdownRow({ key: null, label: null })]);
    const data = await getBreakdown(actor, breakdownQuery(), now);
    expect((data['rows'] as Array<Record<string, unknown>>)[0]?.['label']).toBe('Uncategorised');
  });

  it('labels a null subcategory key as No subcategory', async () => {
    repo.findCategoryRef.mockResolvedValue({ id: CATEGORY_ID, kind: 'income' });
    repo.aggregateBreakdown.mockResolvedValue([breakdownRow({ key: null, label: null })]);
    const data = await getBreakdown(
      actor,
      breakdownQuery({ dimension: 'subcategory', categoryId: CATEGORY_ID }),
      now,
    );
    expect((data['rows'] as Array<Record<string, unknown>>)[0]?.['label']).toBe('No subcategory');
  });

  it('reports a null share when the total is zero', async () => {
    repo.aggregateBreakdown.mockResolvedValue([breakdownRow({ value: '0.00' })]);
    const data = await getBreakdown(actor, breakdownQuery(), now);
    expect((data['rows'] as Array<Record<string, unknown>>)[0]?.['sharePct']).toBeNull();
  });

  it('reports previous values and change when a comparison exists', async () => {
    repo.aggregateBreakdown.mockResolvedValue([
      breakdownRow({ value: '150.00', previous: '100.00' }),
    ]);
    const data = await getBreakdown(actor, breakdownQuery(custom('previous_period')), now);
    expect((data['rows'] as Array<Record<string, unknown>>)[0]).toMatchObject({
      previous: '100.00',
      changePct: 50,
    });
  });

  it('reports null previous and change when compare is none', async () => {
    repo.aggregateBreakdown.mockResolvedValue([breakdownRow()]);
    const data = await getBreakdown(actor, breakdownQuery(), now);
    expect((data['rows'] as Array<Record<string, unknown>>)[0]).toMatchObject({
      previous: null,
      changePct: null,
    });
  });

  it('passes a null previous window to the repository when compare is none', async () => {
    await getBreakdown(actor, breakdownQuery(), now);
    expect(repo.aggregateBreakdown.mock.calls[0]?.[1]).toMatchObject({ previous: null });
  });

  it('fills all seven weekdays in order with zeros for missing days', async () => {
    repo.aggregateBreakdown.mockResolvedValue([breakdownRow({ key: '3', value: '40.00' })]);
    const data = await getBreakdown(actor, breakdownQuery({ dimension: 'dayOfWeek' }), now);
    const rows = data['rows'] as Array<Record<string, unknown>>;
    expect(rows.map(row => row['key'])).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(rows[0]?.['label']).toBe(WEEKDAYS[0]);
    expect(rows[2]).toMatchObject({ label: WEEKDAYS[2], value: '40.00', count: 1 });
    expect(rows[1]).toMatchObject({ value: '0.00', count: 0 });
  });

  it('fills 24 hours labelled HH:00', async () => {
    repo.aggregateBreakdown.mockResolvedValue([breakdownRow({ key: '9', value: '5.00' })]);
    const data = await getBreakdown(actor, breakdownQuery({ dimension: 'hourOfDay' }), now);
    const rows = data['rows'] as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(24);
    expect(rows[0]?.['label']).toBe('00:00');
    expect(rows[9]?.['label']).toBe('09:00');
    expect(rows[23]?.['label']).toBe('23:00');
  });

  it('ignores the limit on time dimensions', async () => {
    const data = await getBreakdown(
      actor,
      breakdownQuery({ dimension: 'hourOfDay', limit: 1 }),
      now,
    );
    expect((data['rows'] as unknown[]).length).toBe(24);
    expect(data['otherValue']).toBe('0.00');
  });

  it('orders months chronologically and labels them', async () => {
    repo.aggregateBreakdown.mockResolvedValue([
      breakdownRow({ key: '2026-09', label: null, value: '5.00' }),
      breakdownRow({ key: '2026-08', label: null, value: '9.00' }),
    ]);
    const data = await getBreakdown(actor, breakdownQuery({ dimension: 'month' }), now);
    const rows = data['rows'] as Array<Record<string, unknown>>;
    expect(rows.map(row => row['label'])).toEqual(['Aug 2026', 'Sep 2026']);
  });

  it('does not compare month rows even when a comparison exists', async () => {
    repo.aggregateBreakdown.mockResolvedValue([
      breakdownRow({ key: '2026-09', label: null, previous: '10.00' }),
    ]);
    const data = await getBreakdown(
      actor,
      breakdownQuery({ ...custom('previous_period'), dimension: 'month' }),
      now,
    );
    expect((data['rows'] as Array<Record<string, unknown>>)[0]).toMatchObject({
      previous: null,
      changePct: null,
    });
  });

  it('keys the cache on type, dimension, category and limit', async () => {
    await getBreakdown(actor, breakdownQuery({ limit: 5 }), now);
    expect(cacheCall()[0]).toBe('breakdown');
    expect((cacheCall()[1] as unknown[]).slice(2)).toEqual(['income', 'category', undefined, 5]);
  });
});

describe('sortItemMetrics', () => {
  const alpha = metricsOf({ itemId: 'a', name: 'Alpha', netRevenue: toDecimal('100') });
  const beta = metricsOf({ itemId: 'b', name: 'Beta', netRevenue: toDecimal('300') });
  const gamma = metricsOf({ itemId: 'c', name: 'Gamma', netRevenue: toDecimal('200') });

  it('sorts by revenue descending', () => {
    const sorted = sortItemMetrics([alpha, beta, gamma], ItemRankBy.Revenue, 'desc');
    expect(sorted.map(row => row.name)).toEqual(['Beta', 'Gamma', 'Alpha']);
  });

  it('sorts by revenue ascending', () => {
    const sorted = sortItemMetrics([alpha, beta, gamma], ItemRankBy.Revenue, 'asc');
    expect(sorted.map(row => row.name)).toEqual(['Alpha', 'Gamma', 'Beta']);
  });

  it('does not mutate its input', () => {
    const input = [alpha, beta];
    sortItemMetrics(input, ItemRankBy.Revenue, 'desc');
    expect(input.map(row => row.name)).toEqual(['Alpha', 'Beta']);
  });

  it('sorts by quantity', () => {
    const many = metricsOf({ name: 'Many', quantity: toDecimal('9') });
    const few = metricsOf({ itemId: 'f', name: 'Few', quantity: toDecimal('2') });
    expect(sortItemMetrics([few, many], ItemRankBy.Quantity, 'desc')[0]?.name).toBe('Many');
  });

  it('sorts by margin', () => {
    const high = metricsOf({ name: 'High', marginPct: 60 });
    const low = metricsOf({ itemId: 'l', name: 'Low', marginPct: 10 });
    expect(sortItemMetrics([low, high], ItemRankBy.Margin, 'desc')[0]?.name).toBe('High');
  });

  it('sorts by growth', () => {
    const up = metricsOf({ name: 'Up', growthPct: 40 });
    const down = metricsOf({ itemId: 'd', name: 'Down', growthPct: -10 });
    expect(sortItemMetrics([down, up], ItemRankBy.Growth, 'desc')[0]?.name).toBe('Up');
  });

  it('sorts by profit', () => {
    const big = metricsOf({ name: 'Big', profit: toDecimal('90') });
    const small = metricsOf({ itemId: 's', name: 'Small', profit: toDecimal('5') });
    expect(sortItemMetrics([small, big], ItemRankBy.Profit, 'desc')[0]?.name).toBe('Big');
  });

  it.each<['asc' | 'desc']>([['asc'], ['desc']])(
    'puts rows without the ranking value last when sorting %s',
    sortOrder => {
      const costed = metricsOf({ name: 'Costed', profit: toDecimal('5') });
      const missing = metricsOf({ itemId: 'm', name: 'Aardvark', profit: null });
      const sorted = sortItemMetrics([missing, costed], ItemRankBy.Profit, sortOrder);
      expect(sorted.map(row => row.name)).toEqual(['Costed', 'Aardvark']);
    },
  );

  it('breaks ties by name then by id', () => {
    const first = metricsOf({ itemId: '1', name: 'Same' });
    const second = metricsOf({ itemId: '2', name: 'Same' });
    const other = metricsOf({ itemId: '0', name: 'Other' });
    const sorted = sortItemMetrics([second, first, other], ItemRankBy.Revenue, 'desc');
    expect(sorted.map(row => row.itemId)).toEqual(['0', '1', '2']);
  });
});

describe('getItemRankings', () => {
  it.each<['profit' | 'margin']>([['profit'], ['margin']])(
    'rejects rankBy=%s when cost data is disabled',
    async rankBy => {
      const error = await rejection(getItemRankings(actor, itemsQuery({ rankBy }), now));
      expect(error.status).toBe(422);
      expect(error.code).toBe('COST_DATA_UNAVAILABLE');
      expect(repo.aggregateItems).not.toHaveBeenCalled();
    },
  );

  it.each<['profit' | 'margin']>([['profit'], ['margin']])(
    'allows rankBy=%s when cost data is enabled',
    async rankBy => {
      vi.stubEnv('ANALYTICS_COST_ENABLED', 'true');
      const result = await getItemRankings(actor, itemsQuery({ rankBy }), now);
      expect(result.meta['costAvailable']).toBe(true);
    },
  );

  it('rejects rankBy=growth without a comparison', async () => {
    const error = await rejection(getItemRankings(actor, itemsQuery({ rankBy: 'growth' }), now));
    expect(error.details).toEqual([
      expect.objectContaining({ field: 'compare', code: 'NOT_ALLOWED' }),
    ]);
  });

  it('allows rankBy=growth with a comparison', async () => {
    repo.aggregateItems.mockResolvedValue([itemRow()]);
    const result = await getItemRankings(
      actor,
      itemsQuery({ ...custom('previous_period'), rankBy: 'growth' }),
      now,
    );
    expect(result.items).toHaveLength(1);
  });

  it('hides cost, profit and margin when cost is disabled', async () => {
    repo.aggregateItems.mockResolvedValue([itemRow()]);
    const result = await getItemRankings(actor, itemsQuery(), now);
    expect(result.items[0]).toMatchObject({ cost: null, profit: null, marginPct: null });
    expect(result.meta['costAvailable']).toBe(false);
  });

  it('exposes cost, profit and margin when cost is enabled', async () => {
    vi.stubEnv('ANALYTICS_COST_ENABLED', 'true');
    repo.aggregateItems.mockResolvedValue([itemRow()]);
    const result = await getItemRankings(actor, itemsQuery(), now);
    expect(result.items[0]).toMatchObject({ cost: '200.00', profit: '300.00', marginPct: 60 });
  });

  it('shares revenue against the total net revenue of the range', async () => {
    repo.aggregateTotals.mockResolvedValue(totals('1000.00', '0', '0', 1));
    repo.aggregateItems.mockResolvedValue([itemRow()]);
    const result = await getItemRankings(actor, itemsQuery(), now);
    expect(result.items[0]).toMatchObject({ revenueSharePct: 50 });
  });

  it('forwards empty strings for absent filters', async () => {
    await getItemRankings(actor, itemsQuery(), now);
    expect(repo.aggregateItems.mock.calls[0]?.[2]).toEqual({
      itemId: '',
      itemType: '',
      categoryId: '',
    });
  });

  it('forwards the item type and category filters', async () => {
    await getItemRankings(actor, itemsQuery({ itemType: 'service', categoryId: CATEGORY_ID }), now);
    expect(repo.aggregateItems.mock.calls[0]?.[2]).toEqual({
      itemId: '',
      itemType: 'service',
      categoryId: CATEGORY_ID,
    });
  });

  it('orders by revenue descending by default', async () => {
    repo.aggregateItems.mockResolvedValue([
      itemRow({ itemId: 'a', name: 'Small', gross: '10.00' }),
      itemRow({ itemId: 'b', name: 'Big', gross: '90.00' }),
    ]);
    const result = await getItemRankings(actor, itemsQuery(), now);
    expect(result.items.map(row => (row['item'] as { name: string }).name)).toEqual([
      'Big',
      'Small',
    ]);
  });

  it('paginates the ranked list', async () => {
    repo.aggregateItems.mockResolvedValue([
      itemRow({ itemId: 'a', name: 'A', gross: '30.00' }),
      itemRow({ itemId: 'b', name: 'B', gross: '20.00' }),
      itemRow({ itemId: 'c', name: 'C', gross: '10.00' }),
    ]);
    const result = await getItemRankings(actor, itemsQuery({ page: 2, limit: 2 }), now);
    expect(result.items).toHaveLength(1);
    expect(result.meta).toMatchObject({ page: 2, limit: 2, total: 3, totalPages: 2 });
    expect(result.meta.hasNextPage).toBe(false);
  });

  it('returns an empty page for no items', async () => {
    const result = await getItemRankings(actor, itemsQuery(), now);
    expect(result.items).toEqual([]);
    expect(result.meta.total).toBe(0);
    expect(result.meta.totalPages).toBe(1);
  });

  it('keeps pagination out of the cache key so pages share one computation', async () => {
    await getItemRankings(actor, itemsQuery({ page: 3, limit: 5 }), now);
    const keyParts = cacheCall()[1] as unknown[];
    expect(keyParts).not.toContain(3);
    expect(keyParts).not.toContain(5);
  });

  it('keys the cache on the cost flag', async () => {
    await getItemRankings(actor, itemsQuery(), now);
    vi.stubEnv('ANALYTICS_COST_ENABLED', 'true');
    await getItemRankings(actor, itemsQuery(), now);
    expect((cacheCall(0)[1] as unknown[]).at(-1)).toBe('nocost');
    expect((cacheCall(1)[1] as unknown[]).at(-1)).toBe('cost');
  });

  it('caches under the items endpoint with the 60 s TTL', async () => {
    await getItemRankings(actor, itemsQuery(), now);
    expect(cacheCall()[0]).toBe('items');
    expect(cacheCall()[2]).toBe(ANALYTICS_CACHE_TTL_MS);
  });

  it('treats any value other than "true" as cost disabled', async () => {
    vi.stubEnv('ANALYTICS_COST_ENABLED', 'yes');
    const result = await getItemRankings(actor, itemsQuery(), now);
    expect(result.meta['costAvailable']).toBe(false);
  });
});

describe('getItemDetail', () => {
  const itemRef = {
    id: ITEM_ID,
    name: 'Tea',
    itemType: 'product',
    status: 'active',
    category: { name: 'Drinks' },
  };

  beforeEach(() => {
    repo.findItemRef.mockResolvedValue(itemRef);
  });

  it('throws 404 when the item does not exist', async () => {
    repo.findItemRef.mockResolvedValue(null);
    const error = await rejection(getItemDetail(actor, ITEM_ID, detailQuery(), now));
    expect(error.status).toBe(404);
    expect(error.code).toBe('RESOURCE_NOT_FOUND');
    expect(repo.aggregateItems).not.toHaveBeenCalled();
  });

  it('rejects a range with too many buckets', async () => {
    const error = await rejection(
      getItemDetail(
        actor,
        ITEM_ID,
        detailQuery({ dateFrom: '2025-01-01', dateTo: '2026-09-10' }),
        now,
      ),
    );
    expect(error.code).toBe('TOO_MANY_BUCKETS');
  });

  it('returns the item identity', async () => {
    const data = await getItemDetail(actor, ITEM_ID, detailQuery(), now);
    expect(data['item']).toEqual({
      id: ITEM_ID,
      name: 'Tea',
      itemType: 'product',
      category: 'Drinks',
      status: 'active',
    });
  });

  it('returns a null category for an uncategorised item', async () => {
    repo.findItemRef.mockResolvedValue({ ...itemRef, category: null });
    const data = await getItemDetail(actor, ITEM_ID, detailQuery(), now);
    expect(data['item']).toMatchObject({ category: null });
  });

  it('hides profit and reports costAvailable=false when cost is disabled', async () => {
    repo.aggregateItems.mockResolvedValue([itemRow()]);
    const data = await getItemDetail(actor, ITEM_ID, detailQuery(), now);
    const metrics = data['metrics'] as Record<string, unknown>;
    expect(data['costAvailable']).toBe(false);
    expect(metrics['profit']).toEqual({
      value: null,
      previous: null,
      changePct: null,
      direction: null,
    });
    expect(metrics['margin']).toMatchObject({ value: null });
  });

  it('reports profit and margin when cost is enabled', async () => {
    vi.stubEnv('ANALYTICS_COST_ENABLED', 'true');
    repo.aggregateItems.mockResolvedValue([itemRow()]);
    const data = await getItemDetail(actor, ITEM_ID, detailQuery(), now);
    const metrics = data['metrics'] as Record<string, Record<string, unknown>>;
    expect(data['costAvailable']).toBe(true);
    expect(metrics['profit']).toMatchObject({ value: '300.00', previous: null });
    expect(metrics['margin']).toMatchObject({ value: 60 });
  });

  it('compares profit and margin with the previous window', async () => {
    vi.stubEnv('ANALYTICS_COST_ENABLED', 'true');
    repo.aggregateItems.mockResolvedValue([itemRow()]);
    const data = await getItemDetail(actor, ITEM_ID, detailQuery(custom('previous_period')), now);
    const metrics = data['metrics'] as Record<string, Record<string, unknown>>;
    expect(metrics['profit']).toMatchObject({
      value: '300.00',
      previous: '150.00',
      changePct: 100,
    });
    expect(metrics['margin']).toMatchObject({ value: 60, previous: 60, changePct: 0 });
  });

  it('returns null previous values when compare is none', async () => {
    repo.aggregateItems.mockResolvedValue([itemRow()]);
    const data = await getItemDetail(actor, ITEM_ID, detailQuery(), now);
    const metrics = data['metrics'] as Record<string, Record<string, unknown>>;
    expect(metrics['netRevenue']).toMatchObject({ value: '500.00', previous: null });
    expect(metrics['quantity']).toMatchObject({ value: '10', previous: null });
  });

  it('falls back to zero metrics from the item ref when the item has no sales', async () => {
    const data = await getItemDetail(actor, ITEM_ID, detailQuery(), now);
    const metrics = data['metrics'] as Record<string, Record<string, unknown>>;
    expect(metrics['netRevenue']?.['value']).toBe('0.00');
    expect(metrics['quantity']?.['value']).toBe('0');
    expect(data['insight']).toBe('Tea had no sales in this period.');
  });

  it('restricts every query to the item', async () => {
    await getItemDetail(actor, ITEM_ID, detailQuery(), now);
    expect(repo.aggregateItems.mock.calls[0]?.[2]).toMatchObject({ itemId: ITEM_ID });
    expect(repo.aggregateTrend.mock.calls[0]?.[4]).toBe(ITEM_ID);
    expect(repo.findTopCustomers.mock.calls[0]?.[1]).toBe(ITEM_ID);
    expect(repo.findTopCustomers.mock.calls[0]?.[3]).toBe(TOP_CUSTOMERS_LIMIT);
  });

  it('returns zero-filled trend buckets of net revenue', async () => {
    repo.aggregateTrend.mockResolvedValue([
      { bucket: '2026-09-02', income: '100.00', refund: '30.00', expense: '0' },
    ]);
    const data = await getItemDetail(
      actor,
      ITEM_ID,
      detailQuery({ dateFrom: '2026-09-01', dateTo: '2026-09-03' }),
      now,
    );
    const trend = data['trend'] as { granularity: string; buckets: Array<Record<string, string>> };
    expect(trend.granularity).toBe('day');
    expect(trend.buckets.map(bucket => bucket['netRevenue'])).toEqual(['0.00', '70.00', '0.00']);
  });

  it('returns all seven weekdays with zeros where there is no data', async () => {
    repo.aggregateItemSlices.mockImplementation(
      async (_host: unknown, _id: string, _range: unknown, slice: string) =>
        slice === 'dayOfWeek' ? [{ key: '2', netRevenue: '12.5', count: 3 }] : [],
    );
    const data = await getItemDetail(actor, ITEM_ID, detailQuery(), now);
    const days = data['byDayOfWeek'] as Array<Record<string, unknown>>;
    expect(days).toHaveLength(7);
    expect(days[1]).toEqual({
      dayOfWeek: 2,
      label: WEEKDAYS[1],
      netRevenue: '12.50',
      transactionCount: 3,
    });
    expect(days[0]).toMatchObject({ netRevenue: '0.00', transactionCount: 0 });
  });

  it('returns the last 12 months ending in the current month', async () => {
    repo.aggregateItemSlices.mockImplementation(
      async (_host: unknown, _id: string, _range: unknown, slice: string) =>
        slice === 'month' ? [{ key: '2026-09', netRevenue: '80', count: 2 }] : [],
    );
    const data = await getItemDetail(actor, ITEM_ID, detailQuery(), now);
    const months = data['byMonth'] as Array<Record<string, unknown>>;
    expect(months).toHaveLength(12);
    expect(months[0]).toMatchObject({ month: '2025-10', label: 'Oct 2025', netRevenue: '0.00' });
    expect(months[11]).toEqual({
      month: '2026-09',
      label: 'Sep 2026',
      netRevenue: '80.00',
      transactionCount: 2,
    });
  });

  it('queries the monthly slice from the first of the oldest month to the end of today', async () => {
    await getItemDetail(actor, ITEM_ID, detailQuery(), now);
    const monthCall = repo.aggregateItemSlices.mock.calls.find(call => call[3] === 'month');
    expect(monthCall?.[2]).toEqual({
      fromInstant: new Date('2025-10-01T00:00:00.000Z'),
      toInstant: new Date('2026-09-24T00:00:00.000Z'),
    });
  });

  it('shapes the top customers', async () => {
    repo.findTopCustomers.mockResolvedValue([
      { customerId: 'cu1', name: 'Asha', netRevenue: '45', transactionCount: 2 },
    ]);
    const data = await getItemDetail(actor, ITEM_ID, detailQuery(), now);
    expect(data['topCustomers']).toEqual([
      { customer: { id: 'cu1', name: 'Asha' }, netRevenue: '45.00', transactionCount: 2 },
    ]);
  });

  it('keys the cache on the item and the cost flag', async () => {
    await getItemDetail(actor, ITEM_ID, detailQuery(), now);
    expect(cacheCall()[0]).toBe('item-detail');
    expect(cacheCall()[1]).toEqual(['UTC', ITEM_ID, '2026-09-01|2026-09-10|none', 'day', 'nocost']);
  });
});

describe('getInsights', () => {
  const insightsRepo = (): void => {
    repo.aggregateTotals.mockImplementation(async (_host: unknown, range: { from: string }) =>
      range.from === '2026-09-01' ? totals('1000.00', '0', '0', 5) : totals('500.00', '0', '0', 3),
    );
    repo.aggregateBreakdown.mockImplementation(
      async (_host: unknown, _windows: unknown, params: { dimension: string }) =>
        params.dimension === 'dayOfWeek' ? [breakdownRow({ key: '1', value: '100.00' })] : [],
    );
  };

  it('reports insufficient data on an empty ledger without running aggregates', async () => {
    repo.findFirstActivityDate.mockResolvedValue(null);
    const data = await getInsights(actor, insightsQuery(), now);
    expect(data).toMatchObject({ insufficientData: true, insights: [], opportunities: [] });
    expect(repo.aggregateItems).not.toHaveBeenCalled();
    expect(repo.aggregateBreakdown).not.toHaveBeenCalled();
  });

  it('reports insufficient data with 13 days of history', async () => {
    repo.findFirstActivityDate.mockResolvedValue('2026-09-11');
    const data = await getInsights(actor, insightsQuery(), now);
    expect(data['insufficientData']).toBe(true);
  });

  it('produces insights with exactly 14 days of history', async () => {
    insightsRepo();
    repo.findFirstActivityDate.mockResolvedValue('2026-09-10');
    const data = await getInsights(actor, insightsQuery(), now);
    expect(data['insufficientData']).toBe(false);
  });

  it('stamps generatedAt in the business time zone', async () => {
    repo.findFirstActivityDate.mockResolvedValue(null);
    const data = await getInsights({ timeZone: 'Asia/Kolkata' }, insightsQuery(), now);
    expect(data['generatedAt']).toBe('2026-09-23T17:30:00+05:30');
  });

  it('builds the revenue and weekday insights from the shared calculations', async () => {
    insightsRepo();
    const data = await getInsights(actor, insightsQuery(), now);
    const ids = (data['insights'] as Array<{ id: string }>).map(entry => entry.id);
    expect(ids).toEqual(['best_worst_weekday', 'revenue_vs_previous']);
  });

  it('limits the number of insights returned', async () => {
    insightsRepo();
    const data = await getInsights(actor, insightsQuery({ limit: 1 }), now);
    expect(data['insights']).toHaveLength(1);
  });

  it('returns only opportunities for kind=opportunity', async () => {
    insightsRepo();
    const data = await getInsights(actor, insightsQuery({ kind: 'opportunity' }), now);
    expect(data['insights']).toEqual([]);
  });

  it('returns no opportunities for kind=insight', async () => {
    insightsRepo();
    const data = await getInsights(actor, insightsQuery({ kind: 'insight' }), now);
    expect(data['opportunities']).toEqual([]);
    expect((data['insights'] as unknown[]).length).toBeGreaterThan(0);
  });

  it('skips the previous-period totals query when compare is none', async () => {
    insightsRepo();
    await getInsights(actor, insightsQuery({ compare: 'none' }), now);
    expect(repo.aggregateTotals).toHaveBeenCalledTimes(1);
  });

  it('emits no revenue-change insight when compare is none', async () => {
    insightsRepo();
    const data = await getInsights(actor, insightsQuery({ compare: 'none' }), now);
    const ids = (data['insights'] as Array<{ id: string }>).map(entry => entry.id);
    expect(ids).not.toContain('revenue_vs_previous');
  });

  it('caches for 10 minutes keyed on time zone, range and cost flag', async () => {
    repo.findFirstActivityDate.mockResolvedValue(null);
    await getInsights(actor, insightsQuery(), now);
    expect(cacheCall()[0]).toBe('insights');
    expect(cacheCall()[2]).toBe(INSIGHTS_CACHE_TTL_MS);
    expect(cacheCall()[1]).toEqual([
      'UTC',
      '2026-09-01|2026-09-20|previous_period:2026-08-12:2026-08-31',
      'nocost',
    ]);
  });

  it('applies kind and limit after the cached payload is read', async () => {
    insightsRepo();
    cache.cachedAnalytics.mockResolvedValueOnce({
      generatedAt: 'x',
      insufficientData: false,
      insights: [{ id: 'a' }, { id: 'b' }],
      opportunities: [{ id: 'o' }],
    });
    const data = await getInsights(actor, insightsQuery({ limit: 1, kind: 'insight' }), now);
    expect(data['insights']).toEqual([{ id: 'a' }]);
    expect(data['opportunities']).toEqual([]);
    expect(repo.findFirstActivityDate).not.toHaveBeenCalled();
  });

  it('rejects an invalid range before computing', async () => {
    const error = await rejection(
      getInsights(actor, insightsQuery({ dateFrom: '2026-09-20', dateTo: '2026-09-01' }), now),
    );
    expect(error.status).toBe(422);
    expect(repo.findFirstActivityDate).not.toHaveBeenCalled();
  });
});

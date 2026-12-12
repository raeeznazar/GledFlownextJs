import { beforeEach, describe, expect, it, vi } from 'vitest';

const analytics = vi.hoisted(() => ({
  getSummary: vi.fn(),
  getTrends: vi.fn(),
  getBreakdown: vi.fn(),
  getItemRankings: vi.fn(),
}));
const repo = vi.hoisted(() => ({ aggregateExpenseSubcategories: vi.fn() }));
const config = vi.hoisted(() => ({ costEnabled: false }));

vi.mock('@/prisma/db', () => ({
  db: {
    orm: { public: {
      BusinessSettings: { first: async () => ({ name: 'Gled Prints', currency: 'INR' }) },
      User: { where: () => ({ first: async () => ({ name: 'Owner' }) }) },
    } },
  },
}));
vi.mock('../analytics/analytics.service', () => analytics);
vi.mock('../analytics/repository', () => ({
  aggregateExpenseSubcategories: repo.aggregateExpenseSubcategories,
  findLargestExpenses: vi.fn(async () => [
    { amount: '42000', categoryId: 'c', categoryName: 'Rent', subcategoryName: null, payeeName: 'Landlord', occurredOn: '2026-09-05' },
  ]),
}));
vi.mock('../common/config', () => ({ readAnalyticsConfig: () => ({ costEnabled: config.costEnabled }) }));

import { generateReport } from './report.service';

const FULL = ['analytics:view', 'transaction:view_all', 'expense:view_all'];
const actor = { userId: 'u1', timeZone: 'Asia/Kolkata', permissions: FULL };
const NOW = new Date('2026-09-23T05:30:00Z');
const base = { compare: 'previous_period' as const, dateFrom: '2026-09-01', dateTo: '2026-09-23' };
const metric = (value: string) => ({ value, previous: '0.00', changePct: null, direction: 'up' });

beforeEach(() => {
  vi.clearAllMocks();
  config.costEnabled = false;
  repo.aggregateExpenseSubcategories.mockResolvedValue([
    { categoryName: 'Paper', subcategoryName: 'A4', value: '45.00', previous: '30.00', categoryValue: '60.00' },
    { categoryName: 'Paper', subcategoryName: null, value: '15.00', previous: '0.00', categoryValue: '60.00' },
  ]);
  analytics.getSummary.mockImplementation(async (_a, query) => ({
    metrics: Object.fromEntries(query.metrics.map((m: string) => [m, metric('100.00')])),
    largestExpense: { amount: '42000.00', category: { id: 'c', name: 'Rent' }, occurredOn: '2026-09-05' },
    waterfall: [{ step: 'grossRevenue', value: '100.00' }, { step: 'profit', value: '40.00' }],
  }));
  analytics.getTrends.mockResolvedValue({
    buckets: [{ start: '2026-09-01', label: '1 Sep', grossRevenue: '10.00', refunds: '0.00', netRevenue: '10.00', expenses: '4.00', profit: '0.00' }],
  });
  analytics.getBreakdown.mockResolvedValue({
    rows: [{ key: 'c1', label: 'Paper', value: '60.00', count: 2, sharePct: 60, changePct: 5 }],
    otherValue: '0.00',
  });
  analytics.getItemRankings.mockResolvedValue({
    items: [{ item: { id: 'i', name: 'Print', itemType: 'service' }, quantity: '3', netRevenue: '9.00', cost: null, profit: null, marginPct: null, revenueSharePct: 50, growthPct: null }],
    meta: { totalPages: 1 },
  });
});

describe('generateReport', () => {
  it('builds the common envelope with the resolved ranges and the business context', async () => {
    const report = await generateReport(actor, 'revenue', base, NOW);
    expect(report).toMatchObject({
      reportType: 'revenue',
      title: 'Revenue Report',
      business: { name: 'Gled Prints', currency: 'INR' },
      range: { from: '2026-09-01', to: '2026-09-23' },
      generatedBy: { id: 'u1', name: 'Owner' },
      granularity: 'day',
    });
    expect(report.compareRange).toMatchObject({ mode: 'previous_period' });
    expect(report.sections.map(s => s.key)).toEqual(['byCategory', 'topItems', 'series', 'refunds']);
    for (const section of report.sections) {
      expect(Object.keys(section).sort()).toEqual(['columns', 'key', 'rows', 'title']);
    }
  });

  it('delegates every figure to the analytics services with the same range and clock', async () => {
    await generateReport(actor, 'revenue', base, NOW);
    for (const call of [...analytics.getSummary.mock.calls, ...analytics.getTrends.mock.calls, ...analytics.getBreakdown.mock.calls]) {
      expect(call[1]).toMatchObject({ dateFrom: '2026-09-01', dateTo: '2026-09-23', compare: 'previous_period' });
      expect(call[2]).toBe(NOW);
    }
  });

  it('returns a null compareRange when comparison is disabled', async () => {
    const report = await generateReport(actor, 'revenue', { ...base, compare: 'none' }, NOW);
    expect(report.compareRange).toBeNull();
  });

  it('uses automatic granularity unless one is requested', async () => {
    expect((await generateReport(actor, 'revenue', { ...base, dateFrom: '2026-01-01' }, NOW)).granularity).toBe('month');
    expect((await generateReport(actor, 'revenue', { ...base, granularity: 'week' }, NOW)).granularity).toBe('week');
  });

  it('rejects a range longer than three years before touching the database', async () => {
    await expect(
      generateReport(actor, 'revenue', { ...base, dateFrom: '2022-01-01', dateTo: '2026-01-01' }, NOW),
    ).rejects.toMatchObject({ status: 422, code: 'DATE_RANGE_TOO_LARGE' });
    expect(analytics.getSummary).not.toHaveBeenCalled();
  });

  it('expense report: one grouped subcategory query, no per-category breakdown calls', async () => {
    const report = await generateReport(actor, 'expense', base, NOW);
    expect(repo.aggregateExpenseSubcategories).toHaveBeenCalledTimes(1);
    expect(analytics.getBreakdown.mock.calls.filter(c => c[1].dimension === 'subcategory')).toEqual([]);
    expect(analytics.getBreakdown).toHaveBeenCalledTimes(1);
    expect(report.sections[1]?.rows).toEqual([
      ['Paper', 'A4', '45.00', 75, 50],
      ['Paper', 'No subcategory', '15.00', 25, null],
    ]);
  });

  it('expense report: summary shape and largest expenses', async () => {
    const report = await generateReport(actor, 'expense', base, NOW);
    expect(report.summary).toMatchObject({
      averageDailyExpense: '100.00',
      largestExpense: { amount: '42000.00', category: 'Rent', occurredOn: '2026-09-05' },
    });
    expect(report.sections.map(s => s.key)).toEqual(['byCategory', 'bySubcategory', 'series', 'largestExpenses']);
    expect(report.sections[3]?.rows[0]).toEqual(['2026-09-05', 'Rent', null, 'Landlord', '42000.00']);
  });

  it('adds an "Other" row only when the breakdown has a remainder', async () => {
    analytics.getBreakdown.mockResolvedValue({ rows: [], otherValue: '8100.00' });
    const report = await generateReport(actor, 'revenue', base, NOW);
    expect(report.sections[0]?.rows).toEqual([['Other', '8100.00', null, null]]);
  });

  it('profitability without cost data: headline metrics, no invented item profit', async () => {
    const report = await generateReport(actor, 'profitability', base, NOW);
    expect(report.summary).toMatchObject({ costAvailable: false });
    const items = report.sections.find(s => s.key === 'itemProfitability')!;
    expect(items.rows).toEqual([]);
    expect(items.unavailable?.code).toBe('COST_DATA_UNAVAILABLE');
    expect(analytics.getItemRankings).not.toHaveBeenCalled();
  });

  it('profitability with cost data lists items and computes a null margin for zero revenue', async () => {
    config.costEnabled = true;
    analytics.getTrends.mockResolvedValue({
      buckets: [
        { start: '2026-09-01', label: '1 Sep', netRevenue: '200.00', profit: '50.00' },
        { start: '2026-09-02', label: '2 Sep', netRevenue: '0.00', profit: '0.00' },
      ],
    });
    const report = await generateReport(actor, 'profitability', base, NOW);
    expect(report.sections.find(s => s.key === 'itemProfitability')?.unavailable).toBeUndefined();
    expect(report.sections.find(s => s.key === 'itemProfitability')?.rows).toHaveLength(1);
    expect(report.sections.find(s => s.key === 'marginTrend')?.rows).toEqual([
      ['2026-09-01', '200.00', '50.00', 25],
      ['2026-09-02', '0.00', '0.00', null],
    ]);
  });
});

describe('report access', () => {
  const asActor = (permissions: string[]) => ({ ...actor, permissions });

  it.each([
    ['revenue', ['analytics:view']],
    ['revenue', ['transaction:view_all']],
    ['expense', ['analytics:view', 'transaction:view_all']],
    ['profitability', ['analytics:view', 'transaction:view_all']],
    ['expense', ['analytics:view', 'expense:view_all']],
  ] as const)('403s a %s report for %j', async (type, permissions) => {
    await expect(generateReport(asActor([...permissions]), type, base, NOW)).rejects.toMatchObject({
      status: 403,
      code: 'PERMISSION_DENIED',
    });
    expect(analytics.getSummary).not.toHaveBeenCalled();
  });

  it('lets the financials pair build the revenue report without expense access', async () => {
    const report = await generateReport(
      asActor(['analytics:view', 'transaction:view_all']),
      'revenue',
      base,
      NOW,
    );
    expect(report.reportType).toBe('revenue');
  });
});

describe('profitability item table cap', () => {
  it('flags the table as truncated when more items exist than the cap', async () => {
    config.costEnabled = true;
    analytics.getItemRankings.mockImplementation(async (_a, query) => ({
      items: Array.from({ length: 100 }, (_, i) => ({
        item: { id: `i${query.page}-${i}`, name: 'Print', itemType: 'service' },
        quantity: '1', netRevenue: '1.00', cost: '0.50', profit: '0.50', marginPct: 50,
      })),
      meta: { totalPages: 7, total: 650 },
    }));
    const report = await generateReport(actor, 'profitability', base, NOW);
    const table = report.sections.find(s => s.key === 'itemProfitability');
    expect(table?.rows).toHaveLength(500);
    expect(table?.truncated).toMatchObject({ shown: 500, total: 650 });
  });

  it('adds no truncation note when every item fits', async () => {
    config.costEnabled = true;
    analytics.getItemRankings.mockResolvedValue({
      items: [{ item: { id: 'i', name: 'Print', itemType: 'service' }, quantity: '1', netRevenue: '1.00', cost: null, profit: null, marginPct: null }],
      meta: { totalPages: 1, total: 1 },
    });
    const report = await generateReport(actor, 'profitability', base, NOW);
    expect(report.sections.find(s => s.key === 'itemProfitability')?.truncated).toBeUndefined();
  });
});

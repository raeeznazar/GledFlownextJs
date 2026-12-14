import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/services/api/axios', () => ({ api: { get } }));

import {
  fetchBusinessInsights,
  fetchDashboardSummary,
  fetchExpenseBreakdown,
  fetchRevenueExpenseTrend,
  fetchTodaysTransactions,
  fetchTopProducts,
  widgetEndpoints,
} from './dashboard-widgets-service';

describe('dashboard-widgets-service', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('requests today transactions and unwraps the envelope data', async () => {
    const rows = [{ id: 't1' }];
    get.mockResolvedValue({ data: { success: true, data: rows } });

    await expect(fetchTodaysTransactions()).resolves.toBe(rows);
    expect(get).toHaveBeenCalledWith(widgetEndpoints.todaysTransactions);
  });

  it('requests the DSH-01 summary and unwraps the envelope data', async () => {
    const summary = { date: '2026-12-11', asOf: 'x' };
    get.mockResolvedValue({ data: { success: true, data: summary } });

    await expect(fetchDashboardSummary()).resolves.toBe(summary);
    expect(get).toHaveBeenCalledWith('/v1/dashboard/summary');
  });

  it('requests the revenue and expense trend and unwraps the envelope data', async () => {
    const trend = { granularity: 'day', buckets: [] };
    get.mockResolvedValue({ data: { success: true, data: trend } });

    await expect(fetchRevenueExpenseTrend()).resolves.toBe(trend);
    expect(get).toHaveBeenCalledWith(widgetEndpoints.trend);
  });

  it('returns top product rows together with the envelope meta', async () => {
    const rows = [{ item: { id: 'i1', name: 'Tea' } }];
    const meta = { page: 1, limit: 5, total: 1, totalPages: 1, costAvailable: false };
    get.mockResolvedValue({ data: { success: true, data: rows, meta } });

    await expect(fetchTopProducts()).resolves.toEqual({ rows, meta });
    expect(get).toHaveBeenCalledWith(widgetEndpoints.topProducts);
  });

  it('requests the expense breakdown and unwraps the envelope data', async () => {
    const breakdown = { type: 'expense', rows: [] };
    get.mockResolvedValue({ data: { success: true, data: breakdown } });

    await expect(fetchExpenseBreakdown()).resolves.toBe(breakdown);
    expect(get).toHaveBeenCalledWith(widgetEndpoints.expenseBreakdown);
  });

  it('requests business insights and unwraps the envelope data', async () => {
    const insights = { insufficientData: false, insights: [], opportunities: [] };
    get.mockResolvedValue({ data: { success: true, data: insights } });

    await expect(fetchBusinessInsights()).resolves.toBe(insights);
    expect(get).toHaveBeenCalledWith(widgetEndpoints.insights);
  });

  it('requests top products for an explicit range instead of the fixed this-month query', async () => {
    const rows = [{ item: { id: 'i1', name: 'Tea' } }];
    const meta = { page: 1, limit: 5, total: 1, totalPages: 1, costAvailable: false };
    get.mockResolvedValue({ data: { success: true, data: rows, meta } });

    await expect(fetchTopProducts({ datePreset: 'this_year' })).resolves.toEqual({ rows, meta });
    expect(get).toHaveBeenCalledWith(widgetEndpoints.topProductsBase, {
      params: { datePreset: 'this_year', rankBy: 'revenue', limit: 5, page: 1 },
    });
  });

  it('requests business insights for an explicit range instead of the fixed this-month query', async () => {
    const insights = { insufficientData: false, insights: [], opportunities: [] };
    get.mockResolvedValue({ data: { success: true, data: insights } });

    await expect(fetchBusinessInsights({ dateFrom: '2026-01-01', dateTo: '2026-12-15' })).resolves.toBe(
      insights,
    );
    expect(get).toHaveBeenCalledWith(widgetEndpoints.insightsBase, {
      params: { dateFrom: '2026-01-01', dateTo: '2026-12-15', limit: 3 },
    });
  });

  it('propagates a failed request to the caller', async () => {
    get.mockRejectedValue(new Error('network'));

    await expect(fetchTodaysTransactions()).rejects.toThrow('network');
  });

  it('uses the published /v1 prefix for every endpoint', () => {
    for (const path of Object.values(widgetEndpoints)) {
      expect(path.startsWith('/v1/')).toBe(true);
    }
  });
});

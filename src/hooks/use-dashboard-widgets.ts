import { useQuery } from '@tanstack/react-query';
import type { AnalyticsRangeQueryParams } from '@/types/analytics';
import {
  fetchBusinessInsights,
  fetchDashboardSummary,
  fetchExpenseBreakdown,
  fetchRevenueExpenseTrend,
  fetchTodaysTransactions,
  fetchTopProducts,
} from '@/services/dashboard-widgets-service';

// One query per widget: each loads, fails and retries on its own (a failing widget never blocks
// the others). Keys are shared with the Analytics screens so the cache is reused.

export const useTodaysTransactions = () =>
  useQuery({ queryKey: ['transactions', 'today', 5], queryFn: fetchTodaysTransactions });

export const useRevenueExpenseTrend = () =>
  useQuery({
    queryKey: ['analytics', 'trends', 'grossRevenue,expenses', 'day', 'last_30_days'],
    queryFn: fetchRevenueExpenseTrend,
  });

/** No `range`: the dashboard's fixed this-month widget. With one: the Analytics page's filter. */
export const useTopProducts = (range?: AnalyticsRangeQueryParams) =>
  useQuery({
    queryKey: ['analytics', 'items', 'revenue', 5, 1, range ?? 'this_month'],
    queryFn: () => fetchTopProducts(range),
  });

export const useExpenseBreakdown = () =>
  useQuery({
    queryKey: ['analytics', 'breakdown', 'expense', 'category', 'this_month', 5],
    queryFn: fetchExpenseBreakdown,
  });

/** No `range`: the dashboard's fixed this-month widget. With one: the Analytics page's filter. */
export const useBusinessInsights = (range?: AnalyticsRangeQueryParams) =>
  useQuery({
    queryKey: ['analytics', 'insights', range ?? 'this_month', 3],
    queryFn: () => fetchBusinessInsights(range),
  });

// Key starts with 'dashboard' so the transaction mutations that invalidate it refresh the KPIs.
export const useDashboardSummary = ({ enabled = true }: { enabled?: boolean } = {}) =>
  useQuery({ queryKey: ['dashboard', 'summary'], queryFn: fetchDashboardSummary, enabled });

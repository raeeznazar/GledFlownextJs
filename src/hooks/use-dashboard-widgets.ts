import { useQuery } from '@tanstack/react-query';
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

export const useTopProducts = () =>
  useQuery({
    queryKey: ['analytics', 'items', 'revenue', 5, 1, 'this_month'],
    queryFn: fetchTopProducts,
  });

export const useExpenseBreakdown = () =>
  useQuery({
    queryKey: ['analytics', 'breakdown', 'expense', 'category', 'this_month', 5],
    queryFn: fetchExpenseBreakdown,
  });

export const useBusinessInsights = () =>
  useQuery({
    queryKey: ['analytics', 'insights', 'this_month', 3],
    queryFn: fetchBusinessInsights,
  });

// Key starts with 'dashboard' so the transaction mutations that invalidate it refresh the KPIs.
export const useDashboardSummary = ({ enabled = true }: { enabled?: boolean } = {}) =>
  useQuery({ queryKey: ['dashboard', 'summary'], queryFn: fetchDashboardSummary, enabled });

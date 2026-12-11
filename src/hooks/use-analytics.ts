import { useQuery } from '@tanstack/react-query';
import {
  fetchAnalyticsSummary,
  fetchMonthlyTrend,
  fetchTopCustomers,
  fetchWeeklySales,
} from '@/services/analytics-service';

// 'analytics' keys are invalidated by the transaction mutations, so figures refresh after a sale.

export const useAnalyticsSummary = () =>
  useQuery({ queryKey: ['analytics', 'summary', 'this_month'], queryFn: fetchAnalyticsSummary });

export const useMonthlyTrend = () =>
  useQuery({ queryKey: ['analytics', 'trends', 'month', 'this_year'], queryFn: fetchMonthlyTrend });

export const useWeeklySales = () =>
  useQuery({ queryKey: ['analytics', 'trends', 'week', 'this_month'], queryFn: fetchWeeklySales });

export const useTopCustomers = () =>
  useQuery({ queryKey: ['analytics', 'top-customers'], queryFn: fetchTopCustomers });

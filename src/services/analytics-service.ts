import { api } from '@/services/api/axios';
import type { AnalyticsSummary, ApiEnvelope, TopCustomerRow, TrendsData } from '@/types/analytics';

// Analytics screens reuse the published analytics endpoints (paths carry the /api/v1 prefix).

export const analyticsEndpoints = {
  summary:
    '/v1/analytics/summary?datePreset=this_month&compare=previous_period&metrics=grossRevenue,expenses,profit,margin,incomeCount',
  monthlyTrend:
    '/v1/analytics/trends?metrics=grossRevenue,expenses&granularity=month&datePreset=this_year',
  weeklySales: '/v1/analytics/trends?metrics=grossRevenue&granularity=week&datePreset=this_month',
  topCustomers: '/v1/customers?sortBy=totalPurchases&sortOrder=desc&limit=6',
} as const;

export async function fetchAnalyticsSummary(): Promise<AnalyticsSummary> {
  const { data } = await api.get<ApiEnvelope<AnalyticsSummary>>(analyticsEndpoints.summary);
  return data.data;
}

export async function fetchMonthlyTrend(): Promise<TrendsData> {
  const { data } = await api.get<ApiEnvelope<TrendsData>>(analyticsEndpoints.monthlyTrend);
  return data.data;
}

export async function fetchWeeklySales(): Promise<TrendsData> {
  const { data } = await api.get<ApiEnvelope<TrendsData>>(analyticsEndpoints.weeklySales);
  return data.data;
}

export async function fetchTopCustomers(): Promise<TopCustomerRow[]> {
  const { data } = await api.get<ApiEnvelope<TopCustomerRow[]>>(analyticsEndpoints.topCustomers);
  return data.data;
}

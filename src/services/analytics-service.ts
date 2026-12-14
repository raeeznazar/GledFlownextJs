import { api } from '@/services/api/axios';
import type {
  AnalyticsRangeQueryParams,
  AnalyticsSummary,
  ApiEnvelope,
  TopCustomerRow,
  TrendGranularity,
  TrendsData,
} from '@/types/analytics';

// Analytics screens reuse the published analytics endpoints (paths carry the /api/v1 prefix).

export const analyticsEndpoints = {
  summaryBase: '/v1/analytics/summary',
  trendsBase: '/v1/analytics/trends',
  topCustomers: '/v1/customers?sortBy=totalPurchases&sortOrder=desc&limit=6',
} as const;

/** Summary stat cards for an arbitrary date-range option (the Analytics overview's filter). */
export async function fetchAnalyticsSummaryForRange(
  range: AnalyticsRangeQueryParams,
): Promise<AnalyticsSummary> {
  const { data } = await api.get<ApiEnvelope<AnalyticsSummary>>(analyticsEndpoints.summaryBase, {
    params: {
      ...range,
      compare: 'previous_period',
      metrics: 'grossRevenue,expenses,profit,margin,incomeCount',
    },
  });
  return data.data;
}

/** Revenue-vs-expenses trend for an arbitrary date-range option and bucket size. */
export async function fetchTrendForRange(
  range: AnalyticsRangeQueryParams,
  granularity: TrendGranularity,
): Promise<TrendsData> {
  const { data } = await api.get<ApiEnvelope<TrendsData>>(analyticsEndpoints.trendsBase, {
    params: { ...range, granularity, metrics: 'grossRevenue,expenses' },
  });
  return data.data;
}

export async function fetchTopCustomers(): Promise<TopCustomerRow[]> {
  const { data } = await api.get<ApiEnvelope<TopCustomerRow[]>>(analyticsEndpoints.topCustomers);
  return data.data;
}

import { api } from '@/services/api/axios';
import type {
  AnalyticsRangeQueryParams,
  ApiEnvelope,
  BreakdownData,
  DashboardSummary,
  InsightsData,
  ItemRankingMeta,
  ItemRankingRow,
  TransactionListItem,
  TrendsData,
} from '@/types/analytics';

// Every dashboard widget reuses an existing endpoint (spec 9.1); none has a dashboard-only API.
// Paths carry the published /api/v1 prefix (axios baseURL is /api).

export const widgetEndpoints = {
  summary: '/v1/dashboard/summary',
  todaysTransactions: '/v1/transactions?datePreset=today&limit=5',
  trend:
    '/v1/analytics/trends?metrics=grossRevenue,expenses&granularity=day&datePreset=last_30_days',
  topProducts: '/v1/analytics/items?rankBy=revenue&limit=5&page=1&datePreset=this_month',
  topProductsBase: '/v1/analytics/items',
  expenseBreakdown:
    '/v1/analytics/breakdown?type=expense&dimension=category&datePreset=this_month&limit=5',
  insights: '/v1/analytics/insights?datePreset=this_month&limit=3',
  insightsBase: '/v1/analytics/insights',
} as const;

export async function fetchTodaysTransactions(): Promise<TransactionListItem[]> {
  const { data } = await api.get<ApiEnvelope<TransactionListItem[]>>(
    widgetEndpoints.todaysTransactions,
  );
  return data.data;
}

export async function fetchRevenueExpenseTrend(): Promise<TrendsData> {
  const { data } = await api.get<ApiEnvelope<TrendsData>>(widgetEndpoints.trend);
  return data.data;
}

/** No `range`: the dashboard's fixed this-month widget. With one: the Analytics page's filter. */
export async function fetchTopProducts(range?: AnalyticsRangeQueryParams): Promise<{
  rows: ItemRankingRow[];
  meta: ItemRankingMeta;
}> {
  const { data } = range
    ? await api.get<ApiEnvelope<ItemRankingRow[], ItemRankingMeta>>(
        widgetEndpoints.topProductsBase,
        { params: { ...range, rankBy: 'revenue', limit: 5, page: 1 } },
      )
    : await api.get<ApiEnvelope<ItemRankingRow[], ItemRankingMeta>>(widgetEndpoints.topProducts);
  return { rows: data.data, meta: data.meta };
}

export async function fetchExpenseBreakdown(): Promise<BreakdownData> {
  const { data } = await api.get<ApiEnvelope<BreakdownData>>(widgetEndpoints.expenseBreakdown);
  return data.data;
}

/** No `range`: the dashboard's fixed this-month widget. With one: the Analytics page's filter. */
export async function fetchBusinessInsights(range?: AnalyticsRangeQueryParams): Promise<InsightsData> {
  const { data } = range
    ? await api.get<ApiEnvelope<InsightsData>>(widgetEndpoints.insightsBase, {
        params: { ...range, limit: 3 },
      })
    : await api.get<ApiEnvelope<InsightsData>>(widgetEndpoints.insights);
  return data.data;
}

export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  const { data } = await api.get<ApiEnvelope<DashboardSummary>>(widgetEndpoints.summary);
  return data.data;
}

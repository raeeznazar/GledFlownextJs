import { useQuery } from '@tanstack/react-query';
import type { AnalyticsRangeQueryParams, TrendGranularity } from '@/types/analytics';
import {
  fetchAnalyticsSummaryForRange,
  fetchTopCustomers,
  fetchTrendForRange,
} from '@/services/analytics-service';

// 'analytics' keys are invalidated by the transaction mutations, so figures refresh after a sale.

/**
 * Stat cards for an Analytics page's date-range filter. `range` is null while a custom range is
 * incomplete (both ends not chosen yet): the query stays disabled rather than calling the API
 * with a half-finished range.
 */
export const useAnalyticsSummaryRange = (range: AnalyticsRangeQueryParams | null) =>
  useQuery({
    queryKey: ['analytics', 'summary', range],
    queryFn: () => fetchAnalyticsSummaryForRange(range as AnalyticsRangeQueryParams),
    enabled: range !== null,
  });

/** Revenue-vs-expenses chart for an Analytics page's date-range filter; see `useAnalyticsSummaryRange`. */
export const useTrendRange = (
  range: AnalyticsRangeQueryParams | null,
  granularity: TrendGranularity,
) =>
  useQuery({
    queryKey: ['analytics', 'trends', granularity, range],
    queryFn: () => fetchTrendForRange(range as AnalyticsRangeQueryParams, granularity),
    enabled: range !== null,
  });

export const useTopCustomers = () =>
  useQuery({ queryKey: ['analytics', 'top-customers'], queryFn: fetchTopCustomers });

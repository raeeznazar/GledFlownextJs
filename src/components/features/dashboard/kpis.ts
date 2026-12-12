import type { DashboardMetric, DashboardSummary } from '@/types/analytics';

export interface IKpi {
  readonly label: string;
  /** Decimal string; formatted by KpiCard. */
  readonly value: string;
  /** Percentage change, or null when there is nothing to compare against. */
  readonly change: number | null;
}

const toKpi = (label: string, metric: DashboardMetric): IKpi => ({
  label,
  value: metric.value,
  change: metric.changePct ?? null,
});

/**
 * The four headline cards from DSH-01. "Income" is net of refunds. Returns no cards when the
 * caller lacks financial access (the summary then has no `financials`), never fabricated zeros.
 */
export function summaryToKpis(summary: DashboardSummary): IKpi[] {
  const { financials } = summary;
  if (!financials) {
    return [];
  }
  return [
    toKpi("Today's Sales", financials.sales),
    toKpi("Today's Income", financials.netRevenue),
    toKpi("Today's Expenses", financials.expenses),
    toKpi("Today's Profit", financials.profit),
  ];
}

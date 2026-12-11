import Decimal from 'decimal.js';

import type { DashboardMetric, DashboardSummary } from '@/types/analytics';

export interface IKpi {
  readonly label: string;
  readonly value: number;
  readonly change: number;
}

/** Decimal-string money to the number KpiCard formats; display boundary only. */
const toKpi = (label: string, metric: DashboardMetric): IKpi => ({
  label,
  value: new Decimal(metric.value).toNumber(),
  change: metric.changePct ?? 0,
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

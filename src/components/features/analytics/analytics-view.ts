import Decimal from 'decimal.js';

import type { SummaryMoneyMetric, SummaryNumberMetric, TrendBucket } from '@/types/analytics';

/** Decimal-string money to the number charts and formatters take; display boundary only. */
export const toAmount = (value: string | null | undefined): number =>
  new Decimal(value ?? 0).toNumber();

/** Average order value from decimal strings; 0 when there are no orders. */
export function averageOrderValue(
  grossRevenue: SummaryMoneyMetric | undefined,
  orders: SummaryNumberMetric | undefined,
): number {
  const count = orders?.value ?? 0;
  if (!grossRevenue || count <= 0) {
    return 0;
  }
  return new Decimal(grossRevenue.value).div(count).toDecimalPlaces(2).toNumber();
}

/** Margin change in percentage points (not a percent of a percent). */
export function marginPointChange(margin: SummaryNumberMetric | undefined): number | null {
  if (!margin || margin.value === null || margin.previous === null) {
    return null;
  }
  return new Decimal(margin.value).minus(margin.previous).toDecimalPlaces(1).toNumber();
}

/** Points for the revenue-vs-expenses chart from month buckets. */
export const toSalesExpensePoints = (
  buckets: readonly TrendBucket[],
): { label: string; sales: number; expenses: number }[] =>
  buckets.map(bucket => ({
    label: bucket.label,
    sales: toAmount(bucket.grossRevenue),
    expenses: toAmount(bucket.expenses),
  }));

/** Points for the single-series revenue chart. */
export const toRevenuePoints = (
  buckets: readonly TrendBucket[],
): { label: string; value: number }[] =>
  buckets.map(bucket => ({ label: bucket.label, value: toAmount(bucket.grossRevenue) }));

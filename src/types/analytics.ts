/** Response shapes of the Analytics API (spec 9A) and TXN-01, shared by dashboard and Analytics screens. */

export interface ApiEnvelope<TData, TMeta = Record<string, unknown>> {
  success: true;
  data: TData;
  meta: { requestId: string } & TMeta;
}

export interface TrendBucket {
  start: string;
  label: string;
  grossRevenue?: string;
  netRevenue?: string;
  refunds?: string;
  expenses?: string;
  profit?: string;
}

export interface TrendsData {
  granularity: "day" | "week" | "month" | "year";
  buckets: TrendBucket[];
  compareBuckets?: TrendBucket[];
}

export type TrendGranularity = TrendsData["granularity"];

/** A summary/trend request's date window: a named backend preset, or an explicit inclusive range. */
export type AnalyticsRangeQueryParams = { datePreset: string } | { dateFrom: string; dateTo: string };

export interface BreakdownRow {
  key: string | null;
  label: string;
  value: string;
  count: number;
  sharePct: number | null;
  previous: string | null;
  changePct: number | null;
}

export interface BreakdownData {
  type: "income" | "expense" | "refund";
  dimension: string;
  total: string;
  rows: BreakdownRow[];
  otherValue: string;
}

export interface ItemRankingRow {
  item: { id: string | null; name: string; itemType: string | null; category: string | null };
  quantity: string;
  netRevenue: string;
  cost: string | null;
  profit: string | null;
  marginPct: number | null;
  revenueSharePct: number | null;
  growthPct: number | null;
}

export interface ItemRankingMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  costAvailable: boolean;
}

export interface InsightEntry {
  id: string;
  kind: "insight" | "opportunity";
  tone: "neutral" | "positive" | "warning" | "info";
  message: string;
  metric: Record<string, string | number | null>;
}

export interface InsightsData {
  generatedAt: string;
  insufficientData: boolean;
  insights: InsightEntry[];
  opportunities: InsightEntry[];
}

/** TXN-01 list item (the fields the dashboard shows). */
export interface TransactionListItem {
  id: string;
  referenceNo: string;
  type: "income" | "expense" | "refund";
  status: string;
  occurredAt: string;
  total: string;
  category: { id: string; name: string } | null;
  subcategory?: { id: string; name: string } | null;
  customer: { id: string; name: string } | null;
  payeeName: string | null;
}

/** DSH-01 metric: money as decimal strings, change as a rounded percentage (null without a baseline). */
export interface DashboardMetric {
  value: string;
  previous: string | null;
  changePct: number | null;
  direction: "up" | "down" | "flat" | null;
}

/** DSH-01 response; `financials` is absent for users without analytics + all-transactions access. */
export interface DashboardSummary {
  date: string;
  asOf: string;
  financials?: {
    sales: DashboardMetric;
    refunds: DashboardMetric;
    netRevenue: DashboardMetric;
    expenses: DashboardMetric;
    profit: DashboardMetric;
  };
}

/** ANL-01 money metric (decimal strings) and count/ratio metric (numbers); change is a percentage. */
export interface SummaryMoneyMetric {
  value: string;
  previous: string | null;
  changePct: number | null;
  direction: "up" | "down" | "flat" | null;
}

export interface SummaryNumberMetric {
  value: number | null;
  previous: number | null;
  changePct: number | null;
  direction: "up" | "down" | "flat" | null;
}

export interface AnalyticsSummary {
  metrics: {
    grossRevenue?: SummaryMoneyMetric;
    expenses?: SummaryMoneyMetric;
    profit?: SummaryMoneyMetric;
    margin?: SummaryNumberMetric;
    incomeCount?: SummaryNumberMetric;
  };
}

/** CUS-01 row, restricted to what the top-customers list shows. */
export interface TopCustomerRow {
  id: string;
  name: string;
  stats?: { totalPurchases: string; transactionCount: number };
}

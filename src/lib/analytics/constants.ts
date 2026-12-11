/** Shared constants for the Analytics module (spec section 9A, ANL-01..ANL-06). */

import { CommonErrorCode } from '../common/errors';

export { AnalyticsPermission } from '../dashboard/constants';

export const CompareBy = {
  PreviousPeriod: 'previous_period',
  PreviousYear: 'previous_year',
  None: 'none',
} as const;
export type TCompareBy = (typeof CompareBy)[keyof typeof CompareBy];
export const DEFAULT_COMPARE_BY = CompareBy.PreviousPeriod;

/** Spec 9A does not state a default range; this_month matches every dashboard widget call. */
export const DEFAULT_DATE_PRESET = 'this_month';

export const Granularity = {
  Day: 'day',
  Week: 'week',
  Month: 'month',
  Year: 'year',
} as const;
export type TGranularity = (typeof Granularity)[keyof typeof Granularity];
export const DEFAULT_GRANULARITY = Granularity.Day;
/** Spec ANL-02 guardrail. */
export const MAX_TREND_BUCKETS = 400;

export const SummaryMetric = {
  GrossRevenue: 'grossRevenue',
  Refunds: 'refunds',
  NetRevenue: 'netRevenue',
  Expenses: 'expenses',
  Profit: 'profit',
  Margin: 'margin',
  IncomeCount: 'incomeCount',
  AverageDailyExpense: 'averageDailyExpense',
} as const;
export type TSummaryMetric = (typeof SummaryMetric)[keyof typeof SummaryMetric];

/** Money series that ANL-02 can chart. */
export const TrendMetric = {
  GrossRevenue: 'grossRevenue',
  NetRevenue: 'netRevenue',
  Refunds: 'refunds',
  Expenses: 'expenses',
  Profit: 'profit',
} as const;
export type TTrendMetric = (typeof TrendMetric)[keyof typeof TrendMetric];

export const BreakdownDimension = {
  Category: 'category',
  Subcategory: 'subcategory',
  PaymentMethod: 'paymentMethod',
  DayOfWeek: 'dayOfWeek',
  Month: 'month',
  HourOfDay: 'hourOfDay',
} as const;
export type TBreakdownDimension = (typeof BreakdownDimension)[keyof typeof BreakdownDimension];

/** Dimensions ranked by value (limit + otherValue apply); the rest are time axes in natural order. */
export const RANKED_DIMENSIONS: readonly TBreakdownDimension[] = [
  BreakdownDimension.Category,
  BreakdownDimension.Subcategory,
  BreakdownDimension.PaymentMethod,
];

export const DEFAULT_BREAKDOWN_LIMIT = 10;
export const MAX_BREAKDOWN_LIMIT = 100;

export const ItemRankBy = {
  Quantity: 'quantity',
  Revenue: 'revenue',
  Profit: 'profit',
  Margin: 'margin',
  Growth: 'growth',
} as const;
export type TItemRankBy = (typeof ItemRankBy)[keyof typeof ItemRankBy];

export const DEFAULT_ITEMS_LIMIT = 10;
export const MAX_ITEMS_LIMIT = 100;
export const TOP_CUSTOMERS_LIMIT = 5;
export const ITEM_MONTHLY_WINDOW = 12;

export const UNASSIGNED_ITEM_LABEL = 'Unassigned';
export const UNCATEGORISED_LABEL = 'Uncategorised';

export const InsightKind = { Insight: 'insight', Opportunity: 'opportunity' } as const;
export type TInsightKind = (typeof InsightKind)[keyof typeof InsightKind];
export const InsightTone = {
  Neutral: 'neutral',
  Positive: 'positive',
  Warning: 'warning',
  Info: 'info',
} as const;
export type TInsightTone = (typeof InsightTone)[keyof typeof InsightTone];
export const DEFAULT_INSIGHTS_LIMIT = 10;
export const MAX_INSIGHTS_LIMIT = 50;

/** [D-38] Proposed, unconfirmed thresholds for the initial insight rule set. */
export const INSIGHT_THRESHOLDS = {
  /** Spec: fewer than this many days of history -> insufficientData. */
  minHistoryDays: 14,
  expenseCategoryChangePct: 15,
  itemGrowthPct: 20,
  /** An item is "high demand" when it is within this many top sellers by quantity. */
  highDemandTopN: 3,
  /** ... and "low margin" below this percentage. */
  lowMarginPct: 20,
  /** Revenue-vs-previous insight is shown only above this absolute change. */
  revenueChangePct: 1,
} as const;

export const ANALYTICS_CACHE_TTL_MS = 60 * 1000;
export const INSIGHTS_CACHE_TTL_MS = 10 * 60 * 1000;

export const AnalyticsErrorCode = {
  ...CommonErrorCode,
  TooManyBuckets: 'TOO_MANY_BUCKETS',
  CostDataUnavailable: 'COST_DATA_UNAVAILABLE',
  ResourceNotFound: 'RESOURCE_NOT_FOUND',
} as const;

/** Statuses that never count toward any financial figure. */
export const EXCLUDED_STATUSES = ['cancelled', 'draft'] as const;

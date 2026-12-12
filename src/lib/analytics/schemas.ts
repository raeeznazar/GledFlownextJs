import { z } from 'zod';

import { readAnalyticsConfig } from '../common/config';
import { isRealCalendarDate } from '../common/dates';
import { validationFailed } from '../common/errors';
import { sortOrderField } from '../common/pagination';
import { DetailCode, addCoded, intParam, zodToDetails } from '../common/validation';
import { DatePreset, type TDatePreset } from '../transactions/constants';
import { parseYmd } from '../transactions/date-range';

import {
  BreakdownDimension,
  CompareBy,
  DEFAULT_BREAKDOWN_LIMIT,
  DEFAULT_COMPARE_BY,
  DEFAULT_GRANULARITY,
  DEFAULT_INSIGHTS_LIMIT,
  DEFAULT_ITEMS_LIMIT,
  Granularity,
  InsightKind,
  ItemRankBy,
  MAX_BREAKDOWN_LIMIT,
  MAX_INSIGHTS_LIMIT,
  MAX_ITEMS_LIMIT,
  RANKED_DIMENSIONS,
  SummaryMetric,
  TrendMetric,
  type TBreakdownDimension,
  type TItemRankBy,
} from './constants';
import { daysBetween } from './date-range';

const UUID = z.string().uuid();
const DATE_PRESETS = Object.values(DatePreset) as [TDatePreset, ...TDatePreset[]];
const DIMENSIONS = Object.values(BreakdownDimension) as [
  TBreakdownDimension,
  ...TBreakdownDimension[],
];
const RANK_BY = Object.values(ItemRankBy) as [TItemRankBy, ...TItemRankBy[]];
const TYPE_VALUES = ['income', 'expense', 'refund'] as const;
const ITEM_TYPES = ['product', 'service'] as const;

export const realDate = z
  .string()
  .refine(isRealCalendarDate, { message: 'Use a real calendar date as YYYY-MM-DD.' });

/** datePreset | dateFrom + dateTo, plus compare. Spread into each endpoint's object schema. */
export const rangeFields = {
  datePreset: z.enum(DATE_PRESETS).optional(),
  dateFrom: realDate.optional(),
  dateTo: realDate.optional(),
  compare: z
    .enum([CompareBy.PreviousPeriod, CompareBy.PreviousYear, CompareBy.None])
    .default(DEFAULT_COMPARE_BY),
};

/** A preset and an explicit range are mutually exclusive; an explicit range needs both ends. */
export function checkRange(
  value: { datePreset?: string; dateFrom?: string; dateTo?: string },
  ctx: z.RefinementCtx,
): void {
  const hasCustom = value.dateFrom !== undefined || value.dateTo !== undefined;
  if (value.datePreset !== undefined && hasCustom) {
    addCoded(ctx, DetailCode.NotAllowed, 'Use either datePreset or dateFrom/dateTo, not both.');
  } else if ((value.dateFrom === undefined) !== (value.dateTo === undefined)) {
    addCoded(ctx, DetailCode.Required, 'dateFrom and dateTo must be sent together.');
  }
}

/**
 * `checkRange` plus a ceiling on a custom range's length (config: ANALYTICS_MAX_RANGE_DAYS), for
 * the endpoints that aggregate over the whole window (summary, breakdown, items, insights).
 */
export function checkRangeWithLimit(
  value: { datePreset?: string; dateFrom?: string; dateTo?: string },
  ctx: z.RefinementCtx,
): void {
  checkRange(value, ctx);
  if (value.dateFrom === undefined || value.dateTo === undefined || value.dateFrom > value.dateTo) {
    return; // incomplete or inverted ranges are reported elsewhere
  }
  const maxDays = readAnalyticsConfig().maxRangeDays;
  if (daysBetween(parseYmd(value.dateFrom), parseYmd(value.dateTo)) > maxDays) {
    addCoded(ctx, DetailCode.OutOfRange, `The date range can cover at most ${maxDays} days.`);
  }
}

const csvOf = <TValue extends string>(
  allowed: readonly TValue[],
  field: string,
): z.ZodType<TValue[] | undefined> =>
  z
    .string()
    .optional()
    .transform((raw, ctx): TValue[] | undefined => {
      if (raw === undefined || raw.trim() === '') {
        return undefined;
      }
      const parts = [...new Set(raw.split(',').map(part => part.trim()))];
      const bad = parts.find(part => !(allowed as readonly string[]).includes(part));
      if (bad !== undefined) {
        addCoded(ctx, DetailCode.InvalidFormat, `Unknown ${field} "${bad}".`);
        return z.NEVER;
      }
      return parts as TValue[];
    });

export const summaryQuerySchema = z
  .object({
    ...rangeFields,
    metrics: csvOf(Object.values(SummaryMetric), 'metric'),
  })
  .superRefine(checkRangeWithLimit);

export const trendsQuerySchema = z
  .object({
    ...rangeFields,
    metrics: csvOf(Object.values(TrendMetric), 'metric'),
    granularity: z
      .enum([Granularity.Day, Granularity.Week, Granularity.Month, Granularity.Year])
      .default(DEFAULT_GRANULARITY),
  })
  .superRefine(checkRange);

export const breakdownQuerySchema = z
  .object({
    ...rangeFields,
    type: z.enum(TYPE_VALUES),
    dimension: z.enum(DIMENSIONS),
    categoryId: UUID.optional(),
    limit: intParam(1, MAX_BREAKDOWN_LIMIT).default(DEFAULT_BREAKDOWN_LIMIT),
  })
  .superRefine((value, ctx) => {
    checkRangeWithLimit(value, ctx);
    if (value.dimension === BreakdownDimension.Subcategory && !value.categoryId) {
      addCoded(ctx, DetailCode.Required, 'categoryId is required with dimension=subcategory.');
    }
    if (value.dimension !== BreakdownDimension.Subcategory && value.categoryId) {
      addCoded(ctx, DetailCode.NotAllowed, 'categoryId is only valid with dimension=subcategory.');
    }
  });

export const itemsQuerySchema = z
  .object({
    ...rangeFields,
    rankBy: z.enum(RANK_BY).default(ItemRankBy.Revenue),
    sortOrder: sortOrderField.default('desc'),
    itemType: z.enum(ITEM_TYPES).optional(),
    categoryId: UUID.optional(),
    limit: intParam(1, MAX_ITEMS_LIMIT).default(DEFAULT_ITEMS_LIMIT),
    page: intParam(1, 10_000).default(1),
  })
  .superRefine(checkRangeWithLimit);

export const itemDetailQuerySchema = z
  .object({
    ...rangeFields,
    granularity: z
      .enum([Granularity.Day, Granularity.Week, Granularity.Month, Granularity.Year])
      .default(DEFAULT_GRANULARITY),
  })
  .superRefine(checkRange);

export const insightsQuerySchema = z
  .object({
    ...rangeFields,
    limit: intParam(1, MAX_INSIGHTS_LIMIT).default(DEFAULT_INSIGHTS_LIMIT),
    kind: z.enum([InsightKind.Insight, InsightKind.Opportunity]).optional(),
  })
  .superRefine(checkRangeWithLimit);

export const itemIdSchema = UUID;

export type TSummaryQuery = z.output<typeof summaryQuerySchema>;
export type TTrendsQuery = z.output<typeof trendsQuerySchema>;
export type TBreakdownQuery = z.output<typeof breakdownQuerySchema>;
export type TItemsQuery = z.output<typeof itemsQuerySchema>;
export type TItemDetailQuery = z.output<typeof itemDetailQuerySchema>;
export type TInsightsQuery = z.output<typeof insightsQuerySchema>;

/** Spec table for ANL-*: any invalid query value is 422 VALIDATION_FAILED with field details. */
export function parseAnalyticsQuery<TSchema extends z.ZodType>(
  schema: TSchema,
  params: URLSearchParams,
): z.output<TSchema> {
  const result = schema.safeParse(Object.fromEntries(params.entries()));
  if (!result.success) {
    throw validationFailed(zodToDetails(result.error));
  }
  return result.data;
}

export const isRankedDimension = (dimension: string): boolean =>
  (RANKED_DIMENSIONS as readonly string[]).includes(dimension);

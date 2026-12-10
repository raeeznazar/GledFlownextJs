import { z } from 'zod';

import { isRealCalendarDate } from '../common/dates';
import { validationFailed } from '../common/errors';
import { zodToDetails } from '../common/validation';

import { CompareMode, DEFAULT_COMPARE_MODE } from './constants';

export { isRealCalendarDate };

export const summaryQuerySchema = z.object({
  date: z
    .string()
    .refine(isRealCalendarDate, { message: 'Use a real calendar date as YYYY-MM-DD.' })
    .optional(),
  compare: z
    .enum([CompareMode.PreviousDay, CompareMode.SameDayLastWeek, CompareMode.None])
    .default(DEFAULT_COMPARE_MODE),
});

export type TSummaryQuery = z.output<typeof summaryQuerySchema>;

/** Spec table for DSH-01: an invalid date or compare value is 422 VALIDATION_FAILED. */
export function parseSummaryQuery(params: URLSearchParams): TSummaryQuery {
  const result = summaryQuerySchema.safeParse({
    date: params.get('date') ?? undefined,
    compare: params.get('compare') ?? undefined,
  });
  if (!result.success) {
    throw validationFailed(zodToDetails(result.error));
  }
  return result.data;
}

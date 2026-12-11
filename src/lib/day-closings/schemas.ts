import { z } from 'zod';

import { isRealCalendarDate } from '../common/dates';
import { paginationFields, sortOrderField } from '../common/pagination';
import { DetailCode, addCoded } from '../common/validation';
import { isValidMoneyString } from '../transactions/money';

import { DayClosingSortField, MAX_VARIANCE_REASON_LENGTH } from './constants';

const realDate = z
  .string()
  .refine(isRealCalendarDate, { message: 'Use a real calendar date as YYYY-MM-DD.' });

/** DAY-01 query. Invalid values are 400 BAD_REQUEST like every other list endpoint. */
export const dayClosingListQuerySchema = z
  .object({
    ...paginationFields,
    dateFrom: realDate.optional(),
    dateTo: realDate.optional(),
    sortBy: z
      .enum([DayClosingSortField.ClosingDate, DayClosingSortField.ClosedAt])
      .default(DayClosingSortField.ClosingDate),
    sortOrder: sortOrderField.default('desc'),
  })
  .superRefine((value, ctx) => {
    if (value.dateFrom && value.dateTo && value.dateFrom > value.dateTo) {
      addCoded(ctx, DetailCode.OutOfRange, 'dateFrom must not be after dateTo.');
    }
  });
export type TDayClosingListQuery = z.output<typeof dayClosingListQuerySchema>;

/**
 * DAY-03 body. Strict: expectedCash / variance sent by a client are refused, never trusted; the
 * server calculates both. actualCash is a decimal string (no floats), >= 0, at most 2 decimals.
 */
export const dayClosingCreateSchema = z
  .object({
    closingDate: realDate,
    actualCash: z.string().superRefine((value, ctx) => {
      if (!isValidMoneyString(value)) {
        addCoded(
          ctx,
          DetailCode.InvalidFormat,
          'Enter the counted cash as a number of 0 or more with up to 2 decimals.',
        );
      }
    }),
    varianceReason: z
      .string()
      .max(MAX_VARIANCE_REASON_LENGTH, {
        message: `At most ${MAX_VARIANCE_REASON_LENGTH} characters.`,
      })
      .transform(value => value.trim())
      .optional(),
  })
  .strict();
export type TDayClosingCreate = z.output<typeof dayClosingCreateSchema>;

/** DAY-02 path parameter. */
export const closingDateParamSchema = realDate;

import { ApiError } from '../common/errors';

import { CLOSING_DATE_UNIQUE_CONSTRAINT, DayClosingErrorCode } from './constants';

export const invalidDate = (message = 'Use a real calendar date as YYYY-MM-DD.'): ApiError =>
  new ApiError(400, DayClosingErrorCode.InvalidDate, message);

export const dayAlreadyClosed = (date: string): ApiError =>
  new ApiError(409, DayClosingErrorCode.DayAlreadyClosed, `${date} has already been closed.`);

/** A write that would change a closed business day (its stored closing would go stale). */
export const dayClosed = (date: string): ApiError =>
  new ApiError(
    409,
    DayClosingErrorCode.DayClosed,
    `${date} has been closed; transactions on that day can no longer be added, changed or cancelled.`,
  );

export const dayClosingConflict = (): ApiError =>
  new ApiError(
    409,
    DayClosingErrorCode.DayClosingConflict,
    'Another request is closing this day. Refresh and check the closing.',
  );

export const varianceReasonRequired = (): ApiError =>
  new ApiError(
    422,
    DayClosingErrorCode.VarianceReasonRequired,
    'A reason is required when the counted cash differs from the expected cash.',
    [
      {
        field: 'varianceReason',
        code: 'REQUIRED',
        message: 'Explain the difference between counted and expected cash.',
      },
    ],
  );

function collectText(error: unknown, depth = 0): string {
  if (!error || typeof error !== 'object' || depth > 4) {
    return '';
  }
  const { message, cause, code, constraint } = error as Record<string, unknown>;
  return (
    [message, code, constraint].filter(part => typeof part === 'string').join(' ') +
    ' ' +
    collectText(cause, depth + 1)
  );
}

/** A request that lost the race hits the unique index on closing_date. */
export function mapClosingUniqueViolation(error: unknown): unknown {
  const text = collectText(error);
  return /23505|duplicate key|unique/i.test(text) && text.includes(CLOSING_DATE_UNIQUE_CONSTRAINT)
    ? dayClosingConflict()
    : error;
}

import { currentTime } from '../common/dates';
import { validationFailed } from '../common/errors';
import { readTransactionConfig } from '../common/config';
import { DetailCode } from '../common/validation';

/** True when `date` is later than `now` plus the configured clock-skew tolerance. */
export const isInFuture = (
  date: Date,
  now: Date = currentTime(),
  toleranceMs: number = readTransactionConfig().futureToleranceMs,
): boolean => date.getTime() > now.getTime() + toleranceMs;

/** The single future-date rule shared by request parsing and the service. */
export function assertNotInFuture(date: Date, now: Date = currentTime()): void {
  if (isInFuture(date, now)) {
    throw validationFailed([
      {
        field: 'occurredAt',
        code: DetailCode.InFuture,
        message: 'The date cannot be in the future.',
      },
    ]);
  }
}

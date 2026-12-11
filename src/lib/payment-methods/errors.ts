import { ApiError } from '../common/errors';

import { PaymentMethodErrorCode, PaymentMethodUniqueIndex } from './constants';

export const paymentMethodNotFound = (): ApiError =>
  new ApiError(404, PaymentMethodErrorCode.NotFound, 'Payment method not found.');

export const duplicateCode = (): ApiError =>
  new ApiError(
    409,
    PaymentMethodErrorCode.DuplicateCode,
    'A payment method with this code already exists.',
  );

export const duplicateName = (): ApiError =>
  new ApiError(
    409,
    PaymentMethodErrorCode.DuplicateName,
    'A payment method with this name already exists.',
  );

export const alreadyInactive = (): ApiError =>
  new ApiError(
    409,
    PaymentMethodErrorCode.AlreadyInactive,
    'The payment method is already inactive.',
  );

export const alreadyActive = (): ApiError =>
  new ApiError(409, PaymentMethodErrorCode.AlreadyActive, 'The payment method is already active.');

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

/** A request that lost a race past the pre-check hits a unique index; map it to the same 409. */
export function mapUniqueViolation(error: unknown): unknown {
  const text = collectText(error);
  if (!/23505|duplicate key|unique/i.test(text)) {
    return error;
  }
  if (text.includes(PaymentMethodUniqueIndex.Code)) {
    return duplicateCode();
  }
  if (text.includes(PaymentMethodUniqueIndex.Name)) {
    return duplicateName();
  }
  return error;
}

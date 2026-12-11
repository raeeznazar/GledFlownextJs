import { ApiError, validationFailed } from '../common/errors';

import { AnalyticsErrorCode } from './constants';

export const tooManyBuckets = (buckets: number, max: number): ApiError =>
  new ApiError(
    422,
    AnalyticsErrorCode.TooManyBuckets,
    `This range would produce ${buckets} buckets (maximum ${max}). Choose a coarser granularity or a shorter range.`,
  );

export const costDataUnavailable = (): ApiError =>
  new ApiError(
    422,
    AnalyticsErrorCode.CostDataUnavailable,
    'Item cost data is not available, so profit and margin rankings cannot be produced.',
  );

export const itemNotFound = (): ApiError =>
  new ApiError(404, AnalyticsErrorCode.ResourceNotFound, 'Item not found.');

export const invalidField = (field: string, code: string, message: string): ApiError =>
  validationFailed([{ field, code, message }]);

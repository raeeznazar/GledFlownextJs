import { ApiError, CommonErrorCode } from '../common/errors';

import { MAX_REPORT_RANGE_YEARS, ReportErrorCode } from './constants';

export const reportTypeNotFound = (): ApiError =>
  new ApiError(404, ReportErrorCode.ReportTypeNotFound, 'This report type does not exist.');

export const dateRangeTooLarge = (): ApiError =>
  new ApiError(
    422,
    ReportErrorCode.DateRangeTooLarge,
    `A report can cover at most ${MAX_REPORT_RANGE_YEARS} years. Choose a shorter range.`,
  );

/** The caller may view reports but not the all-scope figures this report type is built from. */
export const reportForbidden = (): ApiError =>
  new ApiError(403, CommonErrorCode.PermissionDenied, 'You do not have permission.');

export const exportRateLimited = (): ApiError =>
  new ApiError(
    429,
    ReportErrorCode.RateLimited,
    'Too many report downloads. Please try again shortly.',
  );

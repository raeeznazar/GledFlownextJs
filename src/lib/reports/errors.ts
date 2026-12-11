import { ApiError } from '../common/errors';

import { MAX_REPORT_RANGE_YEARS, ReportErrorCode } from './constants';

export const reportTypeNotFound = (): ApiError =>
  new ApiError(404, ReportErrorCode.ReportTypeNotFound, 'This report type does not exist.');

export const dateRangeTooLarge = (): ApiError =>
  new ApiError(
    422,
    ReportErrorCode.DateRangeTooLarge,
    `A report can cover at most ${MAX_REPORT_RANGE_YEARS} years. Choose a shorter range.`,
  );

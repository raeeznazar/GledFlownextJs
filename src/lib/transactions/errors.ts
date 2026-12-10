import { ApiError } from '../common/errors';

import { ErrorCode } from './constants';

export const notFound = (): ApiError =>
  new ApiError(404, ErrorCode.TransactionNotFound, 'Transaction not found.');

import { ApiError, validationFailed } from '../common/errors';
import { DetailCode, parseBody, parseQuery } from '../common/validation';

import { ErrorCode, TransactionType } from './constants';
import { notFound } from './errors';
import {
  expenseCreateSchema,
  exportQuerySchema,
  incomeCreateSchema,
  listQuerySchema,
  transactionIdSchema,
  type TExpenseCreate,
  type TExportQuery,
  type TIncomeCreate,
  type TListQuery,
} from './schemas';

/** TXN-02 body: discriminated on `type`; refunds are redirected to TXN-06. */
export function parseCreateBody(body: unknown): TIncomeCreate | TExpenseCreate {
  const type =
    typeof body === 'object' && body !== null ? (body as { type?: unknown }).type : undefined;
  if (type === TransactionType.Refund) {
    throw new ApiError(
      422,
      ErrorCode.UseRefundEndpoint,
      'Refunds are created with POST /transactions/:transactionId/refunds.',
    );
  }
  if (type === TransactionType.Income) {
    return parseBody(incomeCreateSchema, body);
  }
  if (type === TransactionType.Expense) {
    return parseBody(expenseCreateSchema, body);
  }
  throw validationFailed([
    {
      field: 'type',
      code: type === undefined ? DetailCode.Required : DetailCode.InvalidFormat,
      message: 'Choose income or expense.',
    },
  ]);
}

/** Query-string validation: invalid values of known params are 400 (spec section 15). */
export function parseListQuery(params: URLSearchParams): TListQuery {
  return parseQuery(listQuerySchema, params);
}

export function parseExportQuery(params: URLSearchParams): TExportQuery {
  return parseQuery(exportQuerySchema, params);
}

/** Path ids that are not UUIDs can never exist, so they read as 404 (no probing signal). */
export function parseTransactionId(value: string): string {
  const result = transactionIdSchema.safeParse(value);
  if (!result.success) {
    throw notFound();
  }
  return result.data.toLowerCase();
}

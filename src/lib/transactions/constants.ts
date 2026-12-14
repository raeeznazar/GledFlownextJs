/** Shared constants for the Transaction module (spec sections 5, 14, 15, 16). */

import { CommonErrorCode } from '../common/errors';

export const TransactionType = {
  Income: 'income',
  Expense: 'expense',
  Refund: 'refund',
} as const;
export type TTransactionType = (typeof TransactionType)[keyof typeof TransactionType];

export const TransactionStatus = {
  Completed: 'completed',
  PartiallyRefunded: 'partially_refunded',
  Refunded: 'refunded',
  Cancelled: 'cancelled',
  Draft: 'draft',
} as const;
export type TTransactionStatus = (typeof TransactionStatus)[keyof typeof TransactionStatus];

/** Statuses returned by default: everything except the reserved `draft`. */
export const DEFAULT_LIST_STATUSES: readonly TTransactionStatus[] = [
  TransactionStatus.Completed,
  TransactionStatus.PartiallyRefunded,
  TransactionStatus.Refunded,
  TransactionStatus.Cancelled,
];

export const TransactionAction = {
  Edit: 'edit',
  Cancel: 'cancel',
  Refund: 'refund',
  CancelBlockedByRefunds: 'cancel_blocked_by_refunds',
} as const;
export type TTransactionAction = (typeof TransactionAction)[keyof typeof TransactionAction];

export const TransactionPermission = {
  ViewOwn: 'transaction:view_own',
  ViewAll: 'transaction:view_all',
  Create: 'transaction:create',
  Refund: 'transaction:refund',
  EditOwn: 'transaction:edit_own',
  EditAll: 'transaction:edit_all',
  CancelOwn: 'transaction:cancel_own',
  CancelAll: 'transaction:cancel_all',
  Delete: 'transaction:delete',
  Export: 'transaction:export',
} as const;

/** Expenses have their own permissions; incomes and refunds keep the `transaction:*` ones. */
export const ExpensePermission = {
  ViewOwn: 'expense:view_own',
  ViewAll: 'expense:view_all',
  Create: 'expense:create',
  EditOwn: 'expense:edit_own',
  EditAll: 'expense:edit_all',
  CancelOwn: 'expense:cancel_own',
  CancelAll: 'expense:cancel_all',
  Delete: 'expense:delete',
} as const;

export const ListScope = {
  Own: 'own',
  All: 'all',
} as const;
export type TListScope = (typeof ListScope)[keyof typeof ListScope];

export const ReferencePrefix = {
  income: 'INC',
  expense: 'EXP',
  refund: 'RFD',
} as const;

export const TransactionAuditAction = {
  Created: 'transaction.created',
  Updated: 'transaction.updated',
  Cancelled: 'transaction.cancelled',
  Deleted: 'transaction.deleted',
  RefundCreated: 'refund.created',
  RefundCancelled: 'refund.cancelled',
  /** Written when an export starts (intent + expected row count). */
  Exported: 'transaction.exported',
  /** Written once the stream finished or stopped, with the rows actually written. */
  ExportFinished: 'transaction.export_finished',
  /** One entry per committed bulk import, next to the per-row `created` entries. */
  Imported: 'transaction.imported',
} as const;

export const ErrorCode = {
  ...CommonErrorCode,
  IdempotencyKeyRequired: 'IDEMPOTENCY_KEY_REQUIRED',
  IdempotencyKeyReused: 'IDEMPOTENCY_KEY_REUSED',
  UseRefundEndpoint: 'USE_REFUND_ENDPOINT',
  SubcategoryNotInCategory: 'SUBCATEGORY_NOT_IN_CATEGORY',
  ReferenceInactive: 'REFERENCE_INACTIVE',
  TransactionNotFound: 'TRANSACTION_NOT_FOUND',
  TransactionVersionConflict: 'TRANSACTION_VERSION_CONFLICT',
  TransactionCancelled: 'TRANSACTION_CANCELLED',
  TransactionAlreadyCancelled: 'TRANSACTION_ALREADY_CANCELLED',
  TransactionHasActiveRefunds: 'TRANSACTION_HAS_ACTIVE_REFUNDS',
  TransactionHasRefunds: 'TRANSACTION_HAS_REFUNDS',
  TotalBelowRefunded: 'TOTAL_BELOW_REFUNDED',
  RefundOriginalNotIncome: 'REFUND_ORIGINAL_NOT_INCOME',
  RefundOriginalCancelled: 'REFUND_ORIGINAL_CANCELLED',
  RefundExceedsRefundable: 'REFUND_EXCEEDS_REFUNDABLE',
  ExportTooLarge: 'EXPORT_TOO_LARGE',
  ImportFileInvalid: 'IMPORT_FILE_INVALID',
  ImportTooManyRows: 'IMPORT_TOO_MANY_ROWS',
  ImportFailed: 'IMPORT_FAILED',
  ImportRateLimited: 'RATE_LIMITED',
  ImportDuplicate: 'IMPORT_DUPLICATE',
  ImportTooManyNewRecords: 'IMPORT_TOO_MANY_NEW_RECORDS',
} as const;
export type TErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export const SortField = {
  OccurredAt: 'occurredAt',
  Total: 'total',
  CreatedAt: 'createdAt',
  ReferenceNo: 'referenceNo',
} as const;

export const DatePreset = {
  Today: 'today',
  Yesterday: 'yesterday',
  ThisWeek: 'this_week',
  LastWeek: 'last_week',
  Last7Days: 'last_7_days',
  ThisMonth: 'this_month',
  LastMonth: 'last_month',
  Last30Days: 'last_30_days',
  ThisYear: 'this_year',
  LastYear: 'last_year',
} as const;
export type TDatePreset = (typeof DatePreset)[keyof typeof DatePreset];

export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const MAX_REMARKS_LENGTH = 2000;
export const MAX_PAYEE_LENGTH = 120;
export const MIN_REASON_LENGTH = 3;
export const MAX_REASON_LENGTH = 500;

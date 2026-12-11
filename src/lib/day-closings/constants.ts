/** Shared constants for Day Closing & cash reconciliation (spec section 10, DAY-01..DAY-03, Phase 2). */

import { CommonErrorCode } from '../common/errors';

/** Proposed keys (the spec defines none); see catalog-definitions.ts. */
export const DayClosingPermission = {
  View: 'day_closing:view',
  Manage: 'day_closing:manage',
} as const;

export const DayClosingStatus = { Open: 'open', Closed: 'closed' } as const;

export const DayClosingErrorCode = {
  ...CommonErrorCode,
  InvalidDate: 'INVALID_DATE',
  DayAlreadyClosed: 'DAY_ALREADY_CLOSED',
  DayClosed: 'DAY_CLOSED',
  DayClosingConflict: 'DAY_CLOSING_CONFLICT',
  VarianceReasonRequired: 'VARIANCE_REASON_REQUIRED',
} as const;

/** Dotted lowercase, matching the existing audit convention (transaction.created, item.updated...). */
export const DayClosingAuditAction = { Closed: 'day_closing.closed' } as const;
export const DAY_CLOSING_AUDIT_ENTITY = 'day_closing';

export const MAX_VARIANCE_REASON_LENGTH = 1000;

/**
 * Proposed (unconfirmed): payment methods carry no "is cash" flag, so the cash method is the one
 * whose immutable code is "cash" (case-insensitive). Names are editable (PAY-03), so the name
 * is only a fallback for rows that have no code. No match means expected cash 0.00.
 */
export const CASH_METHOD_CODE = 'cash';
export const CASH_METHOD_NAME = 'cash';

export const DayClosingSortField = { ClosingDate: 'closingDate', ClosedAt: 'closedAt' } as const;
export type TDayClosingSortField = (typeof DayClosingSortField)[keyof typeof DayClosingSortField];

/** Unique index on closing_date (the migration appends a hash to the constraint name). */
export const CLOSING_DATE_UNIQUE_CONSTRAINT = 'day_closings_closing_date_key';

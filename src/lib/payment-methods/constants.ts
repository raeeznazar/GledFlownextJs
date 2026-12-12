/** Payment-method management (spec section 12, PAY-01..PAY-05). */

export const PaymentMethodPermission = {
  Manage: 'settings:manage',
} as const;

export const MIN_NAME_LENGTH = 2;
/** payment_methods.name is varchar(60) (the day-closing snapshot column matches). */
export const MAX_NAME_LENGTH = 60;
export const MIN_CODE_LENGTH = 2;
export const MAX_CODE_LENGTH = 50;
export const MAX_DESCRIPTION_LENGTH = 255;
/** Largest value of the INT4 sort_order column. */
export const MAX_SORT_ORDER = 2_147_483_647;
/** Lowercase letters, digits and underscores. */
export const CODE_PATTERN = /^[a-z0-9_]+$/;
/** Name/code conflict probes fetch the excluded row plus at most one other. */
export const CONFLICT_PROBE_LIMIT = 2;

/** Methods every business starts with; `npm run seed` adds any that are missing (by code). */
export const DEFAULT_PAYMENT_METHODS = [
  { name: 'Cash', code: 'cash', sortOrder: 0 },
  { name: 'Online', code: 'online', sortOrder: 1 },
  { name: 'Cheque', code: 'cheque', sortOrder: 2 },
] as const;

export const PaymentMethodSortField = {
  Name: 'name',
  SortOrder: 'sortOrder',
  CreatedAt: 'createdAt',
} as const;

export const PaymentMethodErrorCode = {
  NotFound: 'RESOURCE_NOT_FOUND',
  DuplicateCode: 'DUPLICATE_PAYMENT_METHOD_CODE',
  DuplicateName: 'DUPLICATE_PAYMENT_METHOD_NAME',
  AlreadyInactive: 'PAYMENT_METHOD_ALREADY_INACTIVE',
  AlreadyActive: 'PAYMENT_METHOD_ALREADY_ACTIVE',
} as const;

export const PaymentMethodAuditAction = {
  Created: 'payment_method.created',
  Updated: 'payment_method.updated',
  Deactivated: 'payment_method.deactivated',
  Reactivated: 'payment_method.reactivated',
} as const;

export const PAYMENT_METHOD_AUDIT_ENTITY = 'payment_method';

/** Postgres unique-index names, used to turn a lost race into the documented 409. */
export const PaymentMethodUniqueIndex = {
  Code: 'payment_methods_code_key',
  Name: 'payment_methods_name_lower_unique',
} as const;

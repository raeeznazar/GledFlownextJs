/** Shared constants for the Customers module (spec section 8B). */

export const CustomerPermission = {
  View: "customer:view",
  Create: "customer:create",
  Edit: "customer:edit",
  Deactivate: "customer:deactivate",
  Delete: "customer:delete",
} as const;

/** What the caller may do with one customer; the UI shows or hides its buttons from this. */
export const CustomerAction = {
  Edit: "edit",
  Deactivate: "deactivate",
  Reactivate: "reactivate",
  Delete: "delete",
} as const;
export type TCustomerAction =
  (typeof CustomerAction)[keyof typeof CustomerAction];

export const CustomerSortField = {
  Name: "name",
  TotalPurchases: "totalPurchases",
  TransactionCount: "transactionCount",
  LastPurchaseAt: "lastPurchaseAt",
} as const;
/** Whitelist for `sortBy` (unknown -> 400). */
export const CUSTOMER_SORT_FIELDS = [
  CustomerSortField.Name,
  CustomerSortField.TotalPurchases,
  CustomerSortField.TransactionCount,
  CustomerSortField.LastPurchaseAt,
] as const;
export type TCustomerSortField =
  (typeof CustomerSortField)[keyof typeof CustomerSortField];

export const MIN_NAME_LENGTH = 2;
export const MAX_NAME_LENGTH = 100;
export const MAX_EMAIL_LENGTH = 160;
export const MAX_NOTES_LENGTH = 500;
export const MAX_COMPANY_LENGTH = 120;
/** Raw phone input cap before E.164 normalisation. */
export const MAX_PHONE_INPUT_LENGTH = 40;
export const MIN_PHONE_SEARCH_DIGITS = 3;

export const CustomerErrorCode = {
  CustomerNotFound: "CUSTOMER_NOT_FOUND",
  CustomerPhoneTaken: "CUSTOMER_PHONE_TAKEN",
  CustomerAlreadyInactive: "CUSTOMER_ALREADY_INACTIVE",
  CustomerAlreadyActive: "CUSTOMER_ALREADY_ACTIVE",
  CustomerInUse: "CUSTOMER_IN_USE",
} as const;

export const CustomerAuditAction = {
  Created: "customer.created",
  Updated: "customer.updated",
  Deactivated: "customer.deactivated",
  Reactivated: "customer.reactivated",
  Deleted: "customer.deleted",
} as const;

export const AUDIT_ENTITY_TYPE = "customer";
/** Unique partial index on customers.phone (matched by prefix; Prisma appends a hash). */
export const PHONE_UNIQUE_INDEX = "customers_phone_unique";

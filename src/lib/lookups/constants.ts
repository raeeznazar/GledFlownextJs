/** Shared constants for the Common Lookup API (spec section 12, LKP-01). */

/** Gate for the staff filter options: the same permission that manages users (USR-*). */
export { USER_MANAGE_PERMISSION as STAFF_LOOKUP_PERMISSION } from '../auth/constants';

/** Upper bound on staff options so the bootstrap payload stays small and the query bounded. */
export const MAX_STAFF_OPTIONS = 500;
/** Upper bound on payment methods returned (a small configuration list). */
export const MAX_PAYMENT_METHOD_OPTIONS = 100;

export const LOOKUP_CACHE_CONTROL = 'private, no-cache';
export const LOOKUP_VERSION_HEADER = 'X-Lookups-Version';

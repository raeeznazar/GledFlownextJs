/** Shared constants for Global Search (spec section 12, SRC-01). */

export { CustomerPermission } from '../customers/constants';
export { ItemPermission } from '../items/constants';
export { TransactionPermission } from '../transactions/constants';
export { USER_MANAGE_PERMISSION } from '../auth/constants';

export const MIN_QUERY_LENGTH = 2;
export const MAX_QUERY_LENGTH = 100;
export const DEFAULT_GROUP_LIMIT = 5;
export const MAX_GROUP_LIMIT = 20;
/** Fewer digits than this match too much of a phone column to be a useful phone search. */
export const MIN_PHONE_SEARCH_DIGITS = 2;

/** Result groups, named exactly as the response keys. */
export const SearchGroup = {
  Transactions: 'transactions',
  Customers: 'customers',
  Items: 'items',
  Users: 'users',
} as const;
export type TSearchGroup = (typeof SearchGroup)[keyof typeof SearchGroup];

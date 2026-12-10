import { TransactionPermission } from '../transactions/constants';

import { CustomerSortField, type TCustomerSortField } from './constants';

/**
 * Purchase statistics (totalPurchases, transactionCount, first/lastPurchaseAt) are aggregates
 * over every transaction, so they are visible only to callers who may view all transactions.
 * This matches the dashboard, which omits (never zeroes) financials without
 * transaction:view_all. For other callers the `stats` and `firstPurchaseAt` fields are omitted
 * and statistic-based sorts fall back to name.
 */
export const canSeeCustomerStats = (permissions: readonly string[]): boolean =>
  permissions.includes(TransactionPermission.ViewAll);

export const effectiveSortBy = (
  sortBy: TCustomerSortField,
  includeStats: boolean,
): TCustomerSortField => (includeStats ? sortBy : CustomerSortField.Name);
